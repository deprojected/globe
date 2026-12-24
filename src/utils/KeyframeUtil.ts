import { IKeyframe, IKeyframeSample, IKeyframeTrack, TVec3 } from "./IKeyframe";

/**
 * interpolation through keyframes
 *
 * every animated value is treated as an independent channel over the frame number:
 *   instant          - linear per segment (constant simulated time per frame within a segment)
 *   degS             - cubic hermite, monotone (no overshoot, stays within the range of the keys)
 *   fov              - cubic hermite, monotone, of the tangent of half the angle, so the view widens and narrows evenly (as the size on screen goes)
 *   target x, y, z   - cubic hermite
 *   camera log(r)    - cubic hermite, distance from camera to target, logarithmic so zooming feels uniform
 *   camera polar     - cubic hermite, angle from +y (same convention as OrbitControls)
 *   camera azimuth   - cubic hermite, unwrapped, so the camera takes the short way around
 *
 * tangents at inner keys are the frame weighted average of the adjacent slopes, so velocity is continuous through a key even when the adjacent segments have different frame counts
 * tangents at the first and last key, and at keys with mode 'stop', are zero
 *
 * @author deprojected
 * @since 04.12.2026
 */
export class KeyframeUtil {

    static readonly DEG_S_MIN = 0;
    static readonly DEG_S_MAX = 180;
    /**
     * frame rate of rendered sequences (video, ffmpeg command and the duration shown in the panel)
     */
    static readonly FPS = 30;

    /**
     * keep the polar angle off the poles, where the azimuth is undefined
     */
    static readonly POLAR_EPS = 1e-6;

    /**
     * frames from the given key to the next one, at least 1
     */
    static getSegmentFrames(key: IKeyframe): number {
        return Math.max(1, Math.round(key.framesToNext || 1));
    }

    /**
     * frame index of each key
     */
    static getKeyFrames(keys: IKeyframe[]): number[] {
        const frames: number[] = [];
        let frame = 0;
        keys.forEach((key, index) => {
            frames.push(frame);
            if (index < keys.length - 1) {
                frame += KeyframeUtil.getSegmentFrames(key);
            }
        });
        return frames;
    }

    static getTotalFrames(keys: IKeyframe[]): number {
        if (keys.length === 0) {
            return 0;
        }
        const keyFrames = KeyframeUtil.getKeyFrames(keys);
        return keyFrames[keyFrames.length - 1] + 1;
    }

    /**
     * the keys with the frames between them scaled proportionally, so the sequence has the given number of frames (see getTotalFrames)
     * every gap keeps at least one frame, the gaps are rounded so they add up exactly (the largest remainders get the frames left over), the last key's own frames stay as they are
     * fewer than two keys, or a total that does not change anything, return the keys as they are
     */
    static scaleFrames(keys: IKeyframe[], totalFrames: number): IKeyframe[] {
        const gaps = keys.slice(0, -1).map(KeyframeUtil.getSegmentFrames);
        if (gaps.length === 0 || !Number.isFinite(totalFrames)) {
            return keys;
        }
        const target = Math.max(gaps.length, Math.round(totalFrames) - 1);
        const sum = gaps.reduce((a, g) => a + g, 0);
        if (target === sum) {
            return keys;
        }
        const raw = gaps.map(g => g * target / sum);
        const scaled = raw.map(r => Math.max(1, Math.floor(r)));
        let rest = target - scaled.reduce((a, g) => a + g, 0);
        // the frames left over go to the largest remainders, frames over (from gaps raised to one) come off the largest gaps
        const order = raw.map((r, i) => ({ i, remainder: r - Math.floor(r) })).sort((a, b) => b.remainder - a.remainder || a.i - b.i);
        for (let k = 0; rest > 0; k = (k + 1) % order.length, rest--) {
            scaled[order[k].i]++;
        }
        while (rest < 0) {
            const largest = scaled.reduce((best, g, i) => g > scaled[best] ? i : best, 0);
            scaled[largest]--;
            rest++;
        }
        return keys.map((key, i) => i < scaled.length ? { ...key, framesToNext: scaled[i] } : key);
    }

    /**
     * camera position relative to the target as [log(radius), polar, azimuth]
     * polar is measured from +y, azimuth is atan2(x, z) (three.js Spherical convention, as used by OrbitControls)
     */
    static toOrbit(position: TVec3, target: TVec3): TVec3 {
        const x = position[0] - target[0];
        const y = position[1] - target[1];
        const z = position[2] - target[2];
        const radius = Math.max(1e-9, Math.sqrt(x * x + y * y + z * z));
        const polar = Math.acos(Math.max(-1, Math.min(1, y / radius)));
        const azimuth = Math.atan2(x, z);
        return [Math.log(radius), polar, azimuth];
    }

    static fromOrbit(target: TVec3, logRadius: number, polar: number, azimuth: number): TVec3 {
        const radius = Math.exp(logRadius);
        const phi = Math.max(KeyframeUtil.POLAR_EPS, Math.min(Math.PI - KeyframeUtil.POLAR_EPS, polar));
        const sinPhi = Math.sin(phi);
        return [
            target[0] + radius * sinPhi * Math.sin(azimuth),
            target[1] + radius * Math.cos(phi),
            target[2] + radius * sinPhi * Math.cos(azimuth),
        ];
    }

    /**
     * unwrap a sequence of angles, so that each angle differs from its predecessor by at most PI
     */
    static unwrapAngles(angles: number[]): number[] {
        const unwrapped: number[] = [];
        angles.forEach((angle, index) => {
            if (index === 0) {
                unwrapped.push(angle);
            } else {
                const previous = unwrapped[index - 1];
                let delta = (angle - previous) % (Math.PI * 2);
                if (delta > Math.PI) {
                    delta -= Math.PI * 2;
                } else if (delta < -Math.PI) {
                    delta += Math.PI * 2;
                }
                unwrapped.push(previous + delta);
            }
        });
        return unwrapped;
    }

    /**
     * tangents (value per frame) of a channel at each key
     *
     * @param values the channel value at each key
     * @param frames the frame index of each key (strictly increasing)
     * @param stops true for keys where the velocity must be zero (first and last key are always zero)
     * @param monotone limit tangents (fritsch-carlson), so the curve never overshoots between keys
     */
    static computeTangents(values: number[], frames: number[], stops: boolean[], monotone: boolean): number[] {

        const count = values.length;
        const tangents: number[] = new Array(count).fill(0);
        if (count < 3) {
            return tangents;
        }

        const lengths: number[] = [];
        const slopes: number[] = [];
        for (let k = 0; k < count - 1; k++) {
            lengths.push(frames[k + 1] - frames[k]);
            slopes.push((values[k + 1] - values[k]) / lengths[k]);
        }

        for (let k = 1; k < count - 1; k++) {
            if (stops[k]) {
                continue;
            }
            if (monotone && slopes[k - 1] * slopes[k] <= 0) {
                continue; // local extremum or plateau, stop there to avoid overshooting
            }
            // frame weighted average, the slope of the longer segment counts less at this key
            tangents[k] = (slopes[k - 1] * lengths[k] + slopes[k] * lengths[k - 1]) / (lengths[k - 1] + lengths[k]);
        }

        if (monotone) {
            for (let k = 0; k < count - 1; k++) {
                if (slopes[k] === 0) {
                    tangents[k] = 0;
                    tangents[k + 1] = 0;
                } else {
                    const a = tangents[k] / slopes[k];
                    const b = tangents[k + 1] / slopes[k];
                    const s = a * a + b * b;
                    if (s > 9) {
                        const t = 3 / Math.sqrt(s);
                        tangents[k] = t * a * slopes[k];
                        tangents[k + 1] = t * b * slopes[k];
                    }
                }
            }
        }

        return tangents;

    }

    /**
     * cubic hermite interpolation within a segment
     *
     * @param p0 value at the segment start
     * @param p1 value at the segment end
     * @param m0 tangent (value per frame) at the segment start
     * @param m1 tangent (value per frame) at the segment end
     * @param length segment length in frames
     * @param s position within the segment [0, 1]
     */
    static hermite(p0: number, p1: number, m0: number, m1: number, length: number, s: number): number {
        const s2 = s * s;
        const s3 = s2 * s;
        return (2 * s3 - 3 * s2 + 1) * p0
            + (s3 - 2 * s2 + s) * length * m0
            + (-2 * s3 + 3 * s2) * p1
            + (s3 - s2) * length * m1;
    }

    static createTrack(keys: IKeyframe[]): IKeyframeTrack {

        const count = keys.length;
        const keyFrames = KeyframeUtil.getKeyFrames(keys);
        const totalFrames = KeyframeUtil.getTotalFrames(keys);

        const toSample = (key: IKeyframe): IKeyframeSample => ({
            instant: key.instant,
            degS: key.degS,
            fov: key.fov,
            position: [...key.position] as TVec3,
            target: [...key.target] as TVec3,
            flight: key.flight,
            pathDate: key.pathDate,
        });

        if (count < 2) {
            return {
                totalFrames,
                keyFrames,
                sample: () => {
                    if (count === 0) {
                        throw new Error('cannot sample an empty keyframe track');
                    }
                    return toSample(keys[0]);
                }
            };
        }

        const stops = keys.map((key, index) => index === 0 || index === count - 1 || key.mode === 'stop');
        const orbits = keys.map(key => KeyframeUtil.toOrbit(key.position, key.target));

        // channels interpolated with cubic hermite curves
        const channels: { values: number[], monotone: boolean }[] = [
            { values: keys.map(key => key.degS), monotone: true },
            { values: keys.map(key => Math.tan(key.fov * Math.PI / 360)), monotone: true },
            { values: keys.map(key => key.target[0]), monotone: false },
            { values: keys.map(key => key.target[1]), monotone: false },
            { values: keys.map(key => key.target[2]), monotone: false },
            { values: orbits.map(orbit => orbit[0]), monotone: false },
            { values: orbits.map(orbit => orbit[1]), monotone: false },
            { values: KeyframeUtil.unwrapAngles(orbits.map(orbit => orbit[2])), monotone: false },
        ];
        const tangents = channels.map(channel => KeyframeUtil.computeTangents(channel.values, keyFrames, stops, channel.monotone));

        const sample = (frame: number): IKeyframeSample => {

            const f = Math.max(0, Math.min(totalFrames - 1, frame));
            if (f >= keyFrames[count - 1]) {
                return toSample(keys[count - 1]);
            }

            let k = 0;
            while (k < count - 2 && keyFrames[k + 1] <= f) {
                k++;
            }
            const length = keyFrames[k + 1] - keyFrames[k];
            const s = (f - keyFrames[k]) / length;

            const values = channels.map((channel, c) => KeyframeUtil.hermite(channel.values[k], channel.values[k + 1], tangents[c][k], tangents[c][k + 1], length, s));
            const target: TVec3 = [values[2], values[3], values[4]];

            return {
                instant: keys[k].instant + (keys[k + 1].instant - keys[k].instant) * s,
                degS: Math.max(KeyframeUtil.DEG_S_MIN, Math.min(KeyframeUtil.DEG_S_MAX, values[0])),
                fov: Math.atan(values[1]) * 360 / Math.PI,
                target,
                position: KeyframeUtil.fromOrbit(target, values[5], values[6], values[7]),
                flight: keys[k].flight, // the flight of the key the segment starts at
                pathDate: keys[k].pathDate,
            };

        };

        return {
            totalFrames,
            keyFrames,
            sample
        };

    }

}

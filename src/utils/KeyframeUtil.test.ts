import { IKeyframe, TKeyframeMode, TVec3 } from "./IKeyframe";
import { KeyframeUtil } from "./KeyframeUtil";

const HOUR = 1000 * 60 * 60;

const key = (instant: number, degS: number, position: TVec3, target: TVec3, framesToNext: number, mode: TKeyframeMode = 'smooth', fov = 40): IKeyframe => ({
    id: `${instant}`,
    instant,
    degS,
    fov,
    position,
    target,
    framesToNext,
    mode,
});

const distance = (a: TVec3, b: TVec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

describe('KeyframeUtil', () => {

    const keys: IKeyframe[] = [
        key(0, 0.01, [0, 0, 5], [0, 0, 0], 10),
        key(4 * HOUR, 100, [5, 0, 0], [0, 0.2, 0], 100),
        key(5 * HOUR, 100.5, [0, 3, -3], [0.1, 0, 0], 20),
        key(9 * HOUR, 179.9, [-2, 1, 2], [0, 0, 0], 1),
    ];
    const track = KeyframeUtil.createTrack(keys);

    it('counts frames without duplicating shared keys', () => {
        expect(track.keyFrames).toEqual([0, 10, 110, 130]);
        expect(track.totalFrames).toBe(131);
        expect(KeyframeUtil.getTotalFrames([])).toBe(0);
        expect(KeyframeUtil.getTotalFrames([keys[0]])).toBe(1);
    });

    it('passes through every key', () => {
        keys.forEach((k, index) => {
            const s = track.sample(track.keyFrames[index]);
            expect(s.instant).toBeCloseTo(k.instant, 6);
            expect(s.degS).toBeCloseTo(k.degS, 9);
            expect(distance(s.position, k.position)).toBeLessThan(1e-9);
            expect(distance(s.target, k.target)).toBeLessThan(1e-9);
        });
    });

    it('interpolates the instant linearly within a segment', () => {
        const steps: number[] = [];
        for (let f = 10; f < 110; f++) {
            steps.push(track.sample(f + 1).instant - track.sample(f).instant);
        }
        steps.forEach(step => expect(step).toBeCloseTo(HOUR / 100, 6));
    });

    it('never overshoots degS between keys', () => {
        let previous = -Infinity;
        for (let f = 0; f < track.totalFrames; f += 0.25) {
            const degS = track.sample(f).degS;
            expect(degS).toBeGreaterThanOrEqual(previous - 1e-9);
            expect(degS).toBeGreaterThanOrEqual(KeyframeUtil.DEG_S_MIN);
            expect(degS).toBeLessThanOrEqual(KeyframeUtil.DEG_S_MAX);
            previous = degS;
        }
    });

    it('keeps velocity continuous through a smooth key with uneven segment lengths', () => {
        const eps = 1e-4;
        const f = track.keyFrames[1];
        const before = track.sample(f - eps).target[1];
        const at = track.sample(f).target[1];
        const after = track.sample(f + eps).target[1];
        const vBefore = (at - before) / eps;
        const vAfter = (after - at) / eps;
        expect(Math.abs(vBefore)).toBeGreaterThan(1e-4); // actually moving through the key
        expect(vAfter).toBeCloseTo(vBefore, 4);
    });

    it('comes to rest at a stop key', () => {
        const stopKeys = keys.map((k, index) => index === 1 ? { ...k, mode: 'stop' as TKeyframeMode } : k);
        const stopTrack = KeyframeUtil.createTrack(stopKeys);
        const eps = 1e-4;
        const f = stopTrack.keyFrames[1];
        const at = stopTrack.sample(f).target[1];
        expect(Math.abs(stopTrack.sample(f + eps).target[1] - at) / eps).toBeLessThan(1e-3);
        expect(Math.abs(stopTrack.sample(f - eps).target[1] - at) / eps).toBeLessThan(1e-3);
    });

    it('orbits around the target instead of cutting through it', () => {
        const orbitTrack = KeyframeUtil.createTrack([
            key(0, 0.01, [0, 0, 3], [0, 0, 0], 50),
            key(HOUR, 0.01, [0, 0, -3], [0, 0, 0], 1),
        ]);
        for (let f = 0; f < orbitTrack.totalFrames; f++) {
            expect(distance(orbitTrack.sample(f).position, [0, 0, 0])).toBeCloseTo(3, 9);
        }
    });

    it('takes the short way around across the azimuth seam', () => {
        const a = 170 * Math.PI / 180;
        const b = -170 * Math.PI / 180;
        const seamTrack = KeyframeUtil.createTrack([
            key(0, 0.01, [3 * Math.sin(a), 0, 3 * Math.cos(a)], [0, 0, 0], 10),
            key(HOUR, 0.01, [3 * Math.sin(b), 0, 3 * Math.cos(b)], [0, 0, 0], 1),
        ]);
        const middle = seamTrack.sample(5).position;
        expect(middle[0]).toBeCloseTo(0, 6);
        expect(middle[2]).toBeCloseTo(-3, 6); // azimuth 180°, not 0°
    });

    it('zooms logarithmically', () => {
        const zoomTrack = KeyframeUtil.createTrack([
            key(0, 0.01, [0, 0, 1], [0, 0, 0], 2),
            key(HOUR, 0.01, [0, 0, 100], [0, 0, 0], 1),
        ]);
        expect(zoomTrack.sample(1).position[2]).toBeCloseTo(10, 6);
    });


    describe('scaleFrames', () => {

        const keysWith = (...gaps: number[]): IKeyframe[] => [...gaps, 50].map((frames, i) => key(i * 1000, 180, [0, 0, 3], [0, 0, 0], frames));
        const gapsOf = (keys: IKeyframe[]) => keys.slice(0, -1).map(k => k.framesToNext);

        it('scales the gaps proportionally to the total', () => {
            const scaled = KeyframeUtil.scaleFrames(keysWith(30, 60, 30), 241);
            expect(gapsOf(scaled)).toEqual([60, 120, 60]);
            expect(KeyframeUtil.getTotalFrames(scaled)).toBe(241);
            // the last key's own frames are not a gap
            expect(scaled[3].framesToNext).toBe(50);
        });

        it('rounds so the gaps add up exactly, the largest remainders first', () => {
            const scaled = KeyframeUtil.scaleFrames(keysWith(10, 10, 10), 101);
            expect(gapsOf(scaled)).toEqual([34, 33, 33]);
            expect(KeyframeUtil.getTotalFrames(scaled)).toBe(101);
            const uneven = KeyframeUtil.scaleFrames(keysWith(7, 13, 29, 1), 77);
            expect(KeyframeUtil.getTotalFrames(uneven)).toBe(77);
        });

        it('keeps a frame in every gap', () => {
            const scaled = KeyframeUtil.scaleFrames(keysWith(1, 1000), 20);
            expect(gapsOf(scaled)).toEqual([1, 18]);
            expect(KeyframeUtil.getTotalFrames(scaled)).toBe(20);
            // fewer frames than gaps: one frame each
            expect(gapsOf(KeyframeUtil.scaleFrames(keysWith(5, 5, 5), 2))).toEqual([1, 1, 1]);
        });

        it('returns the keys as they are with fewer than two keys or nothing to change', () => {
            const one = keysWith();
            expect(KeyframeUtil.scaleFrames(one, 100)).toBe(one);
            const keys = keysWith(30, 30);
            expect(KeyframeUtil.scaleFrames(keys, 61)).toBe(keys);
            expect(KeyframeUtil.scaleFrames(keys, Number.NaN)).toBe(keys);
        });

    });

    it('interpolates the field of view evenly in its size on screen, within the range of the keys', () => {
        const track = KeyframeUtil.createTrack([
            key(0, 180, [0, 0, 5], [0, 0, 0], 10, 'smooth', 20),
            key(HOUR, 180, [0, 0, 5], [0, 0, 0], 10, 'smooth', 80),
            key(2 * HOUR, 180, [0, 0, 5], [0, 0, 0], 10, 'smooth', 80),
        ]);
        expect(track.sample(0).fov).toBeCloseTo(20, 9);
        expect(track.sample(10).fov).toBeCloseTo(80, 9);
        // halfway between the tangents of the half angles, not of the angles
        const half = Math.atan((Math.tan(10 * Math.PI / 180) + Math.tan(40 * Math.PI / 180)) / 2) * 360 / Math.PI;
        expect(track.sample(5).fov).toBeCloseTo(half, 6);
        for (let frame = 0; frame <= 20; frame++) {
            expect(track.sample(frame).fov).toBeGreaterThanOrEqual(20 - 1e-9);
            expect(track.sample(frame).fov).toBeLessThanOrEqual(80 + 1e-9);
        }
    });

});

export type TVec3 = [number, number, number];

/**
 * tangent mode of a keyframe
 *   smooth - the animation passes through the key without stopping (velocity is continuous)
 *   stop   - the animation eases into and out of the key (velocity is zero at the key)
 * the first and the last key always behave like 'stop'
 */
export type TKeyframeMode = 'smooth' | 'stop';

/**
 * the animated state of the scene at a single frame
 */
export interface IKeyframeSample {
    /**
     * simulated instant in milliseconds (utc)
     */
    instant: number;
    /**
     * how much the surface of the earth is bent
     */
    degS: number;
    /**
     * camera origin
     */
    position: TVec3;
    /**
     * camera (orbit controls) target
     */
    target: TVec3;
    /**
     * flight number, when the key was generated from a flight (shown on rendered frames)
     */
    flight?: string;
}

/**
 * a user defined key of a frame sequence
 */
export interface IKeyframe extends IKeyframeSample {
    id: string;
    /**
     * number of frames from this key to the next one (ignored on the last key)
     */
    framesToNext: number;
    mode: TKeyframeMode;
    /**
     * id of the uploaded flight the key was generated from, its keys are removed together with the flight
     */
    flightId?: string;
}

/**
 * a precomputed interpolation through a list of keyframes
 */
export interface IKeyframeTrack {
    /**
     * total number of frames, the first frame is the first key, the last frame is the last key
     */
    totalFrames: number;
    /**
     * frame index of each key
     */
    keyFrames: number[];
    /**
     * the interpolated state at the given (possibly fractional) frame, clamped to the track
     */
    sample(frame: number): IKeyframeSample;
}

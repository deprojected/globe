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
     * the camera's vertical field of view in degrees (see ILayerSettings.fov), 40 for keys stored before it was part of them
     */
    fov: number;
    /**
     * camera origin
     */
    position: TVec3;
    /**
     * camera (orbit controls) target
     */
    target: TVec3;
    /**
     * name of the path the key was generated from, i.e. a flight number (shown on rendered frames)
     */
    flight?: string;
    /**
     * date of the path the key was generated from (a flight's departure, an eclipse's greatest moment) in milliseconds (utc), shown after its name, none for a great circle
     */
    pathDate?: number;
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
     * id of the path (flight, great circle or eclipse, see PathUtil) the key was generated from, its keys are removed together with it
     */
    pathId?: string;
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

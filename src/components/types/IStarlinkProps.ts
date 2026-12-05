/**
 * definition of properties for the StarlinkComponent
 *
 * @author deprojected
 * @since 03.12.2026
 */
export interface IStarlinkProps {

    instant: number;
    degS: number;
    /**
     * url of the orbital elements (celestrak OMM json), defaults to /data/starlink.json
     */
    url?: string;
    /**
     * factor applied to satellite heights, 1 = true scale (~550km => 0.086 globe radii)
     */
    heightScale?: number;
    color?: number;
    /**
     * point size in pixels
     */
    size?: number;
    opacity?: number;
    /**
     * length of the trail behind each satellite in minutes, 0 (default) disables trails
     * starlink satellites move ~27° of orbit per 10 minutes
     */
    trailMinutes?: number;
    /**
     * number of line segments per trail, defaults to 8
     * cost scales with satellites * (trailSteps + 1) propagations per instant change
     */
    trailSteps?: number;
    /**
     * opacity at the head of the trail (fades to 0 at the tail), defaults to opacity
     */
    trailOpacity?: number;
    /**
     * opacity factor for satellites (and trail sections) in earth's shadow, defaults to 0.15
     * 1 disables the shadow effect, 0 hides eclipsed satellites
     */
    shadowOpacity?: number;

}

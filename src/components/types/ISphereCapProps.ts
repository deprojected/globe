export interface ISphereCapProps {
    offH: number;
    /**
     * the opening angle of the surface in degrees
     *   0 => a plane (will have to be treated separately in calculations due to division by zero problems)
     * 180 => a full sphere
     */
    degS: number;
    /**
     * segment count along the equator, i.e. 180 for one segment every 2 degrees
     */
    segW: number;
    /**
     * segment count along a meridian (from north to south), i.e. 90 for one segment every 2 degrees
     */
    segH: number;

    latA: number;
    latB: number;
}
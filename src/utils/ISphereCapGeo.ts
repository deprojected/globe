export interface ISphereCapGeo {
    /**
     * the opening angle of the surface in degrees
     *   0 => a plane (will have to be treated separately in calculations due to division by zero problems)
     * 180 => a full sphere
     */
    degS: number;
    scale: number;
    radius: number;
    center: number;
    /**
     * the scale factor applied to radius (thus affecting center)
     */
    areaF: number;
}
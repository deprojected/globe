/**
 * the scale bar lying on the ground, like printed on a globe: where its middle is and how long it is
 * there is one, how it looks and whether it is shown is part of the style (see ISymbology)
 *
 * @author deprojected
 * @since 30.12.2026
 */
export interface IScaleBar {
    /**
     * degrees, lon -180..180 east positive
     */
    lon: number;
    lat: number;
    /**
     * one of ScaleBarUtil.LENGTHS_KM
     */
    km: number;
}

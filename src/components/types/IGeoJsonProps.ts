/**
 * definition of properties for the GeojsonComponent
 *
 * @author deprojected
 * @since 26.08.2023
 */
export interface IGeoJsonProps {
    url: string;
    /**
     * the instant (epoch millis) used to color the lines by day and night
     */
    instant: number;
    degS: number;
    offH: number;
    opacity: number;
    /**
     * line width in pixels, defaults to 1
     */
    lineWidth?: number;
    /**
     * line color on the day side
     */
    color: number;
    /**
     * line color on the night side, the lines blend towards it through twilight (sun 0° to 12° below the horizon)
     * defaults to the day color at 25% brightness
     */
    nightColor?: number;
    /**
     * dim the lines by the depth of the water above them (i.e. submarine cables on the seafloor), see GeoJsonComponent
     * meant for lines in the sea only, land below sea level (Dead Sea, Caspian depression) would be dimmed as well
     */
    waterDim?: boolean;
}

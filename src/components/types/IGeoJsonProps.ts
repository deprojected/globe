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
     * line color on the day side
     */
    color: number;
    /**
     * line color on the night side, the lines blend towards it through twilight (sun 0° to 12° below the horizon)
     * defaults to the day color at 25% brightness
     */
    nightColor?: number;
}

/**
 * a flight parsed from a (FlightAware style) kml file
 * coordinates and times are parallel arrays, coordinates[i] was recorded at times[i]
 *
 * @author deprojected
 * @since 05.12.2026
 */
export interface IFlightTrack {
    id: string;
    fileName: string;
    /**
     * flight identifier, i.e. "DAL40"
     */
    name: string;
    /**
     * route description, i.e. "YSSY - KLAX"
     */
    route?: string;
    /**
     * [lon, lat, alt (meters)] per track point
     */
    coordinates: [number, number, number][];
    /**
     * epoch milliseconds per track point, ascending
     */
    times: number[];
    /**
     * first and last track time in epoch milliseconds (takeoff / landing)
     */
    start: number;
    end: number;
    /**
     * display color of the route
     */
    color: number;
}

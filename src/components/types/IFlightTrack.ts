/**
 * positions over time, a flight's route or another path keys can follow (see PathUtil)
 * coordinates and times are parallel arrays, coordinates[i] is reached at times[i]
 */
export interface ITrack {
    id: string;
    /**
     * i.e. the flight number "DAL40", shown on rendered frames of keys along the track
     */
    name: string;
    /**
     * [lon, lat, alt (meters)] per track point
     */
    coordinates: [number, number, number][];
    /**
     * epoch milliseconds per track point, ascending
     */
    times: number[];
    /**
     * first and last track time in epoch milliseconds (i.e. takeoff / landing)
     */
    start: number;
    end: number;
}

/**
 * a flight parsed from a (FlightAware style) kml file
 * coordinates were recorded at times
 *
 * @author deprojected
 * @since 05.12.2026
 */
export interface IFlightTrack extends ITrack {
    fileName: string;
    /**
     * route description, i.e. "YSSY - KLAX"
     */
    route?: string;
    /**
     * route, marker and label shown, true where not set (flights stored before it could be hidden), how they look is part of the style (see ISymbology)
     */
    visible?: boolean;
}

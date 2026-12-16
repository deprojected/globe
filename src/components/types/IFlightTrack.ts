import { ILabelOverride } from "./ILabelSymbol";
import { IRouteOverride } from "./IRouteSymbol";

/**
 * label of a flight: flight number and estimated ground speed, connected to the route by a leader line
 * the leader line points away from the surface, the label faces the camera, sizes are in output pixels (ScreenshotUtil.OUTPUT_DIM_Y high), so captured frames look like the view
 */
export interface IFlightLabel {
    visible: boolean;
    /**
     * where the leader line attaches, in percent of the route's length (0 departure, 100 arrival), used by eclipse paths, flights follow their marker instead
     */
    position: number;
    /**
     * length of the leader line in output pixels, seen from the side (it points away from the surface)
     */
    length: number;
    /**
     * what this label changes on the base symbols of its kind (see LabelSymbolUtil), not part of saved styles
     */
    labelSymbol?: ILabelOverride;
}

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
     * display color of the route
     */
    color: number;
    /**
     * route, marker and label shown, true where not set (flights stored before it could be hidden)
     */
    visible?: boolean;
    /**
     * label settings, defaults (FlightUtil.DEFAULT_LABEL) where not set
     */
    label?: Partial<IFlightLabel>;
    /**
     * what this route changes on the base route symbol of its kind (see RouteSymbolUtil), not part of saved styles
     */
    routeSymbol?: IRouteOverride;
}

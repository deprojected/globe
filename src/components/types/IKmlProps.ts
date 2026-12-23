import { IFlightTrack } from "./IFlightTrack";

/**
 * definition of properties for the KmlComponent
 * either an already parsed flight or the url of a kml file must be given
 *
 * @author deprojected
 * @since 26.08.2023
 */
export interface IKmlProps {
    flight?: IFlightTrack;
    url?: string;
    degS: number;
    offH: number;
    /**
     * share of the terrain's relief, the route's altitudes are on that scale (see FlightUtil.toAltitudeH)
     */
    reliefHeight: number;
    opacity: number;
    color: number;
    /**
     * stencil value of the route, so its transparent line is blended once per pixel (see LineStencilUtil)
     */
    stencilRef?: number;
    /**
     * width of the route in pixels, 3 if not given
     */
    width?: number;
    /**
     * the whole route dashed (else only the gaps in the track)
     */
    dashed?: boolean;
}

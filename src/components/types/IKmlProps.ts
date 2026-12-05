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
    opacity: number;
    color: number;
}

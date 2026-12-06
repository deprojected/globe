import { useMemo } from "react";
import { FlightUtil } from "../utils/FlightUtil";
import { GeoUtil } from "../utils/GeoUtil";
import LeaderLabelComponent from "./LeaderLabelComponent";
import { IFlightLabel, IFlightTrack } from "./types/IFlightTrack";

export interface IFlightLabelProps {
    flight: IFlightTrack;
    /**
     * the flight's label settings with defaults applied (FlightUtil.labelOf)
     */
    label: IFlightLabel;
    degS: number;
    offH: number;
}

/**
 * label of a flight (flight number and departure date), attached to the route by a leader line
 *
 * @author deprojected
 * @since 06.12.2026
 */
function FlightLabelComponent(props: IFlightLabelProps) {

    const { flight, label, degS, offH } = props;
    const { visible, position: percent, length } = label;

    // the anchor on the route, at the given percentage of its length
    const anchorInstant = useMemo(() => FlightUtil.instantAtDistance(flight, percent / 100), [flight.coordinates, flight.times, percent]);
    const { anchor, up } = useMemo(() => {
        const sample = FlightUtil.sample(flight, anchorInstant);
        return {
            anchor: FlightUtil.toScenePosition(sample, degS, offH),
            up: GeoUtil.degToSphereCapNrm(sample.lon - 180, sample.lat, GeoUtil.toSphereCapGeo(degS, offH)).normalize(),
        };
    }, [flight.coordinates, flight.times, anchorInstant, degS, offH]);

    return (
        <LeaderLabelComponent
            anchor={anchor}
            up={up}
            text={FlightUtil.toLabelText(flight)}
            color={flight.color}
            visible={visible}
            length={length}
        />
    );

}

export default FlightLabelComponent;

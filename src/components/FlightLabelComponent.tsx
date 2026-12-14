import { useMemo } from "react";
import { FlightUtil } from "../utils/FlightUtil";
import { GeoUtil } from "../utils/GeoUtil";
import LeaderLabelComponent from "./LeaderLabelComponent";
import { IFlightLabel, IFlightTrack } from "./types/IFlightTrack";
import { ILabelSymbols } from "./types/ILabelSymbol";

export interface IFlightLabelProps {
    flight: IFlightTrack;
    /**
     * the flight's label settings with defaults applied (FlightUtil.labelOf)
     */
    label: IFlightLabel;
    /**
     * the symbols of the label, resolved (see LabelSymbolUtil.resolve)
     */
    symbols: ILabelSymbols;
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

    const { flight, label, symbols, degS, offH } = props;
    const { visible, position: percent, length } = label;

    // the anchor on the route, at the given percentage of its length
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const anchorInstant = useMemo(() => FlightUtil.instantAtDistance(flight, percent / 100), [flight.coordinates, flight.times, percent]);
    const { anchor, up } = useMemo(() => {
        const sample = FlightUtil.sample(flight, anchorInstant);
        return {
            anchor: FlightUtil.toScenePosition(sample, degS, offH),
            up: GeoUtil.degToSphereCapNrm(sample.lon - 180, sample.lat, GeoUtil.toSphereCapGeo(degS, offH)).normalize(),
        };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [flight.coordinates, flight.times, anchorInstant, degS, offH]);

    return (
        <LeaderLabelComponent
            anchor={anchor}
            up={up}
            text={FlightUtil.toLabelText(flight)}
            textSymbol={symbols.text}
            leaderSymbol={symbols.leader}
            visible={visible}
            length={length}
        />
    );

}

export default FlightLabelComponent;

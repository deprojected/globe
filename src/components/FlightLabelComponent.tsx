import { useMemo } from "react";
import { FlightUtil } from "../utils/FlightUtil";
import LeaderLabelComponent from "./LeaderLabelComponent";
import { IFlightTrack } from "./types/IFlightTrack";
import { ILabelSymbols } from "./types/ILabelSymbol";

export interface IFlightLabelProps {
    flight: IFlightTrack;
    /**
     * the label sits at the flight's position at this instant, like the marker (see FlightMarkerComponent)
     */
    instant: number;
    /**
     * the label shown (while the flight is)
     */
    visible: boolean;
    /**
     * length of the leader line in output pixels, seen from the side (it points away from the surface)
     */
    length: number;
    /**
     * the symbols of the label, resolved (see LabelSymbolUtil.resolve)
     */
    symbols: ILabelSymbols;
    degS: number;
    offH: number;
    /**
     * share of the terrain's relief, the label follows the marker at its height on that scale (see FlightUtil.toAltitudeH)
     */
    reliefHeight: number;
    /**
     * called on a click on it, which selects it in the content panel (see SceneSelectUtil), none while nothing can be selected
     */
    onSelect?: () => void;
}

/**
 * label of a flight (flight number and estimated ground speed), attached by a leader line to the flight's marker, which it follows along the route
 *
 * @author deprojected
 * @since 06.12.2026
 */
function FlightLabelComponent(props: IFlightLabelProps) {

    const { flight, instant, visible, length, symbols, degS, offH, reliefHeight, onSelect } = props;

    // the anchor is the marker's position, at the departure before takeoff and at the arrival after landing
    const { anchor, up } = useMemo(() => {
        const { position, up } = FlightUtil.toSceneFrame(flight, instant, degS, offH, reliefHeight);
        return { anchor: position, up };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [flight.coordinates, flight.times, instant, degS, offH, reliefHeight]);

    return (
        <LeaderLabelComponent
            anchor={anchor}
            up={up}
            text={FlightUtil.toLabelText(flight)}
            suffix={FlightUtil.toLabelSuffix(flight, instant)}
            textSymbol={symbols.text}
            leaderSymbol={symbols.leader}
            visible={visible}
            length={length}
            onSelect={onSelect}
        />
    );

}

export default FlightLabelComponent;

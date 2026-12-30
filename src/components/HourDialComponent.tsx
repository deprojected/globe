import { HourDialUtil } from "../utils/HourDialUtil";
import GroundPrintComponent from "./GroundPrintComponent";
import { IGroundPrintLook } from "./types/ISymbology";

export interface IHourDialProps {
    look: IGroundPrintLook;
    instant: number;
    degS: number;
    /**
     * share of the terrain's relief, see GeoUtil.toTerrainHeight
     */
    reliefHeight: number;
}

const NORTH_POLE = { lon: 0, lat: 90 };

/**
 * the ring of 24 hours around the north pole, its 12 always below the sun (see HourDialUtil)
 *
 * @author deprojected
 * @since 30.12.2026
 */
function HourDialComponent(props: IHourDialProps) {

    const { look, instant, degS, reliefHeight } = props;
    return <GroundPrintComponent kind={HourDialUtil} place={NORTH_POLE} look={look} degS={degS} reliefHeight={reliefHeight} rotation={HourDialUtil.toRotation(instant)} />;

}

export default HourDialComponent;

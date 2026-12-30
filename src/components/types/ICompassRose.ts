import { IGroundPrint } from "./IGroundPrint";

/**
 * the compass rose as it is laid out: its place, and its sizes, which are part of the style (see ICompassRoseLook), its length is the diameter of its ring
 *
 * @author deprojected
 * @since 30.12.2026
 */
export interface ICompassRose extends IGroundPrint {
    /**
     * how far the rhumb lines go from its middle, one of CompassRoseUtil.REACHES_KM, 0 (TO_LAND) for up to the next land
     */
    reachKm: number;
}

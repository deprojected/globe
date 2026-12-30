import { IGroundPrint } from "./IGroundPrint";

/**
 * the compass rose on the ground, its length is the diameter of its ring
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

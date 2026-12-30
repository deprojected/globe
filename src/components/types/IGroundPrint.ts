/**
 * something printed on the ground, like on a globe (the scale bar, the key of the tints): where it is and how long it is
 * there is one of each, how it looks and whether it is shown is part of the style (see ISymbology)
 *
 * @author deprojected
 * @since 30.12.2026
 */
export interface IGroundPrint {
    /**
     * the place of its anchor (see IGroundPrintKind.ANCHOR), degrees, lon -180..180 east positive
     */
    lon: number;
    lat: number;
    /**
     * its length, along the parallel or, upright, along the meridian, one of the kind's LENGTHS_KM
     */
    km: number;
}

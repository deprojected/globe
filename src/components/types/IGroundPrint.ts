/**
 * where something printed on the ground lies (the scale bar, the key of the tints, the compass rose): the place of its anchor (see IGroundPrintKind.ANCHOR)
 * there is one of each, this is all of it that is content, its size, how it looks and whether it is shown are part of the style (see ISymbology)
 *
 * @author deprojected
 * @since 30.12.2026
 */
export interface IGroundPlace {
    /**
     * degrees, -180..180 east positive
     */
    lon: number;
    lat: number;
}

/**
 * a print as it is laid out: its place and its size
 */
export interface IGroundPrint extends IGroundPlace {
    /**
     * its length, along the parallel or, upright, along the meridian, or its diameter, one of the kind's LENGTHS_KM (see IGroundPrintLook)
     */
    km: number;
}

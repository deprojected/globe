import { IGroundPlace } from "./IGroundPrint";

/**
 * a ship or a sea creature on the globe: where it is, its size, how many waves there are around it and whether it is shown, their overall size and look are part of the style (see ISymbology)
 * there is one of each (see CreatureUtil.DRAWINGS), they can be moved, not added or removed
 *
 * @author deprojected
 * @since 30.12.2026
 */
export interface ICreature extends IGroundPlace {
    /**
     * the id of its drawing
     */
    id: string;
    /**
     * its size as a multiple of the size set for all (see ICreatureDrawing.scale for the one at first)
     */
    scale: number;
    /**
     * 0..1, how many waves there are around it, 0 for none; with more than half the gaps between them fill and they reach further (see WaveUtil.toMesh)
     */
    waves: number;
    visible: boolean;
}

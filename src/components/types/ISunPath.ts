import { IGroundLabel } from "./IGroundLabel";

/**
 * the course of the sun over a place picked on the globe, on the day there that holds the scene's instant: a place with a name, like a label on the ground
 * when and where the sun rises, stands and sets follows from the place and the instant, it is not stored (see SunPathUtil)
 * how sun paths look is part of the style (see ISymbology)
 *
 * @author deprojected
 * @since 02.01.2027
 */
export type ISunPath = IGroundLabel;

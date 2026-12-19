import { IGreatCircleEnd } from "./IGreatCircle";

/**
 * a spherical triangle through three places picked on the globe, its sides the short ways along the great circles through them
 * the numbers (angles, spherical excess, area, see TriangleUtil) follow from the corners, they are not stored
 * how triangles look is part of the style (see ISymbology)
 *
 * @author deprojected
 * @since 19.12.2026
 */
export interface ITriangle {
    id: string;
    /**
     * the corners A, B and C, labelled with their text and angle
     */
    corners: [IGreatCircleEnd, IGreatCircleEnd, IGreatCircleEnd];
    visible: boolean;
}

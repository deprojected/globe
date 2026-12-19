import { IGreatCircleEnd } from "./IGreatCircle";

/**
 * a spherical triangle through three places picked on the globe, its sides the short ways along the great circles through them, or a strip of them: every further corner forms another triangle with a side of those before
 * the numbers (angles, spherical excess, area, see TriangleUtil) follow from the corners, they are not stored
 * how triangles look is part of the style (see ISymbology)
 *
 * @author deprojected
 * @since 19.12.2026
 */
export interface ITriangle {
    id: string;
    /**
     * the corners A, B and C, and those added to the strip (D, E ...), labelled with their text
     */
    corners: IGreatCircleEnd[];
    /**
     * per corner from the fourth on the side it is joined to, as the places of the side's ends in the corners (see TriangleStripUtil.toJoin), empty for a single triangle
     */
    joins: [number, number][];
    /**
     * the arc from the middle of the first to the middle of the last triangle of a strip drawn, labelled with the radius it gives (see TriangleArcComponent), nothing to draw for a single triangle
     */
    arcShown: boolean;
    /**
     * the verticals at the ends of the arc drawn too, down to the center of the earth
     */
    verticalsShown: boolean;
    visible: boolean;
}

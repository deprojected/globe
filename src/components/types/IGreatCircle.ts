/**
 * one end of a great circle, labelled like a label on the ground
 */
export interface IGreatCircleEnd {
    text: string;
    /**
     * degrees, lon -180..180 east positive
     */
    lon: number;
    lat: number;
}

/**
 * a great circle through two places picked on the globe
 * the part between them (the short way) is drawn like a flight route, the rest of the circle as a thin line in the same color
 * how great circles look is part of the style (see ISymbology)
 *
 * @author deprojected
 * @since 08.12.2026
 */
export interface IGreatCircle {
    id: string;
    from: IGreatCircleEnd;
    to: IGreatCircleEnd;
    visible: boolean;
}

/**
 * what the next click on the globe does: place a label, the start or the end of a great circle, a corner of a triangle, the next corner of a strip of triangles, or the feature a buffer is made from, its radius, or another radius of it, or a sun path, or move the scale bar
 */
export type TPickMode = 'label' | 'circleFrom' | 'circleTo' | 'triangleA' | 'triangleB' | 'triangleC' | 'triangleNext' | 'bufferSource' | 'bufferRadius' | 'bufferNext' | 'sunPath' | 'scaleBar' | 'tintKey' | 'compassRose' | 'creature';

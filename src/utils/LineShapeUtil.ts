import { Vector3 } from 'three';

/**
 * shapes made of lines, shared by the drawings of the axis layer (see AxisComponent, MoonComponent)
 *
 * @author deprojected
 * @since 09.12.2026
 */
export class LineShapeUtil {

    /**
     * length of the open segment in a path, just ahead of its arrowhead (the sun's and the moon's daily paths)
     */
    static readonly PATH_GAP = 0.1;

    /**
     * an open arrowhead as two lines meeting at the tip, lying in the plane of direction and side
     * @param tip where the arrow points to
     * @param direction the way the arrow points, unit length
     * @param side perpendicular to direction, unit length
     * @param length how far the two lines reach back from the tip
     * @param width how far apart the two line ends are
     */
    static toChevron(tip: Vector3, direction: Vector3, side: Vector3, length: number, width: number): Vector3[] {
        const back = tip.clone().addScaledVector(direction, -length);
        return [
            back.clone().addScaledVector(side, width / 2),
            tip.clone(),
            back.clone().addScaledVector(side, -width / 2),
        ];
    }

}

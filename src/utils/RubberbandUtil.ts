import { TPickMode } from "../components/types/IGreatCircle";
import { ITriangle } from "../components/types/ITriangle";
import { GreatCircleUtil } from "./GreatCircleUtil";
import { TriangleStripUtil } from "./TriangleStripUtil";

interface ILonLat {
    lon: number;
    lat: number;
}

/**
 * the lines shown while a great circle or a triangle is placed, from the places picked so far to the one under the mouse
 */
export interface IRubberband {
    /**
     * whose line's color and width it takes
     */
    kind: 'circle' | 'triangle';
    /**
     * the ends of each line, drawn the short way along the great circle through them
     */
    lines: [ILonLat, ILonLat][];
}

/**
 * the rubberband: what a click at the place under the mouse would draw
 *
 * @author deprojected
 * @since 25.12.2026
 */
export class RubberbandUtil {

    /**
     * the lines for what is being picked, undefined where there are none
     * a line whose ends are the same or opposite places is left out, there is no single great circle through them
     * @param picked the places picked so far
     * @param strip the triangle that gets another corner
     * @param place the place a click would take, undefined off the globe (the sides between places picked already stay)
     */
    static toRubberband(picking: TPickMode | undefined, picked: ILonLat[], strip: ITriangle | undefined, place: ILonLat | undefined): IRubberband | undefined {
        const kind = picking === 'circleTo' ? 'circle' : 'triangle';
        const lines: [ILonLat, ILonLat][] = [];
        if (picking === 'circleTo' || picking === 'triangleB' || picking === 'triangleC') {
            for (let i = 1; i < picked.length; i++) {
                lines.push([picked[i - 1], picked[i]]);
            }
            if (place) {
                picked.forEach(end => lines.push([end, place]));
            }
        } else if (picking === 'triangleNext' && strip && place) {
            // the side it would be joined to, none where a corner can not be added
            const side = TriangleStripUtil.toJoin(strip, place);
            if (typeof side !== 'string') {
                side.forEach(corner => lines.push([strip.corners[corner], place]));
            }
        }
        const defined = lines.filter(([a, b]) => GreatCircleUtil.isDefined(a, b));
        return defined.length > 0 ? { kind, lines: defined } : undefined;
    }

}

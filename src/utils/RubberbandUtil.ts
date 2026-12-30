import { Position } from "geojson";
import { IDrawing, TDrawingEdges } from "../components/types/IDrawing";
import { TPickMode } from "../components/types/IGreatCircle";
import { ITriangle } from "../components/types/ITriangle";
import { TGeoJsonLayerGeometry, TGeoJsonLayerKind } from "../components/types/IGeoJsonLayer";
import { BufferUtil } from "./BufferUtil";
import { DrawingUtil } from "./DrawingUtil";
import { GreatCircleUtil, TLonLat } from "./GreatCircleUtil";
import { TriangleStripUtil } from "./TriangleStripUtil";

interface ILonLat {
    lon: number;
    lat: number;
}

/**
 * the lines shown while a great circle or a triangle is placed, from the places picked so far to the one under the mouse, or the outline of a buffer through the mouse, or a line or polygon being drawn
 */
export interface IRubberband {
    /**
     * whose line's color and width it takes, those of drawings for what is moved too
     */
    kind: 'circle' | 'triangle' | 'buffer' | 'drawing';
    /**
     * the ends of each line, drawn the short way along the great circle through them
     */
    lines: [ILonLat, ILonLat][];
    /**
     * the outline of a buffer (see BufferUtil.toRing), or the line drawn so far, straight in lon/lat from one place to the next
     */
    rings?: TLonLat[][];
    /**
     * places shown with a dot, the vertices drawn so far
     */
    dots?: TLonLat[];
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

    /**
     * from where something printed on the ground, a ship or a creature lies now, marked with a dot, to where a click would move it, the dot alone while the mouse is off the globe
     */
    static toMoveRubberband(from: ILonLat, place: ILonLat | undefined): IRubberband {
        return { kind: 'drawing', lines: place && GreatCircleUtil.isDefined(from, place) ? [[from, place]] : [], dots: [[from.lon, from.lat]] };
    }

    /**
     * the outline a buffer would get with the radius under the mouse, undefined without one
     */
    static toBufferRubberband(source: TGeoJsonLayerGeometry | undefined, radiusKm: number | undefined): IRubberband | undefined {
        return source && radiusKm !== undefined ? { kind: 'buffer', lines: [], rings: BufferUtil.toRing(source, radiusKm, true) } : undefined;
    }

    /**
     * a line or polygon with its vertices so far and the place under the mouse, a polygon closed back to its first vertex, undefined before the first vertex
     */
    static toDrawingRubberband(kind: TGeoJsonLayerKind, positions: Position[], edges: TDrawingEdges, place: Position | undefined): IRubberband | undefined {
        if (kind === 'point' || positions.length === 0) {
            return undefined;
        }
        const vertices = place && DrawingUtil.isApart(positions[positions.length - 1], place) ? [...positions, place] : positions;
        const closed = kind === 'polygon' && vertices.length > 2 ? [...vertices, vertices[0]] : vertices;
        const path = DrawingUtil.toPath(closed, edges) as TLonLat[];
        return { kind: 'drawing', lines: [], rings: path.length > 1 ? [path] : [], dots: positions as TLonLat[] };
    }

    /**
     * the vertices of an element whose places can be moved, with its lines while one of them is
     */
    static toMovingRubberband({ kind, positions, edges }: IDrawing, moving: boolean): IRubberband {
        const closed = kind === 'polygon' ? [...positions, positions[0]] : positions;
        return { kind: 'drawing', lines: [], rings: moving && kind !== 'point' ? [DrawingUtil.toPath(closed, edges) as TLonLat[]] : [], dots: positions as TLonLat[] };
    }

}

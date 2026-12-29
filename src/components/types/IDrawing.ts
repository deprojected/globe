import { Position } from "geojson";
import { TGeoJsonLayerKind } from "./IGeoJsonLayer";

/**
 * how the edges of a drawn line or polygon run between its vertices
 * shortest: the short way along the great circle, like great circles and triangles
 * grid: straight in lon/lat, like the edges of geodata, i.e. along a parallel between two places on it
 */
export type TDrawingEdges = 'shortest' | 'grid';

/**
 * a point, line or polygon drawn on the globe
 * the elements of one kind with the same group name make up one geojson layer, which holds their look and whether they are shown (see DrawingUtil.toLayers)
 *
 * @author deprojected
 * @since 28.12.2026
 */
export interface IDrawing {
    id: string;
    kind: TGeoJsonLayerKind;
    name: string;
    /**
     * the name of its group, never empty (see DrawingUtil.toGroup)
     */
    group: string;
    edges: TDrawingEdges;
    /**
     * the vertices as placed, lon -180..180: one for a point, at least two for a line, at least three for a polygon (its first is not repeated at the end)
     */
    positions: Position[];
    /**
     * a polygon made by a tool (see PolygonToolUtil) instead of clicks, it has no positions then: the outer ring and the holes of each of its parts, straight in lon/lat, cut along the antimeridian, its places can not be moved
     */
    parts?: Position[][][];
}

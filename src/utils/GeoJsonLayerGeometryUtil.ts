import { Position } from "geojson";
import { ShapeUtils, Vector2 } from "three";
import { IGeoJsonLayerFeature } from "../components/types/IGeoJsonLayer";
import { IRasterData } from "../raster/IRasterData";
import { TerrainUtil } from "./TerrainUtil";

/**
 * vertices on the terrain
 */
export interface IGeoJsonVertexData {
    /**
     * degrees, lon -180..180
     */
    lons: Float64Array;
    lats: Float64Array;
    /**
     * raster value of the rendered terrain at the vertex (see TerrainUtil.toSurfaceValueUV)
     */
    values: Float32Array;
    /**
     * index of the feature the vertex belongs to (for its color)
     */
    features: Uint32Array;
}

/**
 * everything a geojson layer draws, independent of curvature and symbology
 */
export interface IGeoJsonLayerGeometry {
    /**
     * polygon fills, triangles through index
     */
    fill: IGeoJsonVertexData & { index: Uint32Array };
    /**
     * lines and polygon outlines, every two consecutive vertices form one segment
     */
    lines: IGeoJsonVertexData & {
        /**
         * 1 for vertices of polygon outlines, 0 for those of lines, outlines are drawn in a lighter shade so they show on an opaque fill
         */
        outlines: Uint8Array;
    };
    points: IGeoJsonVertexData;
}

/**
 * growable vertex list
 */
class VertexBuilder {

    readonly lons: number[] = [];
    readonly lats: number[] = [];
    readonly values: number[] = [];
    readonly features: number[] = [];

    constructor(private readonly rasterData: IRasterData) { }

    /**
     * add a vertex at grid position u, v
     * @returns the index of the vertex
     */
    addUV(u: number, v: number, feature: number): number {
        this.lons.push(TerrainUtil.toLon(u));
        this.lats.push(TerrainUtil.toLat(v));
        this.values.push(TerrainUtil.toSurfaceValueUV(u, v, this.rasterData));
        this.features.push(feature);
        return this.lons.length - 1;
    }

    toData(): IGeoJsonVertexData {
        return {
            lons: new Float64Array(this.lons),
            lats: new Float64Array(this.lats),
            values: new Float32Array(this.values),
            features: new Uint32Array(this.features),
        };
    }

}

/**
 * grid coordinates (u, v pairs) of a line, longitudes unwrapped across the antimeridian
 */
const toLineUV = (coordinates: Position[]): number[] => TerrainUtil.unwrapLons(coordinates).flatMap(([lon, lat]) => [TerrainUtil.toU(lon), TerrainUtil.toV(lat)]);

/**
 * latitude beyond which an outline edge counts as running along a pole (see isCutEdge)
 */
const POLE_EDGE_LAT = 89.5;

/**
 * true for a longitude on the antimeridian (±180, in any unwrapped turn)
 */
const isOnAntimeridian = (lon: number): boolean => {
    const turns = (lon + 180) / 360;
    return Math.abs(turns - Math.round(turns)) < 1e-9;
};

/**
 * true for an outline edge where a dataset cut a polygon, not a real boundary: along the antimeridian (i.e. Russia, Fiji, Antarctica) or along a pole (Antarctica)
 * the fill is closed there, the outline is left out, it would draw a line across the land or to the pole
 */
const isCutEdge = ([lonA, latA]: [number, number], [lonB, latB]: [number, number]): boolean => {
    return (isOnAntimeridian(lonA) && isOnAntimeridian(lonB)) || (Math.abs(latA) >= POLE_EDGE_LAT && Math.abs(latB) >= POLE_EDGE_LAT);
};

/**
 * options for GeoJsonLayerGeometryUtil.build
 */
export interface IGeoJsonLayerBuildOptions {
    /**
     * build the polygon fills (the costly part), false for outlines only (i.e. while the fill is fully transparent)
     */
    fill: boolean;
}

/**
 * a polygon ring in unwrapped lon/lat, without the closing point
 * a ring around a pole (its unwrapped longitudes end a full turn away from the start, i.e. Antarctica in some datasets) is closed along the pole (two points added at its end, poleClosed)
 * @param refLon the ring is shifted by full turns to be closest to this longitude (holes to their outer ring)
 */
const toRing = (coordinates: Position[], refLon?: number): { ring: [number, number][], poleClosed: boolean } => {

    let ring = TerrainUtil.unwrapLons(coordinates);

    const first = ring[0];
    const last = ring[ring.length - 1];
    const turns = Math.round((last[0] - first[0]) / 360);
    const poleClosed = turns !== 0 && Math.abs(last[1] - first[1]) < 1e-9;
    if (poleClosed) {
        const meanLat = ring.reduce((sum, [, lat]) => sum + lat, 0) / ring.length;
        const poleLat = meanLat >= 0 ? 90 : -90;
        ring.push([last[0], poleLat], [first[0], poleLat]);
    } else if (ring.length > 1 && last[0] === first[0] && last[1] === first[1]) {
        ring = ring.slice(0, -1);
    }

    if (refLon !== undefined) {
        const meanLon = ring.reduce((sum, [lon]) => sum + lon, 0) / ring.length;
        const shift = Math.round((refLon - meanLon) / 360) * 360;
        if (shift !== 0) {
            ring = ring.map(([lon, lat]) => [lon + shift, lat]);
        }
    }
    return { ring, poleClosed };

};

/**
 * build the geometry of uploaded geojson features on the terrain
 * lines are split at every edge of the globe's land mesh they cross, polygons are triangulated and their triangles cut to the mesh triangles, so both follow the rendered terrain exactly (see TerrainUtil)
 * lines between positions are straight in lon/lat, as RFC 7946 defines them
 *
 * @author deprojected
 * @since 07.12.2026
 */
export class GeoJsonLayerGeometryUtil {

    static build(features: IGeoJsonLayerFeature[], rasterData: IRasterData, options: IGeoJsonLayerBuildOptions = { fill: true }): IGeoJsonLayerGeometry {

        const fill = new VertexBuilder(rasterData);
        const fillIndex: number[] = [];
        const lines = new VertexBuilder(rasterData);
        const lineOutlines: number[] = [];
        const points = new VertexBuilder(rasterData);

        const addLine = (uvs: number[], feature: number, outline = false) => {
            const dense = TerrainUtil.densifyLineUV(uvs);
            for (let i = 2; i < dense.length; i += 2) {
                lines.addUV(dense[i - 2], dense[i - 1], feature);
                lines.addUV(dense[i], dense[i + 1], feature);
                lineOutlines.push(outline ? 1 : 0, outline ? 1 : 0);
            }
        };

        const addPoint = ([lon, lat]: Position, feature: number) => {
            points.addUV(TerrainUtil.toU(lon), TerrainUtil.toV(lat), feature);
        };

        const addPolygon = (rings: Position[][], feature: number) => {

            const outerRing = toRing(rings[0]);
            const outer = outerRing.ring;
            if (outer.length < 3) {
                return;
            }
            const refLon = outer.reduce((sum, [lon]) => sum + lon, 0) / outer.length;
            const holeRings = rings.slice(1).map(ring => toRing(ring, refLon)).filter(({ ring }) => ring.length >= 3);
            const holes = holeRings.map(({ ring }) => ring);

            // outlines, without the segments added to close a ring along the pole, split where the dataset cut the polygon (see isCutEdge)
            [outerRing, ...holeRings].forEach(({ ring, poleClosed }) => {
                const closed = poleClosed ? ring.slice(0, -2) : [...ring, ring[0]];
                let run: [number, number][] = [closed[0]];
                const flush = () => {
                    if (run.length >= 2) {
                        addLine(run.flatMap(([lon, lat]) => [TerrainUtil.toU(lon), TerrainUtil.toV(lat)]), feature, true);
                    }
                };
                for (let i = 1; i < closed.length; i++) {
                    if (isCutEdge(closed[i - 1], closed[i])) {
                        flush();
                        run = [];
                    }
                    run.push(closed[i]);
                }
                flush();
            });

            if (!options.fill) {
                return;
            }

            // triangulated in grid space, triangulateShape may reorder and trim the given arrays, the face indices refer to them afterwards
            const contour = outer.map(([lon, lat]) => new Vector2(TerrainUtil.toU(lon), TerrainUtil.toV(lat)));
            const holeContours = holes.map(ring => ring.map(([lon, lat]) => new Vector2(TerrainUtil.toU(lon), TerrainUtil.toV(lat))));
            const faces = ShapeUtils.triangulateShape(contour, holeContours);
            const shapeVertices = [contour, ...holeContours].flat();

            // vertices of the mesh grid are shared by the triangles of this polygon (one color per feature, so not across features)
            const gridVertices = new Map<number, number>();
            const addGridVertex = (col: number, row: number): number => {
                const key = row * 100000 + col + 50000;
                let index = gridVertices.get(key);
                if (index === undefined) {
                    index = fill.addUV(col, row, feature);
                    gridVertices.set(key, index);
                }
                return index;
            };

            for (const [a, b, c] of faces) {
                const triangle = [shapeVertices[a].x, shapeVertices[a].y, shapeVertices[b].x, shapeVertices[b].y, shapeVertices[c].x, shapeVertices[c].y];
                TerrainUtil.clipTriangleToMesh(
                    triangle,
                    (c0, r0, c1, r1, c2, r2) => fillIndex.push(addGridVertex(c0, r0), addGridVertex(c1, r1), addGridVertex(c2, r2)),
                    piece => {
                        // convex, so a fan from the first point
                        const indices: number[] = [];
                        for (let i = 0; i < piece.length; i += 2) {
                            indices.push(fill.addUV(piece[i], piece[i + 1], feature));
                        }
                        for (let i = 1; i < indices.length - 1; i++) {
                            fillIndex.push(indices[0], indices[i], indices[i + 1]);
                        }
                    }
                );
            }

        };

        features.forEach(({ geometry }, feature) => {
            switch (geometry.type) {
                case 'Point':
                    addPoint(geometry.coordinates, feature);
                    break;
                case 'MultiPoint':
                    geometry.coordinates.forEach(c => addPoint(c, feature));
                    break;
                case 'LineString':
                    addLine(toLineUV(geometry.coordinates), feature);
                    break;
                case 'MultiLineString':
                    geometry.coordinates.forEach(c => addLine(toLineUV(c), feature));
                    break;
                case 'Polygon':
                    addPolygon(geometry.coordinates, feature);
                    break;
                case 'MultiPolygon':
                    geometry.coordinates.forEach(c => addPolygon(c, feature));
                    break;
            }
        });

        return {
            fill: { ...fill.toData(), index: new Uint32Array(fillIndex) },
            lines: { ...lines.toData(), outlines: new Uint8Array(lineOutlines) },
            points: points.toData(),
        };

    }

}

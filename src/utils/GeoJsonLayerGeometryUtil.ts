import { Position } from "geojson";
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
 * true for an outline edge where a dataset cut a polygon, not a real boundary: along the antimeridian (i.e. Russia, Fiji, Antarctica) or along a pole (Antarctica, along a parallel beyond POLE_EDGE_LAT)
 * edges near a pole that cross the parallels are real (i.e. the polar squares of the mgrs grid)
 * the fill is closed there, the outline is left out, it would draw a line across the land or to the pole
 * an edge from one side of the antimeridian to the other runs along a parallel all the way around (i.e. the Southern Ocean's at 60°S), it is a real boundary
 */
const isCutEdge = ([lonA, latA]: [number, number], [lonB, latB]: [number, number]): boolean => {
    return (isOnAntimeridian(lonA) && Math.abs(lonA - lonB) < 1e-9) || (Math.abs(latA) >= POLE_EDGE_LAT && Math.abs(latA - latB) < 1e-9);
};

/**
 * a position as text, its longitude in -180..180 (rings are unwrapped and shifted by full turns), rounded far below the precision of geodata, so equal positions of two polygons give equal keys
 */
const toPositionKey = ([lon, lat]: [number, number]): string => `${(((lon + 180) % 360 + 360) % 360 - 180).toFixed(9)},${lat.toFixed(9)}`;

/**
 * an edge as text, the same in both directions (two neighbors run along their shared border in opposite directions)
 */
const toEdgeKey = (a: [number, number], b: [number, number]): string => {
    const keyA = toPositionKey(a);
    const keyB = toPositionKey(b);
    return keyA < keyB ? `${keyA}|${keyB}` : `${keyB}|${keyA}`;
};

/**
 * true if a ring is a plain polygon in -180..180 already: the dataset cut it along the antimeridian (an edge on it, between two latitudes), its edges are straight in lon/lat as RFC 7946 has it, also those longer than half a turn
 * i.e. a band around a pole like the Southern Ocean (60°S along parallels, in one edge all the way around or in pieces, down the antimeridian to the coast), or Antarctica closed along the pole by the dataset, such a ring is not unwrapped
 * a ring around a pole without legs along the antimeridian only steps from 180 to -180 where its coast crosses it, it is closed along the pole (see toRing)
 */
const isPlainRing = (coordinates: Position[]): boolean => {
    return coordinates.some((position, i) => {
        const previous = coordinates[(i + coordinates.length - 1) % coordinates.length];
        return isOnAntimeridian(position[0]) && position[0] === previous[0] && position[1] !== previous[1];
    });
};

/**
 * a polygon ring in unwrapped lon/lat, without the closing point
 * a ring around a pole (its unwrapped longitudes end a full turn away from the start, i.e. Antarctica in some datasets) is closed along the pole (two points added at its end, poleClosed)
 * a ring cut along the antimeridian (see isPlainRing) is taken as it is, it is closed already (the Southern Ocean would otherwise be closed along the pole, turning it into Antarctica)
 * @param refLon the ring is shifted by full turns to be closest to this longitude (holes to their outer ring)
 */
const toRing = (coordinates: Position[], refLon?: number): { ring: [number, number][], poleClosed: boolean } => {

    const plain = isPlainRing(coordinates);
    let ring = plain ? coordinates.map(([lon, lat]): [number, number] => [lon, lat]) : TerrainUtil.unwrapLons(coordinates);

    const first = ring[0];
    const last = ring[ring.length - 1];
    const turns = Math.round((last[0] - first[0]) / 360);
    const poleClosed = !plain && turns !== 0 && Math.abs(last[1] - first[1]) < 1e-9;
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
 * lines and polygon outlines are split at every edge of the globe's land mesh they cross, so they follow the rendered terrain exactly (see TerrainUtil)
 * polygon fills are not geometry, they are drawn onto the ground (see GroundFillUtil)
 * lines between positions are straight in lon/lat, as RFC 7946 defines them
 * a border two polygons share (the same edge, between the same positions) is drawn once, with the polygon that comes first in the layer (its color, width and dashes):
 * drawn twice, the copies ran in opposite directions, their dashes out of step, and only the first one drawn showed anyway (see the stencil in GeoJsonLayerComponent)
 *
 * @author deprojected
 * @since 07.12.2026
 */
export class GeoJsonLayerGeometryUtil {

    /**
     * a polygon ring in unwrapped lon/lat, closed along the pole if it runs around one, also used to draw fills into the ground texture (see GroundFillUtil)
     */
    static readonly toRing = toRing;

    /**
     * see isCutEdge, also left out of the outline of a buffer's feature (see BufferUtil.toFeature)
     */
    static readonly isCutEdge = isCutEdge;

    static build(features: IGeoJsonLayerFeature[], rasterData: IRasterData): IGeoJsonLayerGeometry {

        const lines = new VertexBuilder(rasterData);
        const lineOutlines: number[] = [];
        const points = new VertexBuilder(rasterData);
        // the polygon edges drawn so far, by toEdgeKey
        const outlineEdges = new Set<string>();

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

            // outlines, without the segments added to close a ring along the pole, split where the dataset cut the polygon (see isCutEdge) and where an edge was drawn already (a border shared with a polygon before)
            [outerRing, ...holeRings].forEach(({ ring, poleClosed }) => {
                const closed = poleClosed ? ring.slice(0, -2) : [...ring, ring[0]];
                let run: [number, number][] = [closed[0]];
                const flush = () => {
                    if (run.length >= 2) {
                        addLine(run.flatMap(([lon, lat]) => [TerrainUtil.toU(lon), TerrainUtil.toV(lat)]), feature, true);
                    }
                };
                for (let i = 1; i < closed.length; i++) {
                    const key = toEdgeKey(closed[i - 1], closed[i]);
                    if (isCutEdge(closed[i - 1], closed[i]) || outlineEdges.has(key)) {
                        flush();
                        run = [];
                    } else {
                        outlineEdges.add(key);
                    }
                    run.push(closed[i]);
                }
                flush();
            });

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
            lines: { ...lines.toData(), outlines: new Uint8Array(lineOutlines) },
            points: points.toData(),
        };

    }

}

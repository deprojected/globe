import { difference } from "@turf/difference";
import { featureCollection, multiPolygon } from "@turf/helpers";
import { intersect } from "@turf/intersect";
import { union } from "@turf/union";
import { Position } from "geojson";
import { TGeoJsonLayerGeometry } from "../components/types/IGeoJsonLayer";
import { BufferUtil } from "./BufferUtil";
import { GeoJsonLayerGeometryUtil } from "./GeoJsonLayerGeometryUtil";

/**
 * polygons as the clipping takes and gives them: each an outer ring and its holes, closed, in -180..180, cut along the antimeridian and closed along a pole
 */
export type TParts = Position[][][];

export type TPolygonTool = 'intersect' | 'union' | 'difference';

/**
 * decimals of the longitudes and latitudes, about 10 cm, as RFC 7946 suggests; the same place of two shapes stays the same place
 */
const DECIMALS = 6;
/**
 * a part with less than this (in square degrees) is a sliver left by rounding
 */
const MIN_AREA = 1e-11;
/**
 * an edge longer than half a turn would be taken for one across the antimeridian (see TerrainUtil.unwrapLons), those along a pole can be
 */
const MAX_EDGE_LON = 90;

type TRing = [number, number][];

const WORLD: TParts = [[[[-180, -90], [180, -90], [180, 90], [-180, 90], [-180, -90]]]];

const round = (value: number): number => {
    const factor = 10 ** DECIMALS;
    // no -0
    return Math.round(value * factor) / factor + 0;
};

/**
 * rounded, without the positions that fall together
 */
const toRounded = (positions: Position[]): Position[] => positions
    .map(([lon, lat]) => [round(lon), round(lat)])
    .filter(([lon, lat], i, all) => i === 0 || lon !== all[i - 1][0] || lat !== all[i - 1][1]);

/**
 * positive for a counterclockwise ring, measured from its first position, which keeps the numbers small
 */
const toArea = (ring: Position[]): number => {
    const [lon0, lat0] = ring[0];
    return ring.reduce((sum, [lonA, latA], i) => {
        const [lonB, latB] = ring[(i + 1) % ring.length];
        return sum + (lonA - lon0) * (latB - lat0) - (lonB - lon0) * (latA - lat0);
    }, 0) / 2;
};

const isUsable = (ring: Position[]): boolean => ring.length >= 4 && Math.abs(toArea(ring)) >= MIN_AREA;

/**
 * even-odd test in plain lon/lat
 */
const isInRing = (ring: Position[], [lon, lat]: Position): boolean => {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [lonI, latI] = ring[i];
        const [lonJ, latJ] = ring[j];
        if ((latI > lat) !== (latJ > lat) && lon < (lonJ - lonI) * (lat - latI) / (latJ - latI) + lonI) {
            inside = !inside;
        }
    }
    return inside;
};

/**
 * the parts of a ring on one side of a meridian, all of it if it does not reach across
 * the pieces of the ring on that side are joined along the meridian: sorted by latitude their ends are the borders of the stretches inside of the polygon, so each two of them belong together
 */
const cutAt = (ring: TRing, lon: number, side: 'east' | 'west'): TRing[] => {

    const isInside = (p: [number, number]) => side === 'east' ? p[0] > lon : p[0] < lon;
    const firstOutside = ring.findIndex(p => !isInside(p));
    if (firstOutside < 0) {
        return [ring];
    }

    const chains: TRing[] = [];
    let chain: TRing | undefined;
    for (let i = 0; i < ring.length; i++) {
        const a = ring[(firstOutside + i) % ring.length];
        const b = ring[(firstOutside + i + 1) % ring.length];
        if (isInside(a) !== isInside(b)) {
            const crossing: [number, number] = [lon, a[1] + (b[1] - a[1]) * (lon - a[0]) / (b[0] - a[0])];
            if (chain) {
                chain.push(crossing);
                chains.push(chain);
                chain = undefined;
            } else {
                chain = [crossing];
            }
        }
        if (isInside(b)) {
            chain?.push(b);
        }
    }

    const ends = chains.flatMap((c, index) => [{ index, start: true, lat: c[0][1] }, { index, start: false, lat: c[c.length - 1][1] }]).sort((a, b) => a.lat - b.lat);
    const partnerOf = (index: number, start: boolean) => ends[ends.findIndex(e => e.index === index && e.start === start) ^ 1];
    const used = new Set<number>();
    const result: TRing[] = [];
    chains.forEach((_chain, first) => {
        if (used.has(first)) {
            return;
        }
        const joined: TRing = [];
        let next = { index: first, start: true };
        while (!used.has(next.index)) {
            used.add(next.index);
            // entered at its end a chain is walked backwards, which only an outline that crosses itself needs
            joined.push(...(next.start ? chains[next.index] : [...chains[next.index]].reverse()));
            next = partnerOf(next.index, !next.start);
        }
        result.push(joined);
    });
    return result;

};

/**
 * the rings of the area inside of a ring, in -180..180, closed and counterclockwise, one per turn it reaches into
 */
const toFlatRings = (ring: Position[]): Position[][] => {
    const { ring: unwrapped } = GeoJsonLayerGeometryUtil.toRing(ring);
    let west = Infinity;
    let east = -Infinity;
    unwrapped.forEach(([lon]) => {
        west = Math.min(west, lon);
        east = Math.max(east, lon);
    });
    const result: Position[][] = [];
    for (let turn = Math.floor((west + 180) / 360); turn <= Math.floor((east + 180) / 360); turn++) {
        const shift = turn * 360;
        cutAt(unwrapped, shift - 180, 'east').flatMap(part => cutAt(part, shift + 180, 'west')).forEach(part => {
            const closed = toRounded([...part, part[0]].map(([lon, lat]) => [lon - shift, lat]));
            if (isUsable(closed)) {
                result.push(toArea(closed) > 0 ? closed : closed.reverse());
            }
        });
    }
    return result;
};

/**
 * the area of rings that lie apart or one inside of the other, as the outlines of a buffer do: the outermost are filled, the next ones are holes, and so on
 */
const toNestedParts = (rings: Position[][]): TParts => {
    const items = rings.map(ring => ({ ring, size: Math.abs(toArea(ring)), at: ring.find(([lon]) => Math.abs(lon) < 180) ?? ring[0] }));
    const containers = items.map(item => items.filter(other => other.size > item.size && isInRing(other.ring, item.at)));
    const parts = new Map(items.filter((_item, i) => containers[i].length % 2 === 0).map(item => [item, [item.ring]]));
    items.forEach((item, i) => {
        if (containers[i].length % 2 === 1) {
            const outer = containers[i].reduce((a, b) => b.size < a.size ? b : a);
            parts.get(outer)?.push([...item.ring].reverse());
        }
    });
    return Array.from(parts.values());
};

const run = (tool: TPolygonTool, a: TParts, b: TParts): TParts => {
    if (a.length === 0 || b.length === 0) {
        return tool === 'intersect' ? [] : tool === 'difference' ? a : [...a, ...b];
    }
    const both = featureCollection([multiPolygon(a), multiPolygon(b)]);
    const geometry = (tool === 'intersect' ? intersect(both) : tool === 'union' ? union(both) : difference(both))?.geometry;
    return !geometry ? [] : geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
};

/**
 * the long edges along a pole in steps
 */
const toShortEdges = (ring: Position[]): Position[] => ring.flatMap((position, i) => {
    if (i === 0) {
        return [position];
    }
    const [lonA, latA] = ring[i - 1];
    const steps = Math.ceil(Math.abs(position[0] - lonA) / MAX_EDGE_LON);
    return Array.from({ length: Math.max(1, steps) }, (_v, s) => s + 1 >= steps ? position : [lonA + (position[0] - lonA) * (s + 1) / steps, latA + (position[1] - latA) * (s + 1) / steps]);
});

/**
 * combining two polygons, i.e. cutting a buffer with a country, by turf, which clips in plain lon/lat: edges are straight there, as they are drawn
 * what reaches across the antimeridian or around a pole is cut and closed along them before, as geodata has it, and stays so in the result
 *
 * @author deprojected
 * @since 29.12.2026
 */
export class PolygonToolUtil {

    static readonly TOOLS: TPolygonTool[] = ['intersect', 'union', 'difference'];

    /**
     * the parts of a polygon as the layers have it, none for a point or a line
     */
    static toParts(geometry: TGeoJsonLayerGeometry): TParts {
        const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.type === 'MultiPolygon' ? geometry.coordinates : [];
        return polygons.flatMap(([outer, ...holes]): TParts => {
            const outerRings = toFlatRings(outer);
            const holeRings = holes.flatMap(toFlatRings);
            if (outerRings.length === 1) {
                return [[outerRings[0], ...holeRings.map(ring => [...ring].reverse())]];
            }
            // a hole may be cut too, it is open to the antimeridian then
            return holeRings.reduce<TParts>((parts, hole) => run('difference', parts, [[hole]]), outerRings.map(ring => [ring]));
        });
    }

    /**
     * everything within the radius of a buffer, for a negative one everything at least that far inside of the border
     */
    static toBufferParts(source: TGeoJsonLayerGeometry, radiusKm: number): TParts {
        const parts = toNestedParts(BufferUtil.toOutline(source, radiusKm).flatMap(toFlatRings));
        // a ring has two sides on a globe, and one around a pole is closed along that pole: the feature itself tells which side is meant
        const positions = (value: any): Position => typeof value[0] === 'number' ? value : positions(value[0]);
        const at = positions(source.coordinates);
        const isFilled = parts.some(([outer, ...holes]) => isInRing(outer, at) && !holes.some(hole => isInRing(hole, at)));
        return isFilled === radiusKm > 0 ? parts : run('difference', WORLD, parts);
    }

    /**
     * what both have in common, both together, or the first without the second; no parts if nothing is left
     */
    static combine(tool: TPolygonTool, a: TParts, b: TParts): TParts {
        return run(tool, a, b)
            .map(rings => rings.map(toRounded))
            .filter(([outer]) => isUsable(outer))
            .map(rings => rings.filter(isUsable).map(toShortEdges));
    }

    /**
     * the parts of several polygons that may overlap, i.e. the triangles of a strip
     */
    static toUnion(polygons: TParts[]): TParts {
        return polygons.reduce<TParts>((all, parts) => all.length === 0 ? parts : run('union', all, parts), []);
    }

    /**
     * the outlines without the edges along the antimeridian and a pole, where they are only cut
     */
    static toOutlines(parts: TParts): Position[][] {
        return parts.flat().flatMap(ring => {
            const runs: Position[][] = [[ring[0]]];
            for (let i = 1; i < ring.length; i++) {
                if (GeoJsonLayerGeometryUtil.isCutEdge(ring[i - 1] as [number, number], ring[i] as [number, number])) {
                    runs.push([]);
                }
                runs[runs.length - 1].push(ring[i]);
            }
            return runs.filter(r => r.length > 1);
        });
    }

    static toGeometry(parts: TParts): TGeoJsonLayerGeometry {
        return parts.length === 1 ? { type: 'Polygon', coordinates: parts[0] } : { type: 'MultiPolygon', coordinates: parts };
    }

}

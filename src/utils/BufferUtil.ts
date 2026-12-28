import { Position } from "geojson";
import { DataUtils, Vector3 } from "three";
import { IBuffer } from "../components/types/IBuffer";
import { IGeoJsonLayerFeature, TGeoJsonLayerGeometry } from "../components/types/IGeoJsonLayer";
import { GeoJsonLayerGeometryUtil } from "./GeoJsonLayerGeometryUtil";
import { GeoUtil } from "./GeoUtil";
import { GreatCircleUtil, TLonLat } from "./GreatCircleUtil";
import { ObjectUtil } from "./ObjectUtil";
import { TerrainUtil } from "./TerrainUtil";

const STORAGE_KEY = 'globe.buffers.v1';

type TVector = [number, number, number];

/**
 * a piece of the source between two places, as unit vectors, both the same for a point
 */
interface ISegment {
    a: TVector;
    b: TVector;
    /**
     * the unit normal of the plane of its great circle, undefined where the ends are the same
     */
    normal?: TVector;
}

/**
 * neighbouring segments and a circle around them, so most segments are ruled out without measuring them
 */
interface IChunk {
    center: TVector;
    radius: number;
    segments: ISegment[];
}

/**
 * the lon and lat of both ends
 */
type TEdge = [number, number, number, number];

/**
 * a geometry prepared for measuring distances to it, all lengths as angles in radians
 */
interface ISource {
    chunks: IChunk[];
    /**
     * without the edges where a dataset cut a polygon (see GeoJsonLayerGeometryUtil.isCutEdge), which are no border: what the distances inside of a polygon are measured to
     */
    borders: IChunk[];
    /**
     * the edges of each polygon's rings in unwrapped lon/lat (see GeoJsonLayerGeometryUtil.toRing), by the bands of latitude they pass through, a place inside of a polygon has no distance to it
     */
    polygons: TEdge[][][];
}

/**
 * edges are straight in lon/lat, as they are drawn, not along great circles: they are split into steps of this length (degrees), so the distance is that to the border as it shows (i.e. along the 49th parallel)
 */
const EDGE_STEP_DEG = 0.5;
const CHUNK_SEGMENTS = 16;

/**
 * the grid the rings are searched on: cells of this size (degrees), halved where a ring may pass through them
 */
const ROOT_DEG = 22.5;
const MAX_LEVEL = 12;
const MAX_STEP_DEG = 0.36;
/**
 * the smallest cells as a share of the radius, so the round corners of a ring turn in small steps
 */
const STEP_SHARE = 0.1;
/**
 * the most cells along the source, for a long source and a small radius
 */
const MAX_CELLS_ALONG = 8000;

/**
 * a ring's positions are this close to the radius (radians, below a meter on the ground)
 */
const TOLERANCE = 1e-7;
const MAX_ITERATIONS = 40;

/**
 * height of the bands of latitude polygon edges are looked up in, in degrees
 */
const BAND_DEG = 0.5;
const toBand = (lat: number): number => Math.max(0, Math.floor((lat + 90) / BAND_DEG));

/**
 * a ring is refined where the middle between two of its places is off the radius by more than this (radians, about 200 m), i.e. at the corners where two arcs meet
 */
const REFINE_TOLERANCE = 3e-5;
const REFINE_DEPTH = 6;
const REFINE_STEPS = 8;

/**
 * how far from the ring a fill map holds distances, in pixels, beyond it only which side a place is on
 */
const FILL_BAND_PX = 2;

/**
 * the distances to a ring around its feature as an image, for the shader that fills it (see BufferFillUtil)
 * in the azimuthal equidistant projection: the middle of the image is the center, the way from it to a pixel the distance and direction of its place, so it has no seam and no poles
 */
export interface IBufferFillMap {
    /**
     * unit vector of the place in the middle, and the direction to the right there
     */
    center: [number, number, number];
    east: [number, number, number];
    /**
     * from the middle to the edges, radians, everything beyond is outside
     */
    extent: number;
    /**
     * the distance the value 1 stands for, radians
     */
    band: number;
    size: number;
    /**
     * row by row, -1 within the radius to 1 outside, 0 on the ring, as half floats
     */
    data: Uint16Array;
}

/**
 * see BufferUtil.toOutline
 */
const OUTLINES_KEPT = 32;
const outlines = new WeakMap<TGeoJsonLayerGeometry, Map<number, TLonLat[][]>>();

const sources = new WeakMap<TGeoJsonLayerGeometry, ISource>();

const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

const dot = (a: TVector, b: TVector): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

const toAngle = (a: TVector, b: TVector): number => {
    // by the chord, precise for places close to each other too
    // a plain root, not Math.hypot: most of the time of a fill map went there
    const x = a[0] - b[0];
    const y = a[1] - b[1];
    const z = a[2] - b[2];
    const chord = Math.sqrt(x * x + y * y + z * z);
    return 2 * Math.asin(Math.min(1, chord / 2));
};

const toUnit = (lon: number, lat: number): TVector => {
    const { x, y, z } = GeoUtil.toUnitVector(lon, lat);
    return [x, y, z];
};

const toSegment = (a: TVector, b: TVector): ISegment => {
    const normal: TVector = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const length = Math.hypot(...normal);
    return length > 1e-12 ? { a, b, normal: [normal[0] / length, normal[1] / length, normal[2] / length] } : { a, b };
};

const toSegmentAngle = (p: TVector, { a, b, normal }: ISegment): number => {
    if (normal) {
        const ab = dot(a, b);
        const pa = dot(p, a);
        const pb = dot(p, b);
        // the closest place lies between the ends
        if (pa - ab * pb > 0 && pb - ab * pa > 0) {
            return Math.asin(Math.min(1, Math.abs(dot(p, normal))));
        }
        return toAngle(p, pa > pb ? a : b);
    }
    return Math.min(toAngle(p, a), toAngle(p, b));
};

/**
 * the segments along a line in unwrapped lon/lat
 */
const toSegments = (line: TLonLat[]): ISegment[] => {
    const units: TVector[] = line.length > 0 ? [toUnit(...line[0])] : [];
    for (let i = 1; i < line.length; i++) {
        const [lonA, latA] = line[i - 1];
        const [lonB, latB] = line[i];
        const steps = Math.max(1, Math.ceil(Math.max(Math.abs(lonB - lonA), Math.abs(latB - latA)) / EDGE_STEP_DEG));
        for (let s = 1; s <= steps; s++) {
            units.push(toUnit(lonA + (lonB - lonA) * s / steps, latA + (latB - latA) * s / steps));
        }
    }
    return units.length === 1 ? [toSegment(units[0], units[0])] : units.slice(1).map((unit, i) => toSegment(units[i], unit));
};

const toChunks = (segments: ISegment[]): IChunk[] => {
    const chunks: IChunk[] = [];
    for (let i = 0; i < segments.length; i += CHUNK_SEGMENTS) {
        const part = segments.slice(i, i + CHUNK_SEGMENTS);
        const units = [part[0].a, ...part.map(({ b }) => b)];
        const sum = [0, 1, 2].map(axis => units.reduce((total, unit) => total + unit[axis], 0));
        const length = Math.hypot(...sum);
        const center: TVector = length > 1e-9 ? [sum[0] / length, sum[1] / length, sum[2] / length] : units[0];
        chunks.push({ center, radius: Math.max(...units.map(unit => toAngle(center, unit))), segments: part });
    }
    return chunks;
};

const toEdgeBands = (rings: TLonLat[][]): TEdge[][] => {
    const bands: TEdge[][] = Array.from({ length: toBand(90) + 1 }, () => []);
    rings.forEach(ring => ring.forEach(([lonA, latA], i) => {
        const [lonB, latB] = ring[(i + 1) % ring.length];
        for (let band = toBand(Math.min(latA, latB)); band <= toBand(Math.max(latA, latB)); band++) {
            bands[band].push([lonA, latA, lonB, latB]);
        }
    }));
    return bands;
};

/**
 * the real borders of a polygon in unwrapped lon/lat, split where a dataset cut it
 */
const toBorderPaths = (rings: Position[][]): TLonLat[][] => rings.map(ring => GeoJsonLayerGeometryUtil.toRing(ring)).filter(({ ring }) => ring.length >= 3).flatMap(({ ring, poleClosed }) => {
    const closed = poleClosed ? ring.slice(0, -2) : [...ring, ring[0]];
    const paths: TLonLat[][] = [[closed[0]]];
    for (let i = 1; i < closed.length; i++) {
        if (GeoJsonLayerGeometryUtil.isCutEdge(closed[i - 1], closed[i])) {
            paths.push([]);
        }
        paths[paths.length - 1].push(closed[i]);
    }
    return paths.filter(({ length }) => length >= 2);
});

const isArea = ({ type }: TGeoJsonLayerGeometry): boolean => type === 'Polygon' || type === 'MultiPolygon';

/**
 * what the distance of a ring is measured to, inside of a polygon for a radius of 0 or less
 */
const toMeasured = (source: ISource, radius: number): IChunk[] => radius > 0 ? source.chunks : source.borders;

const toSource = (geometry: TGeoJsonLayerGeometry): ISource => {
    let source = sources.get(geometry);
    if (!source) {
        const points = geometry.type === 'Point' ? [geometry.coordinates] : geometry.type === 'MultiPoint' ? geometry.coordinates : [];
        const lines = geometry.type === 'LineString' ? [geometry.coordinates] : geometry.type === 'MultiLineString' ? geometry.coordinates : [];
        const areas = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.type === 'MultiPolygon' ? geometry.coordinates : [];
        const polygons = areas.map(rings => rings.map(ring => GeoJsonLayerGeometryUtil.toRing(ring).ring).filter(ring => ring.length >= 3));
        const paths: TLonLat[][] = [
            ...points.map(([lon, lat]): TLonLat[] => [[lon, lat]]),
            ...lines.map(line => TerrainUtil.unwrapLons(line)),
            ...polygons.flatMap(rings => rings.map(ring => [...ring, ring[0]])),
        ];
        const chunks = paths.flatMap(path => toChunks(toSegments(path)));
        const borders = areas.flatMap(toBorderPaths).flatMap(path => toChunks(toSegments(path)));
        source = { chunks, borders: borders.length > 0 ? borders : chunks, polygons: polygons.map(toEdgeBands) };
        sources.set(geometry, source);
    }
    return source;
};

/**
 * the angle to the nearest border, line or point, also for a place inside of a polygon
 * @param bounds filled with the least each chunk can be away
 */
const toBorderAngle = (p: TVector, chunks: IChunk[], bounds: number[] = []): number => {
    let best = Infinity;
    let first: IChunk | undefined;
    let firstBound = Infinity;
    chunks.forEach((chunk, i) => {
        const bound = toAngle(p, chunk.center) - chunk.radius;
        if (bound < firstBound) {
            firstBound = bound;
            first = chunk;
        }
        bounds[i] = bound;
    });
    const measure = ({ segments }: IChunk) => {
        for (const segment of segments) {
            best = Math.min(best, toSegmentAngle(p, segment));
        }
    };
    // the most likely one first, it rules out most of the others
    if (first) {
        measure(first);
    }
    chunks.forEach((chunk, i) => {
        if (chunk !== first && bounds[i] < best) {
            measure(chunk);
        }
    });
    return best;
};

/**
 * even-odd per polygon, tried a full turn either way as well, as the rings are unwrapped
 */
const isInside = ({ polygons }: ISource, lon: number, lat: number): boolean => polygons.some(bands => {
    const edges = bands[toBand(lat)];
    return [-360, 0, 360].some(shift => {
        let inside = false;
        for (const [lonA, latA, lonB, latB] of edges) {
            if ((latA > lat) !== (latB > lat) && lon + shift < (lonB - lonA) * (lat - latA) / (latB - latA) + lonA) {
                inside = !inside;
            }
        }
        return inside;
    });
});

const normalizeLon = (lon: number): number => ((lon + 180) % 360 + 360) % 360 - 180;

/**
 * how much farther out than the radius a place is, negative within
 * with a radius of 0 or less the distances inside of a polygon count as negative: 0 is its border, below are the rings inside of it
 */
const toExcess = (source: ISource, unit: TVector, radius: number, angle = toBorderAngle(unit, toMeasured(source, radius)), lonLat = GeoUtil.toLonLat(new Vector3(...unit))): number => {
    if (radius <= 0) {
        return (isInside(source, ...lonLat) ? -angle : angle) - radius;
    }
    return angle >= radius && isInside(source, ...lonLat) ? -Math.max(radius, angle) : angle - radius;
};

/**
 * whether a place is beyond the radius, by its distance to the source
 */
const isBeyond = (source: ISource, radius: number, angle: number, lon: number, lat: number): boolean => {
    return radius > 0 ? angle >= radius && !isInside(source, lon, lat) : angle < -radius || !isInside(source, lon, lat);
};

const normalize = ([x, y, z]: TVector): TVector => {
    const length = Math.hypot(x, y, z);
    return [x / length, y / length, z / length];
};

/**
 * places added to a ring where a straight line between two of them leaves the radius: the middle is moved sideways onto it, then the same for both halves
 */
const refineRing = (source: ISource, ring: TLonLat[], radius: number): TLonLat[] => {
    const refined: TLonLat[] = ring.slice(0, 1);
    const refine = (a: TVector, b: TVector, depth: number) => {
        const middle = normalize([a[0] + b[0], a[1] + b[1], a[2] + b[2]]);
        const excess = toExcess(source, middle, radius);
        const { normal } = toSegment(a, b);
        if (depth === 0 || !normal || Math.abs(excess) <= REFINE_TOLERANCE) {
            return;
        }
        const at = (way: number) => normalize([middle[0] + normal[0] * way, middle[1] + normal[1] * way, middle[2] + normal[2] * way]);
        // no place at the radius is closer than what the middle is off
        const right = toExcess(source, at(Math.abs(excess)), radius);
        const left = toExcess(source, at(-Math.abs(excess)), radius);
        const side = Math.abs(right) < Math.abs(left) ? 1 : -1;
        let [way0, excess0, way, value] = [0, excess, side * Math.abs(excess), side > 0 ? right : left];
        const maxWay = toAngle(a, b);
        for (let i = 0; i < REFINE_STEPS && Math.abs(value) > TOLERANCE; i++) {
            const next = way - value * (way - way0) / (value - excess0);
            if (!Number.isFinite(next) || Math.abs(next) > maxWay) {
                return;
            }
            [way0, excess0, way] = [way, value, next];
            value = toExcess(source, at(way), radius);
        }
        if (Math.abs(value) > 1e-6) {
            return;
        }
        const place = at(way);
        refine(a, place, depth - 1);
        refined.push(GeoUtil.toLonLat(new Vector3(...place)));
        refine(place, b, depth - 1);
    };
    for (let i = 1; i < ring.length; i++) {
        refine(toUnit(...ring[i - 1]), toUnit(...ring[i]), REFINE_DEPTH);
        refined.push(ring[i]);
    }
    return refined;
};

/**
 * the ring around a single point: a small circle
 */
const toCircle = (lon: number, lat: number, radius: number): TLonLat[] => {
    const center = GeoUtil.toUnitVector(lon, lat);
    const rad = Math.PI / 180;
    const east = GeoUtil.toUnitVector(lon + 90, 0);
    const north = center.clone().cross(east);
    const circle = Array.from({ length: 360 }, (_, bearing): TLonLat => {
        const side = east.clone().multiplyScalar(Math.sin(bearing * rad)).addScaledVector(north, Math.cos(bearing * rad));
        return GeoUtil.toLonLat(center.clone().multiplyScalar(Math.cos(radius)).addScaledVector(side, Math.sin(radius)));
    });
    return [...circle, circle[0]];
};

/**
 * how often the cells are halved for a radius, by the length of the source
 */
const toLevel = (chunks: IChunk[], radius: number, coarse: boolean): number => {
    const lengthDeg = chunks.reduce((sum, { segments }) => sum + segments.reduce((s, { a, b }) => s + toAngle(a, b), 0), 0) * 180 / Math.PI;
    const step = Math.max(Math.min(MAX_STEP_DEG, Math.abs(radius) * 180 / Math.PI * STEP_SHARE), lengthDeg / MAX_CELLS_ALONG) * (coarse ? 4 : 1);
    return Math.max(0, Math.min(MAX_LEVEL, Math.ceil(Math.log2(ROOT_DEG / step))));
};

/**
 * the lines at a distance from the source, closed
 * the distance changes by no more than the way walked, so a cell whose middle is much closer or farther than the radius has no line in it, only the others are divided
 * in the smallest cells the line runs from edge to edge (marching squares), its places on the edges are then moved to the exact distance
 */
const traceRings = (source: ISource, radius: number, level: number): TLonLat[][] => {

    const cols = 360 / ROOT_DEG * 2 ** level;
    const rows = 180 / ROOT_DEG * 2 ** level;
    const step = ROOT_DEG / 2 ** level;
    const toLon = (col: number) => col * step - 180;
    const toLat = (row: number) => row * step - 90;

    // the corners of the cells, outside where farther than the radius, a pole is one place whatever its longitude
    const corners = new Map<number, boolean>();
    const isOutside = (col: number, row: number, chunks: IChunk[]): boolean => {
        const c = row === 0 || row === rows ? 0 : col % cols;
        const key = row * cols + c;
        let outside = corners.get(key);
        if (outside === undefined) {
            outside = isBeyond(source, radius, toBorderAngle(toUnit(toLon(c), toLat(row)), chunks), toLon(c), toLat(row));
            corners.set(key, outside);
        }
        return outside;
    };

    // where the lines cross the edges of the cells, an edge is shared by two cells
    const places = new Map<number, TLonLat>();
    const links = new Map<number, number[]>();
    const toCrossing = (colA: number, rowA: number, colB: number, rowB: number, outsideA: boolean, chunks: IChunk[]): number => {
        const vertical = colA === colB;
        const key = (rowA * cols + colA % cols) * 2 + (vertical ? 1 : 0);
        if (!places.has(key)) {
            const at = (t: number): TLonLat => [toLon(colA + (colB - colA) * t), toLat(rowA + (rowB - rowA) * t)];
            const excessAt = (t: number): number => {
                const [lon, lat] = at(t);
                const unit = toUnit(lon, lat);
                return toExcess(source, unit, radius, toBorderAngle(unit, chunks), [lon, lat]);
            };
            // regula falsi between the end within and the end outside, halved now and then so it always closes in
            let within = outsideA ? 1 : 0;
            let outside = outsideA ? 0 : 1;
            let excessWithin = excessAt(within);
            let excessOutside = excessAt(outside);
            let t = outside;
            for (let i = 0; i < MAX_ITERATIONS && excessOutside > TOLERANCE; i++) {
                t = i % 3 === 2 || excessOutside === excessWithin ? (within + outside) / 2 : within + (outside - within) * -excessWithin / (excessOutside - excessWithin);
                const excess = excessAt(t);
                if (Math.abs(excess) <= TOLERANCE) {
                    break;
                }
                if (excess < 0) {
                    within = t;
                    excessWithin = excess;
                } else {
                    outside = t;
                    excessOutside = excess;
                }
            }
            const [lon, lat] = at(t);
            places.set(key, [normalizeLon(lon), lat]);
        }
        return key;
    };
    const link = (a: number, b: number) => {
        links.set(a, [...(links.get(a) ?? []), b]);
        links.set(b, [...(links.get(b) ?? []), a]);
    };

    const traceCell = (col: number, row: number, chunks: IChunk[], middleOutside: () => boolean) => {
        const sw = isOutside(col, row, chunks);
        const se = isOutside(col + 1, row, chunks);
        const ne = isOutside(col + 1, row + 1, chunks);
        const nw = isOutside(col, row + 1, chunks);
        const south = () => toCrossing(col, row, col + 1, row, sw, chunks);
        const east = () => toCrossing(col + 1, row, col + 1, row + 1, se, chunks);
        const north = () => toCrossing(col, row + 1, col + 1, row + 1, nw, chunks);
        const west = () => toCrossing(col, row, col, row + 1, sw, chunks);
        const crossed = [sw !== se ? south : undefined, se !== ne ? east : undefined, ne !== nw ? north : undefined, nw !== sw ? west : undefined].filter(edge => edge !== undefined);
        if (crossed.length === 2) {
            link(crossed[0](), crossed[1]());
        } else if (crossed.length === 4) {
            // two lines, the middle tells which corners belong together
            if (middleOutside() === sw) {
                link(south(), east());
                link(north(), west());
            } else {
                link(south(), west());
                link(north(), east());
            }
        }
    };

    const visit = (col: number, row: number, size: number, chunks: IChunk[]) => {
        const lon = toLon(col + size / 2);
        const lat = toLat(row + size / 2);
        const middle = toUnit(lon, lat);
        // from the middle to a corner, no way on the ground is longer than in lon/lat
        const reach = size * step * Math.SQRT1_2 * Math.PI / 180 * 1.001 + TOLERANCE;
        const border = toBorderAngle(middle, chunks);
        if (Math.abs(border - Math.abs(radius)) > reach) {
            return;
        }
        // what may be the nearest for any place in the cell
        const near = chunks.filter(chunk => toAngle(middle, chunk.center) - chunk.radius <= border + 2 * reach);
        if (size === 1) {
            traceCell(col, row, near, () => isBeyond(source, radius, border, lon, lat));
            return;
        }
        const half = size / 2;
        visit(col, row, half, near);
        visit(col + half, row, half, near);
        visit(col, row + half, half, near);
        visit(col + half, row + half, half, near);
    };
    const root = 2 ** level;
    for (let row = 0; row < rows; row += root) {
        for (let col = 0; col < cols; col += root) {
            visit(col, row, root, toMeasured(source, radius));
        }
    }

    // every place on an edge has a neighbour in the cells on both sides of it, so the lines close
    const rings: TLonLat[][] = [];
    const taken = new Set<number>();
    for (const start of links.keys()) {
        if (taken.has(start)) {
            continue;
        }
        const ring: TLonLat[] = [];
        let next: number | undefined = start;
        while (next !== undefined) {
            taken.add(next);
            ring.push(places.get(next)!);
            next = links.get(next)!.find(key => !taken.has(key));
        }
        if (ring.length >= 3) {
            rings.push([...ring, ring[0]]);
        }
    }
    return rings;

};

/**
 * with a real minus sign
 */
const formatNumber = (value: number): string => value.toLocaleString('en-US').replace('-', '−');

const isPosition = (value: unknown): value is Position => Array.isArray(value) && isFiniteNumber(value[0]) && isFiniteNumber(value[1]) && Math.abs(value[1]) <= 90;
const isListOf = (isItem: (value: unknown) => boolean, min = 1) => (value: unknown): boolean => Array.isArray(value) && value.length >= min && value.every(isItem);
const isLine = isListOf(isPosition, 2);
const isPolygon = isListOf(isListOf(isPosition, 4));

const COORDINATE_CHECKS: Record<TGeoJsonLayerGeometry['type'], (value: unknown) => boolean> = {
    Point: isPosition,
    MultiPoint: isListOf(isPosition),
    LineString: isLine,
    MultiLineString: isListOf(isLine),
    Polygon: isPolygon,
    MultiPolygon: isListOf(isPolygon),
};

const isGeometry = (value: any): value is TGeoJsonLayerGeometry => !!value && Object.hasOwn(COORDINATE_CHECKS, value.type) && COORDINATE_CHECKS[value.type as TGeoJsonLayerGeometry['type']](value.coordinates);

/**
 * validate a stored buffer, undefined if it is not usable
 */
const isPlace = (value: any): value is Position => Array.isArray(value) && value.length >= 2 && isFiniteNumber(value[0]) && isFiniteNumber(value[1]) && Math.abs(value[0]) <= 180 && Math.abs(value[1]) <= 90;

const sanitizeBuffer = (value: any): IBuffer | undefined => {
    if (!isGeometry(value?.source) || !Array.isArray(value.radiiKm)) {
        return undefined;
    }
    const radiiKm = BufferUtil.toRadii(value.radiiKm, value.source);
    if (radiiKm.length === 0) {
        return undefined;
    }
    return {
        id: typeof value.id === 'string' ? value.id : ObjectUtil.createId(),
        name: typeof value.name === 'string' ? value.name : '',
        source: value.source,
        radiiKm,
        ...(isPlace(value.labelAt) ? { labelAt: value.labelAt } : {}),
        visible: typeof value.visible === 'boolean' ? value.visible : true,
    };
};

/**
 * creation, geometry and persistence of geodetic buffers
 * distances are those on a sphere, as for great circles and triangles
 *
 * @author deprojected
 * @since 27.12.2026
 */
export class BufferUtil {

    static readonly MIN_RADIUS_KM = 1;
    /**
     * half way around the earth, there is no place farther away
     */
    static readonly MAX_RADIUS_KM = Math.floor(Math.PI * GreatCircleUtil.EARTH_RADIUS_KM);
    /**
     * lines of one name are joined where their ends are this close: the parts of a river meet within a few hundred meters, rivers that share a name are far apart
     */
    static readonly JOIN_KM = 1;

    /**
     * the distance on the ground from a place to a feature, 0 inside of a polygon
     */
    static toDistanceKm(geometry: TGeoJsonLayerGeometry, lon: number, lat: number): number {
        const source = toSource(geometry);
        return isInside(source, lon, lat) ? 0 : toBorderAngle(toUnit(lon, lat), source.chunks) * GreatCircleUtil.EARTH_RADIUS_KM;
    }

    /**
     * the radius of the ring through a place, not rounded: its distance, negative inside of a polygon, where it is that to the border
     */
    static toRadiusKm(geometry: TGeoJsonLayerGeometry, lon: number, lat: number): number {
        const source = toSource(geometry);
        return isInside(source, lon, lat) ? -toBorderAngle(toUnit(lon, lat), source.borders) * GreatCircleUtil.EARTH_RADIUS_KM : BufferUtil.toDistanceKm(geometry, lon, lat);
    }

    /**
     * true for a feature that can have rings inside of it
     */
    static readonly isArea = isArea;

    /**
     * the outline of everything within a distance of a feature: closed lines (the last position is the first), lon in -180..180, they step from one side to the other where they cross the antimeridian
     * several where the buffer has holes or parts, none where it covers the whole earth
     * @param radiusKm negative for the ring inside of a polygon, around everything at least this far from its border, none where no place is
     * @param coarse with fewer positions, for a preview that follows the mouse (each still at the exact distance)
     */
    static toRing(geometry: TGeoJsonLayerGeometry, radiusKm: number, coarse = false): TLonLat[][] {
        const radius = radiusKm / GreatCircleUtil.EARTH_RADIUS_KM;
        if (geometry.type === 'Point') {
            return [toCircle(geometry.coordinates[0], geometry.coordinates[1], radius)];
        }
        if (radiusKm < 0 && !isArea(geometry)) {
            return [];
        }
        const source = toSource(geometry);
        const rings = traceRings(source, radius, toLevel(source.chunks, radius, coarse));
        return coarse ? rings : rings.map(ring => refineRing(source, ring, radius));
    }

    /**
     * the image of the distances to a ring (see IBufferFillMap), only worked out along the ring
     * @param radiusKm 0 for a polygon itself, negative for a ring inside of it
     * @param size a power of two
     */
    static toFillMap(geometry: TGeoJsonLayerGeometry, radiusKm: number, size: number): IBufferFillMap {
        const source = toSource(geometry);
        const radius = radiusKm / GreatCircleUtil.EARTH_RADIUS_KM;
        const sum = source.chunks.reduce<TVector>(([x, y, z], { center }) => [x + center[0], y + center[1], z + center[2]], [0, 0, 0]);
        const center: TVector = Math.hypot(...sum) > 1e-6 ? normalize(sum) : source.chunks[0].center;
        const east: TVector = Math.hypot(center[0], center[1]) > 1e-6 ? normalize([-center[1], center[0], 0]) : [1, 0, 0];
        const north: TVector = [center[1] * east[2] - center[2] * east[1], center[2] * east[0] - center[0] * east[2], center[0] * east[1] - center[1] * east[0]];
        const reachMax = Math.max(...source.chunks.map(chunk => toAngle(center, chunk.center) + chunk.radius)) + Math.max(0, radius);
        // a few pixels around the ring, so its band is not cut
        const extent = Math.min(Math.PI, reachMax * (1 + 4 * FILL_BAND_PX / size));
        const pixel = 2 * extent / size;
        const band = FILL_BAND_PX * pixel;
        const data = new Uint16Array(size * size);
        const within = DataUtils.toHalfFloat(-1);
        const outside = DataUtils.toHalfFloat(1);
        const visit = (col: number, row: number, cells: number, chunks: IChunk[]) => {
            const x = (col + cells / 2) * pixel - extent;
            const y = (row + cells / 2) * pixel - extent;
            const way = Math.hypot(x, y);
            // beyond the opposite side of the earth there is nothing, the pixels in the corners take that place
            const angle = Math.min(Math.PI, way);
            const [cos, right, up] = [Math.cos(angle), way > 0 ? Math.sin(angle) * x / way : 0, way > 0 ? Math.sin(angle) * y / way : 0];
            const unit: TVector = [
                center[0] * cos + east[0] * right + north[0] * up,
                center[1] * cos + east[1] * right + north[1] * up,
                center[2] * cos + east[2] * right + north[2] * up,
            ];
            const bounds: number[] = [];
            const border = toBorderAngle(unit, chunks, bounds);
            // no way on the ground is longer than in the image
            const reach = cells === 1 ? 0 : cells * pixel * Math.SQRT1_2 * 1.001;
            if (Math.abs(border - Math.abs(radius)) >= reach + band) {
                const value = isBeyond(source, radius, border, ...GeoUtil.toLonLat(new Vector3(...unit))) ? outside : within;
                for (let r = row; r < row + cells; r++) {
                    data.fill(value, r * size + col, r * size + col + cells);
                }
                return;
            }
            if (cells === 1) {
                data[row * size + col] = DataUtils.toHalfFloat(Math.max(-1, Math.min(1, toExcess(source, unit, radius, border) / band)));
                return;
            }
            const near = chunks.filter((_chunk, i) => bounds[i] <= border + 2 * reach);
            const half = cells / 2;
            visit(col, row, half, near);
            visit(col + half, row, half, near);
            visit(col, row + half, half, near);
            visit(col + half, row + half, half, near);
        };
        visit(0, 0, size, toMeasured(source, radius));
        return { center, east, extent, band, size, data };
    }

    /**
     * a ring with places in between, close enough to follow the terrain (as great circles do)
     */
    static toDense(ring: TLonLat[]): TLonLat[] {
        const dense: TLonLat[] = ring.slice(0, 1);
        for (let i = 1; i < ring.length; i++) {
            const [lonA, latA] = ring[i - 1];
            const [lonB, latB] = ring[i];
            // the short way across the antimeridian
            const lonStep = ((lonB - lonA) % 360 + 540) % 360 - 180;
            const cos = Math.cos((latA + latB) / 2 * Math.PI / 180);
            // near a pole many degrees of longitude are a short way, but on the flat disc they still run along its rim
            const steps = Math.max(1, Math.ceil(Math.max(Math.abs(latB - latA), Math.abs(lonStep) * Math.max(cos, 0.1)) / GreatCircleUtil.STEP_DEG));
            for (let s = 1; s < steps; s++) {
                dense.push([normalizeLon(lonA + lonStep * s / steps), latA + (latB - latA) * s / steps]);
            }
            dense.push(ring[i]);
        }
        return dense;
    }

    /**
     * the feature a buffer was made from as it is drawn: its points, and its lines or the outlines of its polygons as pairs of places, one per segment, close enough to follow the terrain
     * edges are straight in lon/lat, as the distances are measured; those where a dataset cut a polygon are left out, as in the layers
     */
    static toFeature(source: TGeoJsonLayerGeometry): { points: TLonLat[], segments: TLonLat[] } {
        const segments: TLonLat[] = [];
        const addPath = (path: TLonLat[]) => {
            for (let i = 1; i < path.length; i++) {
                const [a, b] = [path[i - 1], path[i]];
                const steps = Math.max(1, Math.ceil(Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])) / GreatCircleUtil.STEP_DEG));
                const at = (s: number): TLonLat => [normalizeLon(a[0] + (b[0] - a[0]) * s / steps), a[1] + (b[1] - a[1]) * s / steps];
                for (let s = 0; s < steps; s++) {
                    segments.push(at(s), at(s + 1));
                }
            }
        };
        const addPolygon = (rings: Position[][]) => toBorderPaths(rings).forEach(addPath);
        switch (source.type) {
            case 'Point':
                return { points: [[source.coordinates[0], source.coordinates[1]]], segments };
            case 'MultiPoint':
                return { points: source.coordinates.map(([lon, lat]) => [lon, lat]), segments };
            case 'LineString':
                addPath(TerrainUtil.unwrapLons(source.coordinates));
                break;
            case 'MultiLineString':
                source.coordinates.forEach(line => addPath(TerrainUtil.unwrapLons(line)));
                break;
            case 'Polygon':
                addPolygon(source.coordinates);
                break;
            case 'MultiPolygon':
                source.coordinates.forEach(addPolygon);
                break;
        }
        return { points: [], segments };
    }

    /**
     * the ring as it is drawn, dense, kept for the few radii asked for last: the line and its label both need it, and it can take a second around a large country
     */
    static toOutline(source: TGeoJsonLayerGeometry, radiusKm: number): TLonLat[][] {
        const kept = outlines.get(source) ?? new Map<number, TLonLat[][]>();
        outlines.set(source, kept);
        const outline = kept.get(radiusKm) ?? BufferUtil.toRing(source, radiusKm).map(BufferUtil.toDense);
        // the last one asked for at the end
        kept.delete(radiusKm);
        kept.set(radiusKm, outline);
        if (kept.size > OUTLINES_KEPT) {
            kept.delete(kept.keys().next().value!);
        }
        return outline;
    }

    /**
     * the geometry a buffer is made from: the whole feature, with all of its parts
     * a line together with the lines of the same name whose ends meet its ends, one after the other (rivers come in pieces)
     */
    static toSourceGeometry(features: IGeoJsonLayerFeature[], feature: IGeoJsonLayerFeature, labelField: string): TGeoJsonLayerGeometry {
        const toLines = ({ geometry }: IGeoJsonLayerFeature): Position[][] => geometry.type === 'LineString' ? [geometry.coordinates] : geometry.type === 'MultiLineString' ? geometry.coordinates : [];
        const toEnds = (lines: Position[][]) => lines.flatMap(line => [line[0], line[line.length - 1]]).map(([lon, lat]) => ({ lon, lat }));
        const lines = [...toLines(feature)];
        if (lines.length === 0) {
            return feature.geometry;
        }
        const name = feature.properties[labelField];
        let rest = features.filter(other => other !== feature && other.properties[labelField] === name && toLines(other).length > 0);
        for (let joined = true; joined;) {
            const ends = toEnds(lines);
            const meeting = rest.filter(other => toEnds(toLines(other)).some(a => ends.some(b => GreatCircleUtil.toDistanceKm(a, b) <= BufferUtil.JOIN_KM)));
            meeting.forEach(other => lines.push(...toLines(other)));
            rest = rest.filter(other => !meeting.includes(other));
            joined = meeting.length > 0;
        }
        return lines.length === toLines(feature).length ? feature.geometry : { type: 'MultiLineString', coordinates: lines };
    }

    /**
     * usable radii: ascending, each once, in the range there is, negative ones only for a polygon
     */
    static toRadii(radiiKm: unknown[], source: TGeoJsonLayerGeometry): number[] {
        const usable = radiiKm.filter(isFiniteNumber).filter(radius => radius === BufferUtil.clampRadius(radius, source));
        return Array.from(new Set(usable)).sort((a, b) => a - b);
    }

    /**
     * the closest radius in the range there is, the same inwards for a polygon
     */
    static clampRadius(radiusKm: number, source: TGeoJsonLayerGeometry): number {
        const inward = radiusKm < 0 && isArea(source);
        const clamped = Math.max(BufferUtil.MIN_RADIUS_KM, Math.min(BufferUtil.MAX_RADIUS_KM, inward ? -radiusKm : radiusKm));
        return inward ? -clamped : clamped;
    }

    /**
     * false for a ring inside of a polygon where no place is that far from the border
     */
    static hasRing(source: TGeoJsonLayerGeometry, radiusKm: number): boolean {
        return radiusKm > 0 || BufferUtil.toOutline(source, radiusKm).length > 0;
    }

    /**
     * a radius picked on the globe as a round number: to 1 km below 20 km, 5 km below 100 km, 10 km below 1000 km, else 50 km
     * inside of a polygon towards its border, so there is a ring wherever the place is
     */
    static roundRadius(radiusKm: number): number {
        const size = Math.abs(radiusKm);
        const step = size < 20 ? 1 : size < 100 ? 5 : size < 1000 ? 10 : 50;
        const toRange = (rounded: number) => Math.max(BufferUtil.MIN_RADIUS_KM, Math.min(BufferUtil.MAX_RADIUS_KM, rounded));
        return radiusKm < 0 ? -toRange(Math.floor(size / step) * step) : toRange(Math.round(size / step) * step);
    }

    /**
     * a buffer with another ring, undefined if it has one at this radius already
     */
    static addRadius(buffer: IBuffer, radiusKm: number): IBuffer | undefined {
        return buffer.radiiKm.includes(radiusKm) ? undefined : { ...buffer, radiiKm: BufferUtil.toRadii([...buffer.radiiKm, radiusKm], buffer.source) };
    }

    /**
     * a buffer with a ring moved to another radius, undefined if there is one already
     */
    static changeRadius(buffer: IBuffer, fromKm: number, toKm: number): IBuffer | undefined {
        return BufferUtil.addRadius(BufferUtil.removeRadius(buffer, fromKm), toKm);
    }

    static removeRadius(buffer: IBuffer, radiusKm: number): IBuffer {
        return { ...buffer, radiiKm: buffer.radiiKm.filter(r => r !== radiusKm) };
    }

    /**
     * all radii of a buffer for the list, i.e. "−100 · 500 · 1,000 km"
     */
    static formatRadii(radiiKm: number[]): string {
        return `${radiiKm.map(formatNumber).join(' · ')} km`;
    }

    static formatRadius(radiusKm: number): string {
        return `${formatNumber(radiusKm)} km`;
    }

    /**
     * @param labelAt where the radius was clicked (see IBuffer)
     */
    static create(name: string, source: TGeoJsonLayerGeometry, radiusKm: number, labelAt?: Position): IBuffer {
        return {
            id: ObjectUtil.createId(),
            name,
            source,
            radiiKm: [radiusKm],
            ...(labelAt ? { labelAt } : {}),
            visible: true,
        };
    }

    /**
     * stored buffers, invalid entries are dropped
     */
    static load(): IBuffer[] {
        try {
            const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '[]');
            return Array.isArray(stored) ? stored.map(sanitizeBuffer).filter((b): b is IBuffer => b !== undefined) : [];
        } catch {
            return [];
        }
    }

    /**
     * @returns false if the buffers could not be stored (i.e. the storage quota is exceeded)
     */
    static save(buffers: IBuffer[]): boolean {
        try {
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify(buffers));
            return true;
        } catch (error) {
            console.warn('failed to store buffers', error);
            return false;
        }
    }

    static readonly sanitize = sanitizeBuffer;

}

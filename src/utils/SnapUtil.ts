import { Position } from "geojson";
import { Vector3 } from "three";
import { IGeoJsonLayer, IGeoJsonLayerFeature, TSymbol } from "../components/types/IGeoJsonLayer";
import { GeoJsonLayerGeometryUtil } from "./GeoJsonLayerGeometryUtil";
import { GeoJsonLayerUtil } from "./GeoJsonLayerUtil";
import { GeoUtil } from "./GeoUtil";
import { ILabelPick, LabelPickUtil, TLabelProjector } from "./LabelPickUtil";
import { TerrainUtil } from "./TerrainUtil";

/**
 * what a place can snap to: the point of a feature, a vertex of a line or an outline, a place where two of them cross, the closest place along one
 */
export type TSnapKind = 'point' | 'vertex' | 'crossing' | 'edge';

/**
 * which kinds are switched on
 */
export type TSnapSettings = Record<TSnapKind, boolean>;

export interface ISnap {
    kind: TSnapKind;
    lon: number;
    lat: number;
    /**
     * where it is on screen, in client pixels
     */
    x: number;
    y: number;
    /**
     * what it is, by the names of the features
     */
    text: string;
    /**
     * the name of a point, undefined for one without a name of its own and for the other kinds
     */
    name?: string;
    /**
     * the feature it belongs to, the first of the two of a crossing
     */
    feature: IGeoJsonLayerFeature;
}

const STORAGE_KEY = 'globe.snap.v1';

/**
 * the farthest from the pointer features are looked for, in degrees, towards the rim of the globe a few pixels are a long way
 */
const MAX_RADIUS_DEG = 15;
/**
 * a step on the ground to measure how large it is on screen
 */
const MEASURE_DEG = 0.02;
/**
 * parameters along a segment this close to 0 or 1 are its ends
 */
const END_TOLERANCE = 1e-6;

/**
 * what can be snapped to in the features of a layer, in numbers for a quick search: this many per segment, vertex or point
 */
const SEGMENT_SIZE = 5;
const PLACE_SIZE = 3;
interface ISnapGeometry {
    /**
     * lonA, latA, lonB, latB, feature of each segment, straight in lon/lat, longitudes unwrapped
     */
    segments: Float64Array;
    /**
     * lon, lat, feature
     */
    vertices: Float64Array;
    points: Float64Array;
    /**
     * false where the ends of the segments are only steps along a line (i.e. the graticule's)
     */
    hasVertices: boolean;
}

/**
 * per list of features and per layer, both are replaced when they change
 */
const geometries = new WeakMap<IGeoJsonLayerFeature[], ISnapGeometry>();
const symbols = new WeakMap<IGeoJsonLayer, TSymbol[]>();

const toGeometry = (layer: IGeoJsonLayer): ISnapGeometry => {
    const known = geometries.get(layer.features);
    if (known) {
        return known;
    }
    const segments: number[] = [];
    const vertices: number[] = [];
    const points: number[] = [];
    // the lines of these are made of steps, their crossings are what counts
    const hasVertices = layer.builtIn !== 'graticule' && layer.builtIn !== 'circles';
    layer.features.forEach((feature, index) => {
        const { geometry } = feature;
        const addVertices = (positions: Position[]) => {
            if (hasVertices && !feature.vertices) {
                positions.forEach(([lon, lat]) => vertices.push(lon, lat, index));
            }
        };
        const addSegments = (positions: Position[], isPolygon: boolean) => {
            for (let i = 1; i < positions.length; i++) {
                const a = positions[i - 1] as [number, number];
                const b = positions[i] as [number, number];
                // where a dataset cut a polygon there is no line
                if (!isPolygon || !GeoJsonLayerGeometryUtil.isCutEdge(a, b)) {
                    segments.push(a[0], a[1], b[0], b[1], index);
                }
            }
        };
        const addLine = (positions: Position[]) => {
            addVertices(positions);
            addSegments(TerrainUtil.unwrapLons(positions), false);
        };
        const addPolygon = (rings: Position[][]) => rings.forEach(positions => {
            const { ring, poleClosed } = GeoJsonLayerGeometryUtil.toRing(positions);
            const outline = poleClosed ? ring.slice(0, -2) : [...ring, ring[0]];
            // a vertex between two cuts is not on any line drawn
            addVertices(outline.filter((p, i) => {
                const isDrawn = (q: Position | undefined) => !!q && !GeoJsonLayerGeometryUtil.isCutEdge(p as [number, number], q as [number, number]);
                return isDrawn(outline[i - 1]) || isDrawn(outline[i + 1]);
            }));
            addSegments(outline, true);
        });
        feature.vertices?.forEach(([lon, lat]) => vertices.push(lon, lat, index));
        switch (geometry.type) {
            case 'Point':
                points.push(geometry.coordinates[0], geometry.coordinates[1], index);
                break;
            case 'MultiPoint':
                geometry.coordinates.forEach(([lon, lat]) => points.push(lon, lat, index));
                break;
            case 'LineString':
                addLine(geometry.coordinates);
                break;
            case 'MultiLineString':
                geometry.coordinates.forEach(addLine);
                break;
            case 'Polygon':
                addPolygon(geometry.coordinates);
                break;
            case 'MultiPolygon':
                geometry.coordinates.forEach(addPolygon);
                break;
        }
    });
    const result = { segments: new Float64Array(segments), vertices: new Float64Array(vertices), points: new Float64Array(points), hasVertices };
    geometries.set(layer.features, result);
    return result;
};

/**
 * true if anything of a feature shows at its line or point, i.e. not for the oceans, which start with their names only
 */
const isShown = (symbol: TSymbol): boolean => symbol.opacity > 0 || (symbol.bandOpacity > 0 && symbol.bandWidth > 0) || (symbol.type === 'fill' && symbol.outline.opacity > 0);

const isFeatureShown = (layer: IGeoJsonLayer, feature: number): boolean => {
    let known = symbols.get(layer);
    if (!known) {
        known = GeoJsonLayerUtil.featureSymbols(layer);
        symbols.set(layer, known);
    }
    return isShown(known[feature]);
};

/**
 * the name of a feature by its layer's label field, undefined without one
 */
const ownNameOf = (layer: IGeoJsonLayer, feature: number): string | undefined => {
    const value = layer.labelField ? layer.features[feature].properties[layer.labelField] : undefined;
    return value === null || value === undefined || String(value).trim() === '' ? undefined : String(value);
};

const nameOf = (layer: IGeoJsonLayer, feature: number): string => {
    return ownNameOf(layer, feature) ?? layer.fileName;
};

const normalizeLon = (lon: number): number => ((lon + 180) % 360 + 360) % 360 - 180;

/**
 * a segment close to the pointer, in longitudes around the pointer's
 */
interface INearSegment {
    layer: IGeoJsonLayer;
    feature: number;
    hasVertices: boolean;
    a: [number, number];
    b: [number, number];
}

/**
 * finding the place to snap to near the pointer while drawing
 *
 * @author deprojected
 * @since 29.12.2026
 */
export class SnapUtil {

    static readonly KINDS: TSnapKind[] = ['point', 'vertex', 'crossing', 'edge'];

    /**
     * how close (in pixels) a pointer has to be, more for a finger
     */
    static toTolerance(pointerType: string): number {
        return pointerType === 'touch' ? 18 : 10;
    }

    /**
     * the place to snap to, undefined if there is none within the tolerance
     * the closest point, vertex or crossing, and only without one of them the closest place along a line, which would always be closer
     * @param layers only what is visible of visible layers counts
     * @param ground the place under the pointer
     * @param tolerance in pixels
     */
    static find(layers: IGeoJsonLayer[], x: number, y: number, ground: { lon: number, lat: number }, project: TLabelProjector, settings: TSnapSettings, tolerance: number): ISnap | undefined {

        if (!SnapUtil.KINDS.some(kind => settings[kind])) {
            return undefined;
        }

        // the part of the ground to look at, all longitudes near a pole
        const radius = SnapUtil.toRadiusDeg(ground, project, tolerance);
        const south = ground.lat - radius;
        const north = ground.lat + radius;
        const maxLat = Math.max(Math.abs(south), Math.abs(north));
        const lonRadius = maxLat >= 89 ? 180 : Math.min(180, radius / Math.cos(maxLat * GeoUtil.GRAD_TO_RAD));
        const west = ground.lon - lonRadius;
        const east = ground.lon + lonRadius;

        let best: (ISnap & { distance: number }) | undefined;
        const offer = (kind: TSnapKind, lon: number, lat: number, feature: IGeoJsonLayerFeature, toText: () => string, toName?: () => string | undefined) => {
            const at = project(lon, lat);
            const distance = at ? Math.hypot(at.x - x, at.y - y) : Infinity;
            // of two at the same place the first one stays: points, vertices, crossings, by the order of the layers
            if (at && distance <= tolerance && (!best || distance < best.distance - 1e-3)) {
                best = { kind, lon: normalizeLon(lon), lat, x: at.x, y: at.y, text: toText(), name: toName?.(), feature, distance };
            }
        };
        const offerPlaces = (kind: 'point' | 'vertex') => layers.filter(l => l.visible).forEach(layer => {
            const places = toGeometry(layer)[kind === 'point' ? 'points' : 'vertices'];
            for (let i = 0; i < places.length; i += PLACE_SIZE) {
                const lat = places[i + 1];
                if (lat >= south && lat <= north && Math.abs(normalizeLon(places[i] - ground.lon)) <= lonRadius && isFeatureShown(layer, places[i + 2])) {
                    // as it is given, not turned back from a difference, so the same place gets the same numbers
                    offer(kind, places[i], lat, layer.features[places[i + 2]], () => kind === 'point' ? nameOf(layer, places[i + 2]) : `vertex · ${nameOf(layer, places[i + 2])}`, () => kind === 'point' && !layer.features[places[i + 2]].unnamed ? ownNameOf(layer, places[i + 2]) : undefined);
                }
            }
        });
        if (settings.point) {
            offerPlaces('point');
        }
        if (settings.vertex) {
            offerPlaces('vertex');
        }
        if (!settings.crossing && !settings.edge) {
            return best;
        }

        // lines within the tolerance, only they can cross within it
        const near: INearSegment[] = [];
        let edge: (ISnap & { distance: number }) | undefined;
        layers.filter(l => l.visible).forEach(layer => {
            const { segments, hasVertices } = toGeometry(layer);
            for (let i = 0; i < segments.length; i += SEGMENT_SIZE) {
                const latA = segments[i + 1];
                const latB = segments[i + 3];
                if ((latA < south && latB < south) || (latA > north && latB > north)) {
                    continue;
                }
                for (let turn = -360; turn <= 360; turn += 360) {
                    const lonA = segments[i] + turn;
                    const lonB = segments[i + 2] + turn;
                    if ((lonA < west && lonB < west) || (lonA > east && lonB > east) || !isFeatureShown(layer, segments[i + 4])) {
                        continue;
                    }
                    const segment: INearSegment = { layer, feature: segments[i + 4], hasVertices: hasVertices && !layer.features[segments[i + 4]].vertices, a: [lonA, latA], b: [lonB, latB] };
                    const closest = SnapUtil.toClosest(segment.a, segment.b, [west, south, east, north], radius, x, y, project);
                    if (closest && closest.distance <= tolerance) {
                        near.push(segment);
                        if (!edge || closest.distance < edge.distance) {
                            edge = { ...closest, kind: 'edge', lon: normalizeLon(closest.lon), text: `on ${nameOf(layer, segment.feature)}`, feature: layer.features[segment.feature] };
                        }
                    }
                }
            }
        });
        if (settings.crossing) {
            for (let i = 0; i < near.length; i++) {
                for (let j = i + 1; j < near.length; j++) {
                    const crossing = SnapUtil.toCrossing(near[i].a, near[i].b, near[j].a, near[j].b);
                    // where both end there is a vertex, i.e. between two edges of an outline or where countries meet, or the next step of the same line
                    // two lines made of steps can well cross where both have one
                    const isSameSteps = near[i].layer === near[j].layer && near[i].feature === near[j].feature && !!near[i].layer.features[near[i].feature].vertices;
                    if (crossing && !(crossing.atEnds && (isSameSteps || (near[i].hasVertices && near[j].hasVertices)))) {
                        offer('crossing', crossing.lon, crossing.lat, near[i].layer.features[near[i].feature], () => `${nameOf(near[i].layer, near[i].feature)} × ${nameOf(near[j].layer, near[j].feature)}`);
                    }
                }
            }
        }
        return best ?? (settings.edge ? edge : undefined);

    }

    /**
     * where something with a name goes, a label, the end of a great circle or the corner of a triangle, and the name it takes, undefined without one
     * a point gives both, as does a named line where there is nothing but lines to snap to; at a vertex or a crossing, which have no name, and along other lines it is the name of the feature under the pointer
     * @param ground the place under the pointer, undefined off the globe
     * @param named the feature under the pointer (see LabelPickUtil)
     * @param found what the place snaps to, undefined for nothing
     * @param free true to place it right under the pointer, a feature there still gives the name
     */
    static toNamedPlace(ground: { lon: number, lat: number } | undefined, named: ILabelPick | undefined, found: ISnap | undefined, free: boolean): { lon: number, lat: number, name?: string, snapped?: ISnap } | undefined {
        if (free && ground) {
            return { lon: ground.lon, lat: ground.lat, name: named?.text };
        }
        const namedType = named?.feature.geometry.type;
        const isNamedPoint = namedType === 'Point' || namedType === 'MultiPoint';
        const isNamedLine = namedType === 'LineString' || namedType === 'MultiLineString';
        if (found && !(isNamedPoint && found.kind !== 'point') && !(isNamedLine && found.kind === 'edge' && found.feature !== named!.feature)) {
            return { lon: found.lon, lat: found.lat, name: found.name ?? named?.text, snapped: found };
        }
        const place = named ?? ground;
        return place && { lon: place.lon, lat: place.lat, name: named?.text };
    }

    /**
     * how far the tolerance reaches on the ground in the direction where it is seen at the steepest slant, with some room for slopes
     */
    static toRadiusDeg(ground: { lon: number, lat: number }, project: TLabelProjector, tolerance: number): number {
        const up = GeoUtil.toUnitVector(ground.lon, ground.lat);
        const east = GeoUtil.toUnitVector(ground.lon + 90, 0);
        const north = new Vector3().crossVectors(up, east);
        const at = project(ground.lon, ground.lat);
        const toStep = (direction: Vector3) => {
            const [lon, lat] = GeoUtil.toLonLat(up.clone().addScaledVector(direction, MEASURE_DEG * GeoUtil.GRAD_TO_RAD));
            const to = project(lon, lat);
            return at && to ? [(to.x - at.x) / MEASURE_DEG, (to.y - at.y) / MEASURE_DEG] : undefined;
        };
        const e = toStep(east);
        const n = toStep(north);
        if (!e || !n) {
            return MAX_RADIUS_DEG;
        }
        // the smaller singular value of the two steps: the fewest pixels a degree takes in any direction
        const sum = e[0] * e[0] + e[1] * e[1] + n[0] * n[0] + n[1] * n[1];
        const det = e[0] * n[1] - e[1] * n[0];
        const pixelsPerDeg = Math.sqrt(Math.max(0, (sum - Math.sqrt(Math.max(0, sum * sum - 4 * det * det))) / 2));
        return pixelsPerDeg > 0 ? Math.min(MAX_RADIUS_DEG, 2 * tolerance / pixelsPerDeg) : MAX_RADIUS_DEG;
    }

    /**
     * the closest place to the pointer on the part of a segment within a box, measured on screen in steps, as a straight line in lon/lat curves there
     */
    static toClosest(a: [number, number], b: [number, number], [west, south, east, north]: [number, number, number, number], radius: number, x: number, y: number, project: TLabelProjector): { lon: number, lat: number, x: number, y: number, distance: number } | undefined {
        let t0 = 0;
        let t1 = 1;
        const dLon = b[0] - a[0];
        const dLat = b[1] - a[1];
        // clipped to one side of the box after the other
        for (const [d, room] of [[-dLon, a[0] - west], [dLon, east - a[0]], [-dLat, a[1] - south], [dLat, north - a[1]]]) {
            if (d === 0) {
                if (room < 0) {
                    return undefined;
                }
            } else if (d < 0) {
                t0 = Math.max(t0, room / d);
            } else {
                t1 = Math.min(t1, room / d);
            }
        }
        if (t0 > t1) {
            return undefined;
        }
        const steps = Math.min(64, Math.max(1, Math.ceil(Math.max(Math.abs(dLon) * Math.cos(Math.min(89, Math.abs((south + north) / 2)) * GeoUtil.GRAD_TO_RAD), Math.abs(dLat)) * (t1 - t0) / Math.max(radius / 4, 1e-6))));
        let best: { t: number, distance: number } | undefined;
        let previous = project(a[0] + dLon * t0, a[1] + dLat * t0);
        for (let s = 1; s <= steps; s++) {
            const t = t0 + (t1 - t0) * s / steps;
            const next = project(a[0] + dLon * t, a[1] + dLat * t);
            if (previous && next) {
                const f = LabelPickUtil.toSegmentParam(previous.x, previous.y, next.x, next.y, x, y);
                const distance = Math.hypot(previous.x + (next.x - previous.x) * f - x, previous.y + (next.y - previous.y) * f - y);
                if (!best || distance < best.distance) {
                    best = { t: t0 + (t1 - t0) * (s - 1 + f) / steps, distance };
                }
            }
            previous = next;
        }
        if (!best) {
            return undefined;
        }
        const lon = a[0] + dLon * best.t;
        const lat = a[1] + dLat * best.t;
        const at = project(lon, lat);
        return at && { lon, lat, x: at.x, y: at.y, distance: best.distance };
    }

    /**
     * where two segments cross, both straight in lon/lat, undefined if they do not or run in the same direction
     * atEnds: it is an end of both
     */
    static toCrossing(a: [number, number], b: [number, number], c: [number, number], d: [number, number]): { lon: number, lat: number, atEnds: boolean } | undefined {
        const [rx, ry] = [b[0] - a[0], b[1] - a[1]];
        const [sx, sy] = [d[0] - c[0], d[1] - c[1]];
        const cross = rx * sy - ry * sx;
        if (Math.abs(cross) <= 1e-9 * Math.hypot(rx, ry) * Math.hypot(sx, sy)) {
            return undefined;
        }
        const t = ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / cross;
        const u = ((c[0] - a[0]) * ry - (c[1] - a[1]) * rx) / cross;
        if (t < -END_TOLERANCE || t > 1 + END_TOLERANCE || u < -END_TOLERANCE || u > 1 + END_TOLERANCE) {
            return undefined;
        }
        const isEnd = (v: number) => v < END_TOLERANCE || v > 1 - END_TOLERANCE;
        return { lon: a[0] + rx * t, lat: a[1] + ry * t, atEnds: isEnd(t) && isEnd(u) };
    }

    /**
     * all kinds are on until one is switched off
     */
    static load(): TSnapSettings {
        const settings: TSnapSettings = { point: true, vertex: true, crossing: true, edge: true };
        try {
            const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}');
            SnapUtil.KINDS.forEach(kind => {
                if (typeof stored?.[kind] === 'boolean') {
                    settings[kind] = stored[kind];
                }
            });
        } catch {
            // the defaults
        }
        return settings;
    }

    static save(settings: TSnapSettings): void {
        try {
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
        } catch {
            // the choice is only a convenience
        }
    }

}

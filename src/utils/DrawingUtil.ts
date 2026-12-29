import { Position } from "geojson";
import { Vector3 } from "three";
import { IDrawing, TDrawingEdges } from "../components/types/IDrawing";
import { IGeoJsonLayer, IGeoJsonLayerFeature, TGeoJsonLayerKind } from "../components/types/IGeoJsonLayer";
import { GeoJsonLayerUtil, TGeoJsonLayerStyle } from "./GeoJsonLayerUtil";
import { GeoUtil } from "./GeoUtil";
import { ObjectUtil } from "./ObjectUtil";

const STORAGE_KEY = 'globe.drawings.v1';

/**
 * the vertex under the pointer while drawing
 */
export type TNearVertex = 'first' | 'last';

/**
 * the longest step along a great circle, in degrees of arc and of longitude (near a pole a short way spans many of them)
 * the edges of geodata are straight in lon/lat, steps this short stay within about 100 m of the great circle
 */
const MAX_STEP_DEG = 0.5;
const MAX_STEP_LON = 1;
/**
 * steps are not halved below this, a way right over a pole turns by 180° of longitude however short it is
 */
const MIN_STEP_DEG = 1e-4;
/**
 * places closer to each other than this (about 10 cm), or to being opposite to each other, have no great circle of their own
 */
const MIN_ANGLE_DEG = 1e-6;
/**
 * how far the vertices of a polygon right on the antimeridian are moved off it (about 1 cm each, all differently), see toRing
 */
const NUDGE_DEG = 1e-7;

const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

const angleBetween = (a: Position, b: Position): number => GeoUtil.toUnitVector(a[0], a[1]).angleTo(GeoUtil.toUnitVector(b[0], b[1])) * GeoUtil.RAD_TO_GRAD;

/**
 * the places between two vertices, and the second one
 */
const toEdge = (a: Position, b: Position, edges: TDrawingEdges): Position[] => {
    const angle = angleBetween(a, b);
    // opposite places have no short way, the edge stays straight in lon/lat
    if (edges === 'grid' || angle < MIN_ANGLE_DEG || angle > 180 - MIN_ANGLE_DEG) {
        return [b];
    }
    const result: Position[] = [];
    const add = (from: Position, fromVector: Vector3, to: Position, toVector: Vector3) => {
        const stepDeg = fromVector.angleTo(toVector) * GeoUtil.RAD_TO_GRAD;
        const lonDeg = Math.abs(((to[0] - from[0]) % 360 + 540) % 360 - 180);
        if (stepDeg <= MIN_STEP_DEG || (stepDeg <= MAX_STEP_DEG && lonDeg <= MAX_STEP_LON)) {
            result.push(to);
            return;
        }
        const middleVector = fromVector.clone().add(toVector).normalize();
        const middle = GeoUtil.toLonLat(middleVector);
        add(from, fromVector, middle, middleVector);
        add(middle, middleVector, to, toVector);
    };
    add(a, GeoUtil.toUnitVector(a[0], a[1]), b, GeoUtil.toUnitVector(b[0], b[1]));
    return result;
};

/**
 * the closed ring of a polygon
 * geodata with an edge along the antimeridian was cut there, so such an edge gets no outline and its ring is not taken across (see GeoJsonLayerGeometryUtil.toRing), one drawn there is a real one: its vertices are moved off it by a hair
 */
const toRing = (positions: Position[], edges: TDrawingEdges): Position[] => {
    const ring = DrawingUtil.toPath([...positions, positions[0]], edges).slice(0, -1)
        .map(([lon, lat], i): Position => Math.abs(Math.abs(lon) - 180) < 1e-6 ? [180 - NUDGE_DEG * (i + 1), lat] : [lon, lat]);
    return [...ring, ring[0]];
};

/**
 * the feature of each element, so one that did not change keeps its feature, and a group without a change its layer
 */
const features = new WeakMap<IDrawing, IGeoJsonLayerFeature>();

const sanitizeDrawing = (value: any): IDrawing | undefined => {
    if (!value || typeof value !== 'object' || typeof value.id !== 'string' || !DrawingUtil.KINDS.includes(value.kind) || !Array.isArray(value.positions)) {
        return undefined;
    }
    const kind = value.kind as TGeoJsonLayerKind;
    const isPosition = (p: unknown) => Array.isArray(p) && isFiniteNumber(p[0]) && isFiniteNumber(p[1]) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90;
    if (value.parts !== undefined) {
        const isList = (list: unknown, isItem: (item: unknown) => boolean, min = 1) => Array.isArray(list) && list.length >= min && list.every(isItem);
        const isShape = kind === 'polygon' && isList(value.parts, part => isList(part, ring => isList(ring, isPosition, 4)));
        return isShape ? { ...DrawingUtil.createShape(typeof value.name === 'string' ? value.name : '', typeof value.group === 'string' ? value.group : '', value.parts), id: value.id } : undefined;
    }
    const valid = value.positions.every(isPosition);
    if (!valid || value.positions.length < DrawingUtil.MIN_POSITIONS[kind]) {
        return undefined;
    }
    return {
        id: value.id,
        kind,
        name: typeof value.name === 'string' ? value.name : '',
        group: DrawingUtil.toGroup(kind, typeof value.group === 'string' ? value.group : ''),
        edges: value.edges === 'grid' ? 'grid' : 'shortest',
        positions: (kind === 'point' ? value.positions.slice(0, 1) : value.positions).map((p: number[]) => [p[0], p[1]]),
    };
};

/**
 * the points, lines and polygons drawn on the globe, and the layers their groups make
 *
 * @author deprojected
 * @since 28.12.2026
 */
export class DrawingUtil {

    /**
     * the group of an element without a group name of its own
     */
    static readonly DEFAULT_GROUPS: Record<TGeoJsonLayerKind, string> = { point: 'points', line: 'lines', polygon: 'polygons' };
    static readonly KINDS: TGeoJsonLayerKind[] = ['point', 'line', 'polygon'];
    static readonly MIN_POSITIONS: Record<TGeoJsonLayerKind, number> = { point: 1, line: 2, polygon: 3 };

    static create(kind: TGeoJsonLayerKind, positions: Position[], group: string, edges: TDrawingEdges, drawings: IDrawing[]): IDrawing {
        return { id: ObjectUtil.createId(), kind, name: DrawingUtil.toNextName(kind, drawings), group: DrawingUtil.toGroup(kind, group), edges, positions };
    }

    /**
     * a polygon as a tool gives it, see IDrawing.parts
     */
    static createShape(name: string, group: string, parts: Position[][][]): IDrawing {
        return { id: ObjectUtil.createId(), kind: 'polygon', name, group: DrawingUtil.toGroup('polygon', group), edges: 'grid', positions: [], parts };
    }

    /**
     * a group name as typed: without spaces around it, the default group for none
     */
    static toGroup(kind: TGeoJsonLayerKind, group: string): string {
        return group.trim() || DrawingUtil.DEFAULT_GROUPS[kind];
    }

    /**
     * the first free one of "line 1", "line 2" ...
     */
    static toNextName(kind: TGeoJsonLayerKind, drawings: IDrawing[]): string {
        const names = new Set(drawings.map(d => d.name));
        let index = 1;
        while (names.has(`${kind} ${index}`)) {
            index++;
        }
        return `${kind} ${index}`;
    }

    /**
     * the places are apart from each other
     */
    static isApart(a: Position, b: Position): boolean {
        return angleBetween(a, b) >= MIN_ANGLE_DEG;
    }

    /**
     * true if an edge can be drawn between two places: they are apart, and not opposite to each other where the short way is taken
     */
    static isEdge(a: Position, b: Position, edges: TDrawingEdges): boolean {
        return DrawingUtil.isApart(a, b) && (edges === 'grid' || angleBetween(a, b) <= 180 - MIN_ANGLE_DEG);
    }

    static toTooFew(kind: TGeoJsonLayerKind): string {
        return `a ${kind} needs at least ${DrawingUtil.MIN_POSITIONS[kind]} places`;
    }

    /**
     * what a click does to the vertices drawn so far: another vertex, or the element is done, or why the place can not be taken
     * a click on the last vertex is done, as is one on the first vertex of a polygon, a line that comes back to its first vertex goes on from there
     * @param near the vertex clicked, if one was
     */
    static toClicked(kind: TGeoJsonLayerKind, positions: Position[], place: Position, near: TNearVertex | undefined, edges: TDrawingEdges): { positions: Position[], done?: boolean, refusal?: string } {
        if (kind === 'point') {
            return { positions: [place], done: true };
        }
        if (near === 'last' || (near === 'first' && kind === 'polygon')) {
            return positions.length < DrawingUtil.MIN_POSITIONS[kind] ? { positions, refusal: DrawingUtil.toTooFew(kind) } : { positions, done: true };
        }
        const last = positions[positions.length - 1];
        if (last && !DrawingUtil.isEdge(last, place, edges)) {
            return { positions, refusal: DrawingUtil.isApart(last, place) ? 'that place is opposite to the last one, there is no shortest path, pick another place' : 'that is the last place, pick another one' };
        }
        return { positions: [...positions, place] };
    }

    /**
     * the element with a vertex moved to another place, undefined if an edge can not be drawn then
     * vertices at the same place move together, i.e. the ends of a line that comes back to its start
     */
    static moveVertex(drawing: IDrawing, index: number, place: Position): IDrawing | undefined {
        const { kind, edges } = drawing;
        const from = drawing.positions[index];
        const positions = drawing.positions.map(p => DrawingUtil.isApart(p, from) ? p : place);
        const isDrawable = kind === 'point' || positions.every((p, i) => {
            const next = positions[i + 1] ?? (kind === 'polygon' ? positions[0] : undefined);
            return !next || DrawingUtil.isEdge(p, next, edges);
        });
        return isDrawable ? { ...drawing, positions } : undefined;
    }

    /**
     * the way through all vertices, with places in between where the edges are great circles, so straight in lon/lat from one to the next it is the line drawn
     */
    static toPath(positions: Position[], edges: TDrawingEdges): Position[] {
        return positions.flatMap((position, i) => i === 0 ? [position] : toEdge(positions[i - 1], position, edges));
    }

    static toFeature(drawing: IDrawing): IGeoJsonLayerFeature {
        const known = features.get(drawing);
        if (known) {
            return known;
        }
        const { kind, positions, edges, name, parts } = drawing;
        const feature: IGeoJsonLayerFeature = parts ? {
            geometry: parts.length === 1 ? { type: 'Polygon', coordinates: parts[0] } : { type: 'MultiPolygon', coordinates: parts },
            properties: { name },
        } : {
            geometry: kind === 'point' ? { type: 'Point', coordinates: positions[0] }
                : kind === 'line' ? { type: 'LineString', coordinates: DrawingUtil.toPath(positions, edges) }
                    : { type: 'Polygon', coordinates: [toRing(positions, edges)] },
            properties: { name },
            // the geometry has the steps along great circles too
            ...(kind === 'point' ? {} : { vertices: positions }),
        };
        features.set(drawing, feature);
        return feature;
    }

    /**
     * the groups in the order points, lines, polygons, within a kind by their first element
     */
    static toGroups(drawings: IDrawing[]): { key: string, kind: TGeoJsonLayerKind, group: string, drawings: IDrawing[] }[] {
        const groups = new Map<string, { key: string, kind: TGeoJsonLayerKind, group: string, drawings: IDrawing[] }>();
        DrawingUtil.KINDS.forEach(kind => drawings.filter(d => d.kind === kind).forEach(drawing => {
            const key = DrawingUtil.toGroupKey(kind, drawing.group);
            const group = groups.get(key) ?? { key, kind, group: drawing.group, drawings: [] };
            group.drawings.push(drawing);
            groups.set(key, group);
        }));
        return Array.from(groups.values());
    }

    static isOfKind(layer: IGeoJsonLayer, kind: TGeoJsonLayerKind): boolean {
        return GeoJsonLayerUtil.kindOf(layer) === kind;
    }

    static toGroupKey(kind: TGeoJsonLayerKind, group: string): string {
        return `${kind}:${group}`;
    }

    /**
     * all elements of a group moved to another name, if there is a group of that name they join it
     */
    static renameGroup(drawings: IDrawing[], kind: TGeoJsonLayerKind, from: string, to: string): IDrawing[] {
        const group = DrawingUtil.toGroup(kind, to);
        return group === from ? drawings : drawings.map(d => d.kind === kind && d.group === from ? { ...d, group } : d);
    }

    /**
     * the layers with those of the drawn groups brought in line with the elements, the same list if nothing changed
     * a group renamed, or whose only element is, keeps its layer; another new group takes the look it had before in this session, else that of the group its first element comes from, else a default look
     * new layers go to the top of their kind, so an element drawn is not covered by the countries
     * @param previous the elements the layers were made for
     * @param looks the looks of groups that are gone, by toGroupKey, added to here
     */
    static toLayers(layers: IGeoJsonLayer[], previous: IDrawing[], drawings: IDrawing[], looks: Map<string, TGeoJsonLayerStyle>): IGeoJsonLayer[] {

        const keyOf = (layer: IGeoJsonLayer) => DrawingUtil.toGroupKey(GeoJsonLayerUtil.kindOf(layer), layer.fileName);
        const groups = DrawingUtil.toGroups(drawings);
        const groupKeys = new Set(groups.map(g => g.key));
        const drawn = new Map(layers.filter(l => l.drawn).map(l => [keyOf(l), l]));
        const previousKeys = new Map(previous.map(d => [d.id, DrawingUtil.toGroupKey(d.kind, d.group)]));

        // the layers kept, by their id, under their new name where they are renamed
        const kept = new Map<string, IGeoJsonLayer>();
        const added: IGeoJsonLayer[] = [];
        groups.forEach(({ key, kind, group, drawings: members }) => {
            const groupFeatures = members.map(DrawingUtil.toFeature);
            const existing = drawn.get(key);
            if (existing) {
                const same = existing.features.length === groupFeatures.length && existing.features.every((f, i) => f === groupFeatures[i]);
                kept.set(existing.id, same ? existing : { ...existing, features: groupFeatures });
                return;
            }
            const sourceKey = members.map(d => previousKeys.get(d.id)).find(k => k !== undefined);
            const source = sourceKey !== undefined ? drawn.get(sourceKey) : undefined;
            if (source && !groupKeys.has(sourceKey!) && !kept.has(source.id)) {
                kept.set(source.id, { ...source, fileName: group, features: groupFeatures });
                return;
            }
            const created = GeoJsonLayerUtil.create(group, groupFeatures, GeoJsonLayerUtil.nextColor([...layers, ...added]), kind);
            const look = looks.get(key) ?? (source ? DrawingUtil.toLook(source) : undefined);
            added.push({ ...created, ...look, drawn: true });
        });

        layers.filter(l => l.drawn && !kept.has(l.id)).forEach(l => looks.set(keyOf(l), DrawingUtil.toLook(l)));

        const next = layers.flatMap(l => l.drawn ? kept.get(l.id) ?? [] : [l]);
        if (added.length === 0 && next.length === layers.length && next.every((l, i) => l === layers[i])) {
            return layers;
        }
        return GeoJsonLayerUtil.sortByKind([...added, ...next]);

    }

    static toLook(layer: IGeoJsonLayer): TGeoJsonLayerStyle {
        const { id, fileName, builtIn, drawn, features: _features, visible, ...look } = layer;
        return look;
    }

    /**
     * stored elements, invalid entries are dropped
     */
    static load(): IDrawing[] {
        try {
            const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '[]');
            return Array.isArray(stored) ? stored.map(sanitizeDrawing).filter((d): d is IDrawing => d !== undefined) : [];
        } catch {
            return [];
        }
    }

    /**
     * @returns false if the elements could not be stored (i.e. the storage quota is exceeded)
     */
    static save(drawings: IDrawing[]): boolean {
        try {
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify(drawings));
            return true;
        } catch (error) {
            console.warn('failed to store drawings', error);
            return false;
        }
    }

    static readonly sanitize = sanitizeDrawing;

}

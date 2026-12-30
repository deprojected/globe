import { Position } from "geojson";
import { IGeoJsonLayerFeature, ILabelRank, TGeoJsonLayerKind } from "../components/types/IGeoJsonLayer";
import { AreaLabelUtil, IAreaAnchor } from "./AreaLabelUtil";
import { IRasterData } from "../raster/IRasterData";
import { GeoUtil } from "./GeoUtil";
import { TerrainUtil } from "./TerrainUtil";

/**
 * kilometers per degree, on the sphere of 6371 km, see AreaLabelUtil
 */
const KM_PER_DEG = 111.195;
const DEG_TO_RAD = Math.PI / 180;

/**
 * a rectangle a name takes on the ground, along the parallels and meridians, centered on lon, lat, with the space it keeps free around it
 */
export interface INameBox {
    lon: number;
    lat: number;
    widthKm: number;
    heightKm: number;
    marginKm: number;
}

/**
 * the vertices a name lies on: (ny + 1) rows of (nx + 1) vertices, the first row along the bottom of the text, the first column at its start
 * longitudes may run past -180..180 (unwrapped along the name)
 */
export interface INameGrid {
    nx: number;
    ny: number;
    lons: number[];
    lats: number[];
}

/**
 * a name's text as drawn into a texture, its block in pixels with the padding (see GroundNameUtil.FONT_PX, PAD_PX)
 */
export interface INameText {
    lines: string[];
    w: number;
    h: number;
}

/**
 * the block of a name's text in pixels, for a name of a layer of the given kind, undefined if it can not be drawn
 */
export type TNameMeasure = (kind: TGeoJsonLayerKind, name: string) => INameText | undefined;

/**
 * one place a name could go: the height of its letters there, the boxes it takes (one, or a chain along a curved name), and the grid it would lie on
 */
export interface INamePlacement {
    /**
     * height of the letters (the font size) on the ground in km
     */
    heightKm: number;
    boxes: INameBox[];
    toGrid: () => INameGrid;
}

/**
 * true where a position is land (see GroundNameUtil.toLandCoverage)
 */
export type TCoverage = (lon: number, lat: number) => boolean;

/**
 * a name that may be shown, with the places it could go, the preferred first
 */
export interface INameCandidate {
    text: INameText;
    placements: INamePlacement[];
    /**
     * true for the name of a large area (see GroundNameUtil.MAJOR_AREA_KM2), placed before the names of all layers (see GroundNameUtil.place)
     */
    major?: boolean;
    /**
     * true for a name that is not moved aside for another once placed (see GroundNameUtil.nudge): the names of areas, whose other places are worse (off center, smaller), not just other sides
     */
    kept?: boolean;
}

/**
 * a name that is shown, and where
 */
export interface IPlacedName {
    text: INameText;
    heightKm: number;
    grid: INameGrid;
}

/**
 * a point on a line, with the distance along the line to it in km
 */
interface IPathPoint {
    lon: number;
    lat: number;
    s: number;
}

const toPath = (coordinates: Position[]): IPathPoint[] => {
    const path: IPathPoint[] = [];
    for (const [lon, lat] of TerrainUtil.unwrapLons(coordinates)) {
        const prev = path[path.length - 1];
        if (!prev) {
            path.push({ lon, lat, s: 0 });
            continue;
        }
        const ds = Math.hypot((lon - prev.lon) * Math.cos((lat + prev.lat) / 2 * DEG_TO_RAD), lat - prev.lat) * KM_PER_DEG;
        if (ds > 0) {
            path.push({ lon, lat, s: prev.s + ds });
        }
    }
    return path;
};

/**
 * the position at a distance along a path (clamped to its ends)
 */
const pathAt = (path: IPathPoint[], s: number): [number, number] => {
    let lo = 0;
    let hi = path.length - 1;
    if (s <= path[lo].s) {
        return [path[lo].lon, path[lo].lat];
    }
    if (s >= path[hi].s) {
        return [path[hi].lon, path[hi].lat];
    }
    while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (path[mid].s <= s) {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    const a = path[lo];
    const b = path[hi];
    const f = (s - a.s) / (b.s - a.s);
    return [a.lon + (b.lon - a.lon) * f, a.lat + (b.lat - a.lat) * f];
};

/**
 * a polyline in a plane in km, with the distance along it at each point
 */
interface IPlanarLine {
    xs: number[];
    ys: number[];
    cum: number[];
}

const toPlanarLine = (xs: number[], ys: number[]): IPlanarLine => {
    const cum = [0];
    for (let i = 1; i < xs.length; i++) {
        cum.push(cum[i - 1] + Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1]));
    }
    return { xs, ys, cum };
};

const planarAt = (line: IPlanarLine, a: number): [number, number] => {
    const { xs, ys, cum } = line;
    let i = 1;
    while (i < cum.length - 1 && cum[i] < a) {
        i++;
    }
    const span = cum[i] - cum[i - 1];
    const f = span > 0 ? Math.max(0, Math.min(1, (a - cum[i - 1]) / span)) : 0;
    return [xs[i - 1] + (xs[i] - xs[i - 1]) * f, ys[i - 1] + (ys[i] - ys[i - 1]) * f];
};

/**
 * a closed path (ending where it starts, or a full turn east or west of it) started over at the opposite side of the given distance, which then lies at half its length, so a name there runs past no end
 * other paths as they are, at the same distance
 */
const toCentered = (path: IPathPoint[], s: number): { path: IPathPoint[], s: number } => {
    const first = path[0];
    const last = path[path.length - 1];
    const turn = last.lon - first.lon;
    const closed = last.s > 0 && Math.abs(last.lat - first.lat) < 1e-9 && Math.abs(turn - Math.round(turn / 360) * 360) < 1e-9;
    if (!closed) {
        return { path, s };
    }
    const start = (s + last.s / 2) % last.s;
    const coordinates: Position[] = [pathAt(path, start)];
    path.filter(p => p.s > start).forEach(p => coordinates.push([p.lon, p.lat]));
    path.filter(p => p.s > 0 && p.s < start).forEach(p => coordinates.push([p.lon + turn, p.lat]));
    const [lon, lat] = pathAt(path, start);
    coordinates.push([lon + turn, lat]);
    return { path: toPath(coordinates), s: last.s / 2 };
};

/**
 * moving average over the given number of points on either side (fewer at the ends)
 */
const smooth = (values: number[], radius: number): number[] => values.map((_, i) => {
    let sum = 0;
    let count = 0;
    for (let j = Math.max(0, i - radius); j <= Math.min(values.length - 1, i + radius); j++) {
        sum += values[j];
        count++;
    }
    return sum / count;
});

/**
 * names of the features of a layer by the label field, empty values left out
 */
/**
 * how the names of polygons are placed (see GroundNameUtil.toAreaCandidates)
 */
export interface IAreaCandidateOptions {
    /**
     * letters sized as if the polygons were this much larger, then scaled back (i.e. 1/6 to name 100 km squares as large as grid zones), default 1
     */
    scale?: number;
    /**
     * a name on every polygon, also where several share it (i.e. the square letters of mgrs), default false: one per name, on the largest
     */
    everyFeature?: boolean;
    /**
     * the most of its parallel a name may sweep (radians), places where it would sweep more are left out: near the poles the parallels are small circles, a name along one bends into a wedge; default no limit
     * with a limit, names keep their width right up to the poles, without one they are squeezed beyond about 84° (see toParallelGrid)
     */
    maxSweep?: number;
}

const nameOf = (feature: IGeoJsonLayerFeature, labelField: string): string | undefined => {
    const value = feature.properties[labelField];
    return value === null || value === undefined || String(value).trim() === '' ? undefined : String(value).trim();
};

/**
 * the value of a feature in the rank's field, as a number to sort by ascending (negated for a descending rank), undefined if it has no number there
 */
const rankValueOf = (feature: IGeoJsonLayerFeature, rank: ILabelRank): number | undefined => {
    const value = feature.properties[rank.field];
    return typeof value === 'number' && Number.isFinite(value) ? (rank.descending ? -value : value) : undefined;
};

/**
 * items in the order of their rank values (see rankValueOf), those without one last, ties in their given order
 */
const byRank = <T>(items: T[], valueOf: (item: T) => number | undefined): T[] => items
    .map((item, index) => ({ item, index, value: valueOf(item) }))
    .sort((a, b) => (a.value === undefined ? 1 : 0) - (b.value === undefined ? 1 : 0) || (a.value ?? 0) - (b.value ?? 0) || a.index - b.index)
    .map(({ item }) => item);

/**
 * cells of the index of taken boxes, in degrees
 */
const CELL_DEG = 5;
const LON_CELLS = 360 / CELL_DEG;
const LAT_CELLS = 180 / CELL_DEG;

/**
 * a name placed, at one of its places
 */
interface IPlacedEntry {
    layer: number;
    candidate: INameCandidate;
    placement: INamePlacement;
}

/**
 * the names placed so far, by the boxes they take, in cells of CELL_DEG, each box in all the cells it (with its margin) reaches into
 */
class BoxIndex {

    private readonly cells = new Map<number, { box: INameBox, entry: IPlacedEntry }[]>();

    private keysOf(box: INameBox): number[] {
        const halfLatDeg = (box.heightKm / 2 + box.marginKm) / KM_PER_DEG;
        const lat0 = Math.max(-90, box.lat - halfLatDeg);
        const lat1 = Math.min(90, box.lat + halfLatDeg);
        const cos = Math.cos(Math.max(Math.abs(lat0), Math.abs(lat1)) * DEG_TO_RAD);
        const halfLonDeg = cos > 0.01 ? (box.widthKm / 2 + box.marginKm) / (KM_PER_DEG * cos) : 180;
        const row0 = Math.max(0, Math.floor((lat0 + 90) / CELL_DEG));
        const row1 = Math.min(LAT_CELLS - 1, Math.floor((lat1 + 90) / CELL_DEG));
        const cols: number[] = [];
        if (halfLonDeg >= 180) {
            for (let c = 0; c < LON_CELLS; c++) {
                cols.push(c);
            }
        } else {
            const col0 = Math.floor((box.lon - halfLonDeg + 180) / CELL_DEG);
            const col1 = Math.floor((box.lon + halfLonDeg + 180) / CELL_DEG);
            for (let c = col0; c <= Math.min(col1, col0 + LON_CELLS - 1); c++) {
                cols.push(((c % LON_CELLS) + LON_CELLS) % LON_CELLS);
            }
        }
        const keys: number[] = [];
        for (let r = row0; r <= row1; r++) {
            for (const c of cols) {
                keys.push(r * LON_CELLS + c);
            }
        }
        return keys;
    }

    /**
     * true if any of the boxes overlaps a name placed
     */
    overlaps(boxes: INameBox[]): boolean {
        return boxes.some(box => this.keysOf(box).some(key => this.cells.get(key)?.some(other => GroundNameUtil.overlaps(box, other.box))));
    }

    /**
     * the names placed that any of the boxes overlaps
     */
    blockers(boxes: INameBox[]): IPlacedEntry[] {
        const found = new Set<IPlacedEntry>();
        for (const box of boxes) {
            for (const key of this.keysOf(box)) {
                this.cells.get(key)?.forEach(other => {
                    if (GroundNameUtil.overlaps(box, other.box)) {
                        found.add(other.entry);
                    }
                });
            }
        }
        return [...found];
    }

    add(entry: IPlacedEntry): void {
        for (const box of entry.placement.boxes) {
            for (const key of this.keysOf(box)) {
                const items = this.cells.get(key);
                if (items) {
                    items.push({ box, entry });
                } else {
                    this.cells.set(key, [{ box, entry }]);
                }
            }
        }
    }

    remove(entry: IPlacedEntry): void {
        for (const box of entry.placement.boxes) {
            for (const key of this.keysOf(box)) {
                const items = this.cells.get(key);
                if (items) {
                    this.cells.set(key, items.filter(item => item.entry !== entry));
                }
            }
        }
    }

}

/**
 * the names of the features of geojson layers lying on the ground, like printed on a globe (see IAreaLabelSymbol)
 * every layer gives candidates, each with the places it could go, the names of all layers are then placed together (see place), so they do not overlap
 * points: beside the point, lines: along a smoothed stretch of the line, polygons: deep inside the largest polygon (see AreaLabelUtil)
 *
 * @author deprojected
 * @since 14.12.2026
 */
export class GroundNameUtil {

    /**
     * the names are drawn into textures at this font size, with this padding around each block, in pixels
     */
    static readonly FONT_PX = 64;
    static readonly PAD_PX = 6;
    /**
     * the largest step of the grid a name lies on, in degrees, so it follows the curvature and the terrain
     */
    static readonly GRID_DEG = 0.5;
    /**
     * space kept free around a name, as a share of the height of its letters
     */
    static readonly MARGIN_SHARE = 0.15;
    /**
     * space between a point and its name, as a share of the height of the letters
     */
    static readonly POINT_GAP_SHARE = 0.4;
    /**
     * how far the middle of a line's name is from the line by default, in letter heights (the name just clear of the line, see IAreaLabelSymbol.offset)
     */
    static readonly LINE_OFFSET_SHARE = 0.75;
    /**
     * a curved name bends no more than this, in degrees along its length
     */
    static readonly LINE_MAX_TURN_DEG = 90;
    /**
     * a curved name bends no tighter than a circle of this radius, as a multiple of the height of its block (so its letters do not crowd on the inner side)
     */
    static readonly LINE_MIN_RADIUS_SHARE = 2;
    /**
     * a line's stretch is smoothed over this many heights of the letters on either side before a name follows it
     */
    static readonly LINE_SMOOTH_SHARE = 1;
    /**
     * the names of polygons of this area or more are placed before the names of all layers (see place), so the names of places fit around them
     * about the size of Germany, Japan or Italy (the largest polygon of a feature counts, Great Britain is a little smaller)
     */
    static readonly MAJOR_AREA_KM2 = 2.5e5;
    /**
     * the letters of a polygon's name get smaller by these shares when every place is taken at the size its area gives (not below AreaLabelUtil.MIN_SIZE_SHARE of the layer's size)
     */
    static readonly AREA_SHRINK_SHARES = [1, 0.8, 0.64];
    /**
     * where along a line a name is tried, as shares of the line's length (the straighter stretches first)
     */
    static readonly LINE_POSITIONS = [0.5, 0.3, 0.7, 0.15, 0.85];
    /**
     * the longest parts of a line tried for its name
     */
    static readonly LINE_MAX_PARTS = 3;
    /**
     * with a coverage, a name is also tried along the whole line, every half of its length, at most this many times per part
     */
    static readonly LINE_MAX_STEPS = 40;
    /**
     * stretches with land under this much more of the name than another come after it (the straighter first among those about equal)
     */
    static readonly LINE_COVER_STEP = 0.1;
    /**
     * where the land is by the elevation raster, as the globe renders it (see TerrainUtil.toSurfaceValue): at or above sea level, the ice of Antarctica and Greenland too
     * the coasts as the terrain shows them, whatever polygon layers there are
     */
    static toLandCoverage(rasterData: IRasterData): TCoverage {
        return (lon, lat) => TerrainUtil.toSurfaceValue(((lon + 540) % 360) - 180, Math.max(-90, Math.min(90, lat)), rasterData) >= GeoUtil.TERRAIN_SEA_LEVEL_VALUE;
    }

    /**
     * true if two boxes overlap, with the larger of their margins between them, across the antimeridian too
     * their widths are compared at their mean latitude
     */
    static overlaps(a: INameBox, b: INameBox): boolean {
        const margin = Math.max(a.marginKm, b.marginKm);
        const dLatKm = Math.abs(a.lat - b.lat) * KM_PER_DEG;
        if (dLatKm >= (a.heightKm + b.heightKm) / 2 + margin) {
            return false;
        }
        const dLon = Math.abs(((((a.lon - b.lon) + 180) % 360) + 360) % 360 - 180);
        const dLonKm = dLon * KM_PER_DEG * Math.cos((a.lat + b.lat) / 2 * DEG_TO_RAD);
        return dLonKm < (a.widthKm + b.widthKm) / 2 + margin;
    }

    /**
     * a name left out is placed when at most this many names are in the way of one of its places, and each of them can move to another of its places
     */
    static readonly NUDGE_MAX_BLOCKERS = 3;

    /**
     * the names of all layers: first the names of large areas (see INameCandidate.major) of all layers, then the other names, the layers in the given order (the more important first), within each the candidates in their order
     * like on a printed map, the names of the large countries go in first, the names of places fit around them
     * every candidate takes the first of its places that does not overlap a name taken before it
     * then the names left out, in the same order, are tried again: where a few names are in the way, and they can move aside to other places of theirs, they move (see nudge)
     * @returns the names shown, per layer
     */
    static place(layers: INameCandidate[][]): IPlacedName[][] {
        const index = new BoxIndex();
        const entries: IPlacedEntry[] = [];
        const left: { layer: number, candidate: INameCandidate }[] = [];
        const placeAll = (major: boolean) => layers.forEach((candidates, layer) => {
            for (const candidate of candidates) {
                if (!!candidate.major !== major) {
                    continue;
                }
                const placement = candidate.placements.find(p => !index.overlaps(p.boxes));
                if (placement) {
                    const entry = { layer, candidate, placement };
                    index.add(entry);
                    entries.push(entry);
                } else {
                    left.push({ layer, candidate });
                }
            }
        });
        placeAll(true);
        placeAll(false);
        for (const { layer, candidate } of left) {
            for (const placement of candidate.placements) {
                const entry = { layer, candidate, placement };
                if (GroundNameUtil.nudge(index, entry)) {
                    entries.push(entry);
                    break;
                }
            }
        }
        const placed: IPlacedName[][] = layers.map(() => []);
        entries.forEach(({ layer, candidate, placement }) => placed[layer].push({ text: candidate.text, heightKm: placement.heightKm, grid: placement.toGrid() }));
        return placed;
    }

    /**
     * place a name, moving the names in its way to other places of theirs, if there are no more than NUDGE_MAX_BLOCKERS, none is kept (see INameCandidate.kept) and each finds a free one
     * the names moved keep their entries (their placement changes), nothing changes if it can not be done
     * @returns true if the name was placed
     */
    private static nudge(index: BoxIndex, entry: IPlacedEntry): boolean {
        const blockers = index.blockers(entry.placement.boxes);
        if (blockers.length > GroundNameUtil.NUDGE_MAX_BLOCKERS || blockers.some(blocker => blocker.candidate.kept)) {
            return false;
        }
        blockers.forEach(blocker => index.remove(blocker));
        index.add(entry);
        const moved: { blocker: IPlacedEntry, from: INamePlacement }[] = [];
        for (const blocker of blockers) {
            const to = blocker.candidate.placements.find(p => p !== blocker.placement && !index.overlaps(p.boxes));
            if (!to) {
                // back as it was
                moved.forEach(({ blocker: m, from }) => {
                    index.remove(m);
                    m.placement = from;
                });
                index.remove(entry);
                blockers.forEach(b => index.add(b));
                return false;
            }
            moved.push({ blocker, from: blocker.placement });
            blocker.placement = to;
            index.add(blocker);
        }
        return true;
    }

    /**
     * a grid along the parallel through lon, lat, centered on it
     */
    static toParallelGrid(lon: number, lat: number, widthKm: number, heightKm: number, minCos = 0.1): INameGrid {
        const widthDeg = widthKm / KM_PER_DEG;
        const heightDeg = heightKm / KM_PER_DEG;
        // a degree of longitude is shorter away from the equator (up to a limit, beyond it names are squeezed rather than wrapped around the pole)
        const lonScale = 1 / Math.max(minCos, Math.cos(lat * DEG_TO_RAD));
        const nx = Math.max(2, Math.ceil(widthDeg * lonScale / GroundNameUtil.GRID_DEG));
        const ny = Math.max(1, Math.ceil(heightDeg / GroundNameUtil.GRID_DEG));
        const lons: number[] = [];
        const lats: number[] = [];
        for (let j = 0; j <= ny; j++) {
            const rowLat = lat + (j / ny - 0.5) * heightDeg;
            for (let i = 0; i <= nx; i++) {
                lons.push(lon + (i / nx - 0.5) * widthDeg * lonScale);
                lats.push(rowLat);
            }
        }
        return { nx, ny, lons, lats };
    }

    /**
     * the size of a text's block on the ground: with the padding (what is drawn) and without it (what takes room)
     */
    static toBlockKm(text: INameText, heightKm: number): { widthKm: number, heightKm: number, innerWidthKm: number, innerHeightKm: number } {
        const kmPerPx = heightKm / GroundNameUtil.FONT_PX;
        const pad = GroundNameUtil.PAD_PX * 2;
        return { widthKm: text.w * kmPerPx, heightKm: text.h * kmPerPx, innerWidthKm: (text.w - pad) * kmPerPx, innerHeightKm: (text.h - pad) * kmPerPx };
    }

    /**
     * the names of polygons, one per text (a name given to several features goes on the largest polygon), the names of larger polygons first
     * each at the places of its polygon in their order (see AreaLabelUtil.toAnchorCandidates), in the size its area gives there (see AreaLabelUtil.toLetterHeight)
     * then, with every place taken, at all places again with smaller letters (see AREA_SHRINK_SHARES), places where the name would get too small are left out
     * @param anchorSets the places per feature, the first the best (see AreaLabelUtil.toAnchorSets)
     * @param options see IAreaCandidateOptions
     */
    static toAreaCandidates(features: IGeoJsonLayerFeature[], anchorSets: IAreaAnchor[][], labelField: string, size: number, measure: TNameMeasure, options: IAreaCandidateOptions = {}): INameCandidate[] {
        const scale = options.scale ?? 1;
        const byName = new Map<string, { name: string, anchors: IAreaAnchor[] }>();
        features.forEach((feature, index) => {
            const anchors = anchorSets[index] ?? [];
            const name = nameOf(feature, labelField);
            if (anchors.length === 0 || name === undefined) {
                return;
            }
            const key = options.everyFeature ? `${index}` : name;
            const previous = byName.get(key);
            if (!previous || anchors[0].areaKm2 > previous.anchors[0].areaKm2) {
                byName.set(key, { name, anchors });
            }
        });
        const min = size * AreaLabelUtil.MIN_SIZE_SHARE * scale - 1e-9;
        // names kept from sweeping far along their parallel keep their width also near the poles
        const minCos = options.maxSweep !== undefined ? 1e-3 : undefined;
        const toLetterHeight = (anchor: IAreaAnchor, aspect: number): number | undefined => {
            if (scale === 1) {
                return AreaLabelUtil.toLetterHeight(anchor, size, aspect);
            }
            const height = AreaLabelUtil.toLetterHeight({ ...anchor, areaKm2: anchor.areaKm2 / (scale * scale), widthKm: anchor.widthKm / scale, waterKm: anchor.waterKm / scale }, size, aspect);
            return height === undefined ? undefined : height * scale;
        };
        const candidates: { candidate: INameCandidate, areaKm2: number }[] = [];
        byName.forEach(({ name, anchors }) => {
            const text = measure('polygon', name);
            if (!text) {
                return;
            }
            const aspect = (text.w - GroundNameUtil.PAD_PX * 2) / GroundNameUtil.FONT_PX;
            const fitted = anchors.map(anchor => ({ anchor, heightKm: toLetterHeight(anchor, aspect) }));
            const placements: INamePlacement[] = [];
            for (const share of GroundNameUtil.AREA_SHRINK_SHARES) {
                for (const { anchor, heightKm: fullKm } of fitted) {
                    if (fullKm === undefined || fullKm * share < min) {
                        continue;
                    }
                    const heightKm = fullKm * share;
                    const block = GroundNameUtil.toBlockKm(text, heightKm);
                    if (options.maxSweep !== undefined && block.widthKm > options.maxSweep * KM_PER_DEG / DEG_TO_RAD * Math.cos(anchor.lat * DEG_TO_RAD)) {
                        continue;
                    }
                    placements.push({
                        heightKm,
                        boxes: [{ lon: anchor.lon, lat: anchor.lat, widthKm: block.innerWidthKm, heightKm: block.innerHeightKm, marginKm: block.innerHeightKm * GroundNameUtil.MARGIN_SHARE }],
                        toGrid: () => GroundNameUtil.toParallelGrid(anchor.lon, anchor.lat, block.widthKm, block.heightKm, minCos),
                    });
                }
            }
            if (placements.length > 0) {
                candidates.push({ candidate: { text, placements, major: anchors[0].areaKm2 >= GroundNameUtil.MAJOR_AREA_KM2, kept: true }, areaKm2: anchors[0].areaKm2 });
            }
        });
        return candidates.sort((a, b) => b.areaKm2 - a.areaKm2).map(({ candidate }) => candidate);
    }

    /**
     * the names of points, one per feature (on the first point of a multipoint), in the order of the rank (i.e. the largest cities first), else of the features
     * each beside its point: right, left, upper right, lower right, upper left, lower left, above, below, the first that is free
     * the box of a name takes in its point, so no other name covers it
     */
    static toPointCandidates(features: IGeoJsonLayerFeature[], labelField: string, size: number, measure: TNameMeasure, rank?: ILabelRank): INameCandidate[] {
        const candidates: INameCandidate[] = [];
        const gap = size * GroundNameUtil.POINT_GAP_SHARE;
        const diagonalGap = gap * Math.SQRT1_2;
        const dot = size * 0.25;
        for (const feature of rank ? byRank(features, f => rankValueOf(f, rank)) : features) {
            const { geometry } = feature;
            const position = geometry.type === 'Point' ? geometry.coordinates : geometry.type === 'MultiPoint' ? geometry.coordinates[0] : undefined;
            const name = nameOf(feature, labelField);
            if (!position || name === undefined) {
                continue;
            }
            const text = measure('point', name);
            if (!text) {
                continue;
            }
            const [lon, lat] = position;
            const block = GroundNameUtil.toBlockKm(text, size);
            const hw = block.innerWidthKm / 2;
            const hh = block.innerHeightKm / 2;
            const cos = Math.max(0.1, Math.cos(lat * DEG_TO_RAD));
            // offsets of the text's center from the point, in km east and north
            const offsets: [number, number][] = [
                [gap + hw, 0],
                [-gap - hw, 0],
                [diagonalGap + hw, diagonalGap + hh],
                [diagonalGap + hw, -diagonalGap - hh],
                [-diagonalGap - hw, diagonalGap + hh],
                [-diagonalGap - hw, -diagonalGap - hh],
                [0, gap + hh],
                [0, -gap - hh],
            ];
            const placements = offsets.map(([dx, dy]): INamePlacement => {
                const textLon = lon + dx / (KM_PER_DEG * cos);
                const textLat = lat + dy / KM_PER_DEG;
                // the text and the point together
                const x0 = Math.min(dx - hw, -dot);
                const x1 = Math.max(dx + hw, dot);
                const y0 = Math.min(dy - hh, -dot);
                const y1 = Math.max(dy + hh, dot);
                return {
                    heightKm: size,
                    boxes: [{
                        lon: lon + (x0 + x1) / 2 / (KM_PER_DEG * cos),
                        lat: lat + (y0 + y1) / 2 / KM_PER_DEG,
                        widthKm: x1 - x0,
                        heightKm: y1 - y0,
                        marginKm: size * GroundNameUtil.MARGIN_SHARE,
                    }],
                    toGrid: () => GroundNameUtil.toParallelGrid(textLon, textLat, block.widthKm, block.heightKm),
                };
            });
            candidates.push({ text, placements });
        }
        return candidates;
    }

    /**
     * the names of lines, one per text (the parts of all features with that name together), in the order of the rank (the best value among the features with the name), else (and among equal ranks) the names of longer lines first
     * each beside its line, above it as the name is read (by offsetShare, see IAreaLabelSymbol.offset), following a smoothed stretch of it, the straighter stretches tried first
     * with a coverage, the stretches with less land under them first (i.e. a circle of latitude named over the sea), and stretches along the whole line
     * stretches too short for the name or bent too much are left out
     * a feature with label positions (labelAt) gets a name at each of them instead, see toFixedLineCandidates
     */
    static toLineCandidates(features: IGeoJsonLayerFeature[], labelField: string, size: number, measure: TNameMeasure, covered?: TCoverage, rank?: ILabelRank, offsetShare = GroundNameUtil.LINE_OFFSET_SHARE): INameCandidate[] {
        const byName = new Map<string, IPathPoint[][]>();
        const rankByName = new Map<string, number>();
        const candidates: { candidate: INameCandidate, lengthKm: number, rankValue?: number }[] = [];
        for (const feature of features) {
            const { geometry } = feature;
            const parts = geometry.type === 'LineString' ? [geometry.coordinates] : geometry.type === 'MultiLineString' ? geometry.coordinates : [];
            const name = nameOf(feature, labelField);
            if (name === undefined) {
                continue;
            }
            if (feature.labelAt) {
                candidates.push(...GroundNameUtil.toFixedLineCandidates(parts.map(toPath).filter(path => path.length >= 2), feature.labelAt, name, size, measure, offsetShare, rank ? rankValueOf(feature, rank) : undefined));
                continue;
            }
            const paths = byName.get(name) ?? [];
            parts.map(toPath).filter(path => path.length >= 2).forEach(path => paths.push(path));
            byName.set(name, paths);
            const value = rank ? rankValueOf(feature, rank) : undefined;
            if (value !== undefined) {
                rankByName.set(name, Math.min(value, rankByName.get(name) ?? Infinity));
            }
        }
        byName.forEach((paths, name) => {
            const text = measure('line', name);
            if (!text || paths.length === 0) {
                return;
            }
            const block = GroundNameUtil.toBlockKm(text, size);
            const sorted = [...paths].sort((a, b) => b[b.length - 1].s - a[a.length - 1].s);
            const placements: INamePlacement[] = [];
            for (const path of sorted.slice(0, GroundNameUtil.LINE_MAX_PARTS)) {
                const total = path[path.length - 1].s;
                if (total < block.widthKm) {
                    continue;
                }
                const stretches: { placement: INamePlacement, turnDeg: number, coverShare: number }[] = [];
                const centers: number[] = [];
                const shares = [...GroundNameUtil.LINE_POSITIONS];
                if (covered) {
                    const step = Math.max(block.widthKm / 2, total / GroundNameUtil.LINE_MAX_STEPS);
                    for (let s = block.widthKm / 2; s <= total - block.widthKm / 2; s += step) {
                        shares.push(s / total);
                    }
                }
                for (const share of shares) {
                    const center = Math.max(block.widthKm / 2, Math.min(total - block.widthKm / 2, total * share));
                    if (centers.some(c => Math.abs(c - center) < block.widthKm / 4)) {
                        continue;
                    }
                    centers.push(center);
                    const stretch = GroundNameUtil.toLineStretch(path, center, block.widthKm, block.heightKm, size, offsetShare, covered);
                    if (stretch) {
                        stretches.push(stretch);
                    }
                }
                const coverRank = (share: number) => Math.round(share / GroundNameUtil.LINE_COVER_STEP);
                stretches.sort((a, b) => coverRank(a.coverShare) - coverRank(b.coverShare) || a.turnDeg - b.turnDeg).forEach(({ placement }) => placements.push(placement));
            }
            if (placements.length > 0) {
                const lengthKm = paths.reduce((sum, path) => sum + path[path.length - 1].s, 0);
                candidates.push({ candidate: { text, placements }, lengthKm, rankValue: rankByName.get(name) });
            }
        });
        return byRank(candidates.sort((a, b) => b.lengthKm - a.lengthKm), c => c.rankValue).map(({ candidate }) => candidate);
    }

    /**
     * a name at each of the given positions, centered at the nearest point of the line's parts, the name's only placement, left out if it is taken or the line is too short there
     * one candidate per position, so a name repeats along a long line (i.e. a parallel named every 90°)
     * an empty list of positions: no name on that feature (i.e. on the ends of a meridian whose name is on its middle part)
     */
    private static toFixedLineCandidates(paths: IPathPoint[][], positions: Position[], name: string, size: number, measure: TNameMeasure, offsetShare: number, rankValue?: number): { candidate: INameCandidate, lengthKm: number, rankValue?: number }[] {
        const text = measure('line', name);
        if (!text || paths.length === 0) {
            return [];
        }
        const block = GroundNameUtil.toBlockKm(text, size);
        const lengthKm = paths.reduce((sum, path) => sum + path[path.length - 1].s, 0);
        const candidates: { candidate: INameCandidate, lengthKm: number, rankValue?: number }[] = [];
        for (const position of positions) {
            const best = GroundNameUtil.toNearest(paths, position);
            const centered = best && toCentered(best.path, best.s);
            const stretch = centered && GroundNameUtil.toLineStretch(centered.path, centered.s, block.widthKm, block.heightKm, size, offsetShare);
            if (stretch) {
                candidates.push({ candidate: { text, placements: [stretch.placement] }, lengthKm, rankValue });
            }
        }
        return candidates;
    }

    /**
     * where the label of a ring is tried, as shares of the ring's length away from the place wanted: next to it with smaller and smaller letters, then farther along the ring
     */
    static readonly RING_NEAR_SHARES = [0, 0.02, -0.02, 0.05, -0.05];
    static readonly RING_FAR_SHARES = [0.12, -0.12, 0.25, -0.25, 0.4, -0.4];
    static readonly RING_SHRINK_SHARES = [1, 0.75, 0.55, 0.4, 0.3, 0.2, 0.14, 0.1];
    /**
     * enough places to find a free one
     */
    static readonly RING_MAX_PLACEMENTS = 8;

    /**
     * a label on a closed line, in place of a part of it (see LineGapUtil), at the place of the ring closest to the one wanted, its letters as large as the bends of the ring allow there
     * placed before the names of all layers and not moved for them, as it is part of what the user placed
     * @param rings the closed lines, the label goes on the closest one
     * @param size the largest height of the letters in km
     */
    static toRingCandidate(rings: Position[][], at: Position, text: INameText, size: number): INameCandidate | undefined {
        const paths = rings.map(toPath).filter(path => path.length >= 2);
        const nearest = GroundNameUtil.toNearest(paths, at);
        if (!nearest) {
            return undefined;
        }
        const { path, s } = toCentered(nearest.path, nearest.s);
        const total = path[path.length - 1].s;
        const collect = (shares: number[]): INamePlacement[] => {
            const placements: INamePlacement[] = [];
            for (const shrink of GroundNameUtil.RING_SHRINK_SHARES) {
                const block = GroundNameUtil.toBlockKm(text, size * shrink);
                for (const share of shares) {
                    const stretch = placements.length < GroundNameUtil.RING_MAX_PLACEMENTS ? GroundNameUtil.toLineStretch(path, s + share * total, block.widthKm, block.heightKm, size * shrink, 0) : undefined;
                    if (stretch) {
                        placements.push(stretch.placement);
                    }
                }
            }
            return placements;
        };
        const placements = [...collect(GroundNameUtil.RING_NEAR_SHARES), ...collect(GroundNameUtil.RING_FAR_SHARES)];
        return placements.length > 0 ? { text, placements, major: true, kept: true } : undefined;
    }

    /**
     * the place on the paths closest to a position, in steps of GRID_DEG
     */
    private static toNearest(paths: IPathPoint[][], [lon, lat]: Position): { path: IPathPoint[], s: number } | undefined {
        // lons compared across the antimeridian
        let best: { path: IPathPoint[], s: number, d: number } | undefined;
        for (const path of paths) {
            const total = path[path.length - 1].s;
            const count = Math.max(1, Math.ceil(total / (GroundNameUtil.GRID_DEG * KM_PER_DEG)), Math.min(64, path.length));
            for (let i = 0; i <= count; i++) {
                const s = total * i / count;
                const [pLon, pLat] = pathAt(path, s);
                const dLon = ((pLon - lon) % 360 + 540) % 360 - 180;
                const d = Math.hypot(dLon * Math.cos(lat * DEG_TO_RAD), pLat - lat);
                if (!best || d < best.d) {
                    best = { path, s, d };
                }
            }
        }
        return best;
    }

    /**
     * a name centered at a distance along a line, following the line smoothed, undefined if the stretch is too short or bends too much
     * @param widthKm length of the name's block along the line
     * @param heightKm height of the name's block
     * @param letterKm height of the letters
     * @param offsetShare how far the name's middle is from the line, in letter heights, to its left as the name is read (negative to its right)
     * @param covered where the land is, to tell how much of the name lies over it (coverShare, the share of its vertices, 0 without)
     */
    static toLineStretch(path: IPathPoint[], center: number, widthKm: number, heightKm: number, letterKm: number, offsetShare: number, covered?: TCoverage): { placement: INamePlacement, turnDeg: number, coverShare: number } | undefined {
        const total = path[path.length - 1].s;
        const smoothKm = letterKm * GroundNameUtil.LINE_SMOOTH_SHARE;
        const ds = Math.min(letterKm / 2, GroundNameUtil.GRID_DEG * KM_PER_DEG);
        const s0 = Math.max(0, center - widthKm / 2 - smoothKm * 2);
        const s1 = Math.min(total, center + widthKm / 2 + smoothKm * 2);
        const count = Math.max(2, Math.ceil((s1 - s0) / ds));
        // a plane around the center, x east, y north, in km
        const [lon0, lat0] = pathAt(path, center);
        const cosRef = Math.max(0.1, Math.cos(lat0 * DEG_TO_RAD));
        const xs: number[] = [];
        const ys: number[] = [];
        for (let i = 0; i <= count; i++) {
            const [lon, lat] = pathAt(path, s0 + (s1 - s0) * i / count);
            xs.push((lon - lon0) * cosRef * KM_PER_DEG);
            ys.push((lat - lat0) * KM_PER_DEG);
        }
        const radius = Math.max(1, Math.round(smoothKm / ((s1 - s0) / count)));
        const smoothed = toPlanarLine(smooth(smooth(xs, radius), radius), smooth(smooth(ys, radius), radius));
        const smoothedTotal = smoothed.cum[smoothed.cum.length - 1];
        if (smoothedTotal < widthKm) {
            return undefined;
        }
        // the center, where it went in the smoothing, moved so the name stays on the stretch
        const centerIndex = (center - s0) / (s1 - s0) * count;
        const i0 = Math.floor(centerIndex);
        const i1 = Math.min(count, i0 + 1);
        const smoothedCenter = smoothed.cum[i0] + (smoothed.cum[i1] - smoothed.cum[i0]) * (centerIndex - i0);
        const a0 = Math.max(0, Math.min(smoothedTotal - widthKm, smoothedCenter - widthKm / 2));

        // stations along the name, their positions and directions
        const step = Math.min(GroundNameUtil.GRID_DEG * KM_PER_DEG, heightKm / 2);
        const nx = Math.max(2, Math.ceil(widthKm / step));
        const delta = Math.min(ds, widthKm / nx) / 2;
        let stations: { x: number, y: number, tx: number, ty: number }[] = [];
        for (let i = 0; i <= nx; i++) {
            const a = a0 + widthKm * i / nx;
            const [x, y] = planarAt(smoothed, a);
            const [xa, ya] = planarAt(smoothed, Math.max(0, a - delta));
            const [xb, yb] = planarAt(smoothed, Math.min(smoothedTotal, a + delta));
            const length = Math.hypot(xb - xa, yb - ya) || 1;
            stations.push({ x, y, tx: (xb - xa) / length, ty: (yb - ya) / length });
        }
        // read from west to east
        if (stations[nx].x < stations[0].x) {
            stations = stations.reverse().map(({ x, y, tx, ty }) => ({ x, y, tx: -tx, ty: -ty }));
        }
        let turn = 0;
        const minRadius = heightKm * GroundNameUtil.LINE_MIN_RADIUS_SHARE;
        for (let i = 1; i <= nx; i++) {
            const a = stations[i - 1];
            const b = stations[i];
            const angle = Math.abs(Math.atan2(a.tx * b.ty - a.ty * b.tx, a.tx * b.tx + a.ty * b.ty));
            if (angle > 0 && widthKm / nx / angle < minRadius) {
                return undefined;
            }
            turn += angle;
        }
        const turnDeg = turn / DEG_TO_RAD;
        if (turnDeg > GroundNameUtil.LINE_MAX_TURN_DEG) {
            return undefined;
        }

        // the block's middle beside the line, to its left as it is read (above it, going east), or on it
        const offset = letterKm * offsetShare;
        const ny = Math.max(1, Math.ceil(heightKm / (GroundNameUtil.GRID_DEG * KM_PER_DEG)));
        const xsGrid: number[] = [];
        const ysGrid: number[] = [];
        for (let j = 0; j <= ny; j++) {
            const d = offset + (j / ny - 0.5) * heightKm;
            for (const { x, y, tx, ty } of stations) {
                xsGrid.push(x - ty * d);
                ysGrid.push(y + tx * d);
            }
        }
        const toLon = (x: number) => lon0 + x / (cosRef * KM_PER_DEG);
        const toLat = (y: number) => lat0 + y / KM_PER_DEG;

        // the boxes of pieces about as long as the block is high
        const boxes: INameBox[] = [];
        const perPiece = Math.max(1, Math.round(heightKm / (widthKm / nx)));
        for (let i = 0; i < nx; i += perPiece) {
            let x0 = Infinity;
            let x1 = -Infinity;
            let y0 = Infinity;
            let y1 = -Infinity;
            for (const row of [0, ny]) {
                for (let k = i; k <= Math.min(nx, i + perPiece); k++) {
                    const index = row * (nx + 1) + k;
                    x0 = Math.min(x0, xsGrid[index]);
                    x1 = Math.max(x1, xsGrid[index]);
                    y0 = Math.min(y0, ysGrid[index]);
                    y1 = Math.max(y1, ysGrid[index]);
                }
            }
            boxes.push({ lon: toLon((x0 + x1) / 2), lat: toLat((y0 + y1) / 2), widthKm: x1 - x0, heightKm: y1 - y0, marginKm: letterKm * GroundNameUtil.MARGIN_SHARE });
        }
        return {
            placement: {
                heightKm: letterKm,
                boxes,
                toGrid: () => ({ nx, ny, lons: xsGrid.map(toLon), lats: ysGrid.map(toLat) }),
            },
            turnDeg,
            coverShare: covered ? xsGrid.filter((x, i) => covered(toLon(x), toLat(ysGrid[i]))).length / xsGrid.length : 0,
        };
    }

}

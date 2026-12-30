import { Position } from "geojson";
import { IGeoJsonLayerFeature } from "../components/types/IGeoJsonLayer";
import { GeoJsonLayerGeometryUtil } from "./GeoJsonLayerGeometryUtil";

/**
 * kilometers per degree of latitude (and of longitude at the equator), on the sphere of 6371 km all ground measures use (see GreatCircleUtil.EARTH_RADIUS_KM)
 */
const KM_PER_DEG = 111.195;
const DEG_TO_RAD = Math.PI / 180;

/**
 * a point in a plane, x scaled by the cosine of a reference latitude, so distances are about even in both directions
 */
type TPlanar = [number, number];

/**
 * where the name of a polygon feature goes
 */
export interface IAreaAnchor {
    /**
     * degrees, lon -180..180
     */
    lon: number;
    lat: number;
    /**
     * area of the feature's largest polygon, the letters are sized by it
     */
    areaKm2: number;
    /**
     * width of the polygon along the parallel through the anchor, a name may not reach far past it into a neighbor
     */
    widthKm: number;
    /**
     * room in the water beside the polygon along the parallel, both sides together: a name may reach into the sea up to the next coast (see AreaLabelUtil.toAnchors)
     */
    waterKm: number;
    /**
     * where the polygon begins and ends along the parallel, degrees, unwrapped like its ring (west of east)
     */
    westLon: number;
    eastLon: number;
}

/**
 * signed area of a ring (positive counterclockwise)
 */
const ringArea = (ring: TPlanar[]): number => {
    let sum = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        sum += (ring[j][0] - ring[i][0]) * (ring[j][1] + ring[i][1]);
    }
    return sum / 2;
};

/**
 * squared distance from a point to a segment
 */
const segmentDistanceSq = (px: number, py: number, a: TPlanar, b: TPlanar): number => {
    let x = a[0];
    let y = a[1];
    let dx = b[0] - x;
    let dy = b[1] - y;
    if (dx !== 0 || dy !== 0) {
        const t = ((px - x) * dx + (py - y) * dy) / (dx * dx + dy * dy);
        if (t > 1) {
            x = b[0];
            y = b[1];
        } else if (t > 0) {
            x += dx * t;
            y += dy * t;
        }
    }
    dx = px - x;
    dy = py - y;
    return dx * dx + dy * dy;
};

/**
 * distance from a point to the polygon's outline, negative outside (even-odd, so holes count as outside)
 */
const pointToPolygonDistance = (x: number, y: number, rings: TPlanar[][]): number => {
    let inside = false;
    let minDistSq = Infinity;
    for (const ring of rings) {
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
            const a = ring[i];
            const b = ring[j];
            if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) {
                inside = !inside;
            }
            minDistSq = Math.min(minDistSq, segmentDistanceSq(x, y, a, b));
        }
    }
    return (inside ? 1 : -1) * Math.sqrt(minDistSq);
};

interface ICell {
    x: number;
    y: number;
    /**
     * half the cell's size
     */
    h: number;
    /**
     * distance from the cell's center to the outline
     */
    d: number;
    /**
     * the largest distance a point in the cell can have
     */
    max: number;
}

const toCell = (x: number, y: number, h: number, rings: TPlanar[][]): ICell => {
    const d = pointToPolygonDistance(x, y, rings);
    return { x, y, h, d, max: d + h * Math.SQRT2 };
};

/**
 * the span of the polygon along a horizontal line through a point: between the outline's crossings that contain the point
 */
const spanOf = (x: number, y: number, rings: TPlanar[][]): [number, number] | undefined => {
    const crossings: number[] = [];
    for (const ring of rings) {
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
            const a = ring[i];
            const b = ring[j];
            if ((a[1] > y) !== (b[1] > y)) {
                crossings.push(a[0] + (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]));
            }
        }
    }
    crossings.sort((a, b) => a - b);
    for (let i = 0; i + 1 < crossings.length; i += 2) {
        if (crossings[i] <= x && x <= crossings[i + 1]) {
            return [crossings[i], crossings[i + 1]];
        }
    }
    return undefined;
};

/**
 * true for a longitude on the antimeridian, where datasets cut polygons (not a coast)
 */
const isOnAntimeridian = (lon: number): boolean => Math.abs(Math.abs(lon) - 180) < 1e-9;

/**
 * the longitudes where the outlines of all polygons cross a parallel, -180..180, without the cuts along the antimeridian
 */
const crossingsAt = (features: IGeoJsonLayerFeature[], lat: number): number[] => {
    const crossings: number[] = [];
    features.forEach(({ geometry }) => {
        const polygons: Position[][][] = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.type === 'MultiPolygon' ? geometry.coordinates : [];
        polygons.forEach(rings => {
            for (const ring of rings) {
                for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
                    const a = ring[i];
                    const b = ring[j];
                    if ((a[1] > lat) !== (b[1] > lat) && !(isOnAntimeridian(a[0]) && isOnAntimeridian(b[0])) && Math.abs(b[0] - a[0]) <= 180) {
                        crossings.push(a[0] + (b[0] - a[0]) * (lat - a[1]) / (b[1] - a[1]));
                    }
                }
            }
        });
    });
    return crossings;
};

/**
 * the names of polygon features lying on the ground (see IAreaLabelSymbol): where each goes and how large its letters are
 *
 * @author deprojected
 * @since 13.12.2026
 */
export class AreaLabelUtil {

    /**
     * the smallest letters as a share of the largest (the symbol's size), names that would need smaller ones are left out
     */
    static readonly MIN_SIZE_SHARE = 0.25;
    /**
     * polygons of this area or more get letters of the full size, smaller ones letters by the square root of their area (so by their width)
     */
    static readonly FULL_SIZE_AREA_KM2 = 4e6;
    /**
     * how wide a name may be, as a share of its polygon's width along the name (1: no farther than the polygon, except into the water, see WATER_REACH_SHARE)
     */
    static readonly FIT_SHARE = 1.0;
    /**
     * how far a name may reach into the water on either side of its polygon, as a share of the polygon's width (up to the next coast)
     */
    static readonly WATER_REACH_SHARE = 1;
    /**
     * a polygon's outline closer than this to another's counts as their shared border (no water between them), in degrees
     */
    static readonly BORDER_TOLERANCE_DEG = 0.1;
    /**
     * a name moves from the point deepest inside its polygon along the parallel towards the middle of the polygon's width, so it is balanced horizontally
     * as far as it keeps this share of the room the deepest point has to the outline, tried in this many steps from the middle back
     */
    static readonly BALANCE_KEEP_SHARE = 0.5;
    static readonly BALANCE_STEPS = 8;

    /**
     * the point inside a polygon farthest from its outline (its pole of inaccessibility, the "polylabel" method of mapbox), with that distance
     * the plane is searched in cells, splitting those that may hold a point farther in than the best found, until no cell may be better by more than the precision
     */
    static polylabel(rings: TPlanar[][], precision: number): { x: number, y: number, distance: number } {
        const outer = rings[0];
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (const [x, y] of outer) {
            minX = Math.min(minX, x);
            minY = Math.min(minY, y);
            maxX = Math.max(maxX, x);
            maxY = Math.max(maxY, y);
        }
        const width = maxX - minX;
        const height = maxY - minY;
        const cellSize = Math.min(width, height);
        if (cellSize === 0) {
            return { x: minX, y: minY, distance: 0 };
        }

        // the centroid of the outer ring as a first guess, else the center of the bounds
        let best = toCell(minX + width / 2, minY + height / 2, 0, rings);
        let cx = 0;
        let cy = 0;
        let area3 = 0;
        for (let i = 0, j = outer.length - 1; i < outer.length; j = i++) {
            const a = outer[i];
            const b = outer[j];
            const f = a[0] * b[1] - b[0] * a[1];
            cx += (a[0] + b[0]) * f;
            cy += (a[1] + b[1]) * f;
            area3 += f * 3;
        }
        if (area3 !== 0) {
            const centroid = toCell(cx / area3, cy / area3, 0, rings);
            if (centroid.d > best.d) {
                best = centroid;
            }
        }

        const queue: ICell[] = [];
        const h = cellSize / 2;
        for (let x = minX; x < maxX; x += cellSize) {
            for (let y = minY; y < maxY; y += cellSize) {
                queue.push(toCell(x + h, y + h, h, rings));
            }
        }
        while (queue.length > 0) {
            // the cell that may hold the farthest point first
            let index = 0;
            for (let i = 1; i < queue.length; i++) {
                if (queue[i].max > queue[index].max) {
                    index = i;
                }
            }
            const cell = queue[index];
            queue[index] = queue[queue.length - 1];
            queue.pop();
            if (cell.d > best.d) {
                best = cell;
            }
            if (cell.max - best.d <= precision) {
                continue;
            }
            const half = cell.h / 2;
            queue.push(
                toCell(cell.x - half, cell.y - half, half, rings),
                toCell(cell.x + half, cell.y - half, half, rings),
                toCell(cell.x - half, cell.y + half, half, rings),
                toCell(cell.x + half, cell.y + half, half, rings),
            );
        }
        return { x: best.x, y: best.y, distance: best.d };
    }

    /**
     * other places a name may go when the deepest is taken (see toAnchorSets): points this far inside, as a share of the deepest point's room to the outline
     * at most ALTERNATIVE_COUNT places in all (the deepest among them), at least ALTERNATIVE_SPACING_SHARE of the deepest point's room apart, searched on a grid of ALTERNATIVE_GRID cells along the longer side
     * they are not balanced (see BALANCE_KEEP_SHARE), that would draw them together
     */
    static readonly ALTERNATIVE_KEEP_SHARE = 0.3;
    static readonly ALTERNATIVE_COUNT = 10;
    static readonly ALTERNATIVE_GRID = 16;
    static readonly ALTERNATIVE_SPACING_SHARE = 0.5;

    /**
     * the largest polygon of a feature in a plane (see TPlanar), undefined for a feature that is not a polygon
     * the rings are unwrapped across the antimeridian (see GeoJsonLayerGeometryUtil.toRing), so Russia's or Fiji's polygons stay whole
     */
    private static toLargestPolygon(feature: IGeoJsonLayerFeature): { planar: TPlanar[][], areaKm2: number, cosRef: number } | undefined {
        const { geometry } = feature;
        const polygons: Position[][][] = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.type === 'MultiPolygon' ? geometry.coordinates : [];
        let largest: { planar: TPlanar[][], areaKm2: number, cosRef: number } | undefined;
        for (const polygon of polygons) {
            if (polygon.length === 0) {
                continue;
            }
            const outer = GeoJsonLayerGeometryUtil.toRing(polygon[0]).ring;
            if (outer.length < 3) {
                continue;
            }
            const refLon = outer.reduce((sum, [lon]) => sum + lon, 0) / outer.length;
            const rings = [outer, ...polygon.slice(1).map(ring => GeoJsonLayerGeometryUtil.toRing(ring, refLon).ring).filter(ring => ring.length >= 3)];
            const lats = outer.map(([, lat]) => lat);
            // the plane shrinks longitudes as the middle latitude does, so small polygons near a pole (i.e. the squares of the mgrs grid) keep their area
            const cosRef = Math.max(1e-3, Math.cos((Math.min(...lats) + Math.max(...lats)) / 2 * DEG_TO_RAD));
            const planar = rings.map(ring => ring.map(([lon, lat]): TPlanar => [lon * cosRef, lat]));
            const areaKm2 = Math.abs(planar.reduce((sum, ring) => sum + ringArea(ring) * (ring === planar[0] ? 1 : -1), 0)) * KM_PER_DEG * KM_PER_DEG;
            if (!largest || areaKm2 > largest.areaKm2) {
                largest = { planar, areaKm2, cosRef };
            }
        }
        return largest;
    }

    /**
     * the anchor of a point inside a polygon, moved along the parallel towards the middle of the polygon's width there, as far as the name keeps enough room above and below
     * @param distance the point's room to the outline, undefined to keep the point where it is
     */
    private static toBalancedAnchor(planar: TPlanar[][], cosRef: number, areaKm2: number, px: number, y: number, distance?: number): IAreaAnchor {
        const span = spanOf(px, y, planar) ?? [px, px];
        const middle = (span[0] + span[1]) / 2;
        let x = px;
        for (let step = 0; distance !== undefined && step < AreaLabelUtil.BALANCE_STEPS; step++) {
            const candidate = middle + (px - middle) * step / AreaLabelUtil.BALANCE_STEPS;
            if (pointToPolygonDistance(candidate, y, planar) >= distance * AreaLabelUtil.BALANCE_KEEP_SHARE) {
                x = candidate;
                break;
            }
        }
        const lon = x / cosRef;
        const westLon = span[0] / cosRef;
        const eastLon = span[1] / cosRef;
        const widthKm = (eastLon - westLon) * Math.cos(y * DEG_TO_RAD) * KM_PER_DEG;
        return { lon: ((((lon + 180) % 360) + 360) % 360) - 180, lat: y, areaKm2, widthKm, waterKm: 0, westLon, eastLon };
    }

    /**
     * the places the name of a feature may go, the best first: deep inside its largest polygon (see toAnchor), then other points well inside it, spread apart, the deeper first
     * empty for a feature that is not a polygon
     */
    static toAnchorCandidates(feature: IGeoJsonLayerFeature): IAreaAnchor[] {
        const largest = AreaLabelUtil.toLargestPolygon(feature);
        if (!largest) {
            return [];
        }
        const { planar, areaKm2, cosRef } = largest;
        const outer = planar[0];
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (const [x, y] of outer) {
            minX = Math.min(minX, x);
            minY = Math.min(minY, y);
            maxX = Math.max(maxX, x);
            maxY = Math.max(maxY, y);
        }
        const precision = Math.max(0.01, (maxY - minY) / 100);
        const deepest = AreaLabelUtil.polylabel(planar, precision);
        const anchors = [AreaLabelUtil.toBalancedAnchor(planar, cosRef, areaKm2, deepest.x, deepest.y, deepest.distance)];
        if (deepest.distance <= 0 || AreaLabelUtil.ALTERNATIVE_COUNT <= 1) {
            return anchors;
        }
        // points on a grid, deep enough inside, the deeper first
        const step = Math.max(maxX - minX, maxY - minY) / AreaLabelUtil.ALTERNATIVE_GRID;
        const points: { x: number, y: number, d: number }[] = [];
        for (let x = minX + step / 2; x < maxX; x += step) {
            for (let y = minY + step / 2; y < maxY; y += step) {
                const d = pointToPolygonDistance(x, y, planar);
                if (d >= deepest.distance * AreaLabelUtil.ALTERNATIVE_KEEP_SHARE) {
                    points.push({ x, y, d });
                }
            }
        }
        points.sort((a, b) => b.d - a.d);
        const taken: TPlanar[] = [[deepest.x, deepest.y]];
        for (const { x, y } of points) {
            if (taken.length >= AreaLabelUtil.ALTERNATIVE_COUNT) {
                break;
            }
            if (taken.every(([tx, ty]) => Math.hypot(x - tx, y - ty) >= deepest.distance * AreaLabelUtil.ALTERNATIVE_SPACING_SHARE)) {
                taken.push([x, y]);
                anchors.push(AreaLabelUtil.toBalancedAnchor(planar, cosRef, areaKm2, x, y));
            }
        }
        return anchors;
    }

    /**
     * where the name of a feature goes: deep inside its largest polygon, undefined for a feature that is not a polygon
     * the rings are unwrapped across the antimeridian (see GeoJsonLayerGeometryUtil.toRing), so Russia's or Fiji's polygons stay whole
     */
    static toAnchor(feature: IGeoJsonLayerFeature): IAreaAnchor | undefined {
        const largest = AreaLabelUtil.toLargestPolygon(feature);
        if (!largest) {
            return undefined;
        }
        const { planar, areaKm2, cosRef } = largest;
        const lats = planar[0].map(([, lat]) => lat);
        const precision = Math.max(0.01, (Math.max(...lats) - Math.min(...lats)) / 100);
        const deepest = AreaLabelUtil.polylabel(planar, precision);
        return AreaLabelUtil.toBalancedAnchor(planar, cosRef, areaKm2, deepest.x, deepest.y, deepest.distance);
    }

    /**
     * an anchor with the room in the water beside its polygon (see IAreaAnchor.waterKm)
     * along the parallel through the anchor, beyond each end of the polygon: the way to the next outline crossing that parallel (of any feature, the polygon itself across a bay too)
     * none where another polygon's outline is at the end (a shared border), at most WATER_REACH_SHARE of the polygon's width
     */
    static withWater(anchor: IAreaAnchor, features: IGeoJsonLayerFeature[]): IAreaAnchor {
        if (anchor.widthKm <= 0) {
            return anchor;
        }
        // the polygon's own two crossings at its ends are left out, by their distance
        const crossings = crossingsAt(features, anchor.lat);
        const spanDeg = anchor.eastLon - anchor.westLon;
        const capDeg = spanDeg * AreaLabelUtil.WATER_REACH_SHARE;
        const tolerance = AreaLabelUtil.BORDER_TOLERANCE_DEG;
        /**
         * way from an end of the polygon to the nearest crossing in one direction (1 east, -1 west), degrees around the globe
         */
        const reach = (endLon: number, direction: 1 | -1): number => {
            let nearest = Infinity;
            let own = false;
            for (const c of crossings) {
                const d = (((direction * (c - endLon)) % 360) + 360) % 360;
                if (d < 1e-6 || d > 360 - 1e-6) {
                    // the end itself, once
                    if (!own) {
                        own = true;
                        continue;
                    }
                    return 0;
                }
                nearest = Math.min(nearest, d);
            }
            return nearest <= tolerance ? 0 : Math.min(nearest, capDeg);
        };
        const waterDeg = reach(anchor.westLon, -1) + reach(anchor.eastLon, 1);
        return { ...anchor, waterKm: waterDeg * Math.cos(anchor.lat * DEG_TO_RAD) * KM_PER_DEG };
    }

    /**
     * the anchors of all features (see toAnchor), with the room in the water beside each polygon (see withWater)
     */
    static toAnchors(features: IGeoJsonLayerFeature[]): (IAreaAnchor | undefined)[] {
        return features.map(feature => {
            const anchor = AreaLabelUtil.toAnchor(feature);
            return anchor ? AreaLabelUtil.withWater(anchor, features) : undefined;
        });
    }

    /**
     * the places the names of all features may go (see toAnchorCandidates), with the room in the water beside each (see withWater), empty for features that are not polygons
     */
    static toAnchorSets(features: IGeoJsonLayerFeature[]): IAreaAnchor[][] {
        return features.map(feature => AreaLabelUtil.toAnchorCandidates(feature).map(anchor => AreaLabelUtil.withWater(anchor, features)));
    }

    /**
     * names longer than this are wrapped (at spaces)
     */
    static readonly MAX_LINE_CHARS = 14;

    /**
     * a name in capitals, wrapped at spaces into as few lines of at most MAX_LINE_CHARS as it can be (a single word longer than that stays whole), the lines as even as they can be
     */
    static toLines(name: string): string[] {
        const words = name.trim().toUpperCase().split(/\s+/).filter(word => word.length > 0);
        if (words.length === 0) {
            return [];
        }
        const text = words.join(' ');
        if (text.length <= AreaLabelUtil.MAX_LINE_CHARS) {
            return [text];
        }
        // the fewest lines that can hold it, then the split into that many lines with the shortest longest line
        const minLines = Math.ceil(text.length / AreaLabelUtil.MAX_LINE_CHARS);
        for (let count = minLines; count <= words.length; count++) {
            let best: string[] | undefined;
            const split = (start: number, left: number, lines: string[]) => {
                if (left === 1) {
                    const candidate = [...lines, words.slice(start).join(' ')];
                    const longest = Math.max(...candidate.map(line => line.length));
                    if (!best || longest < Math.max(...best.map(line => line.length))) {
                        best = candidate;
                    }
                    return;
                }
                for (let end = start + 1; end <= words.length - left + 1; end++) {
                    split(end, left - 1, [...lines, words.slice(start, end).join(' ')]);
                }
            };
            split(0, count, []);
            if (best && Math.max(...best.map(line => line.length)) <= AreaLabelUtil.MAX_LINE_CHARS) {
                return best;
            }
        }
        return words;
    }

    /**
     * height of a name's letters on the ground in km, by the area of its polygon, made smaller to fit its polygon's width, undefined if it would get too small to read
     * @param size the height of the largest names (see IAreaLabelSymbol)
     * @param aspect width of the name per height of its letters
     */
    static toLetterHeight(anchor: IAreaAnchor, size: number, aspect: number): number | undefined {
        const min = size * AreaLabelUtil.MIN_SIZE_SHARE;
        const byArea = Math.max(min, Math.min(size, size * Math.sqrt(anchor.areaKm2 / AreaLabelUtil.FULL_SIZE_AREA_KM2)));
        const byWidth = aspect > 0 ? (anchor.widthKm * AreaLabelUtil.FIT_SHARE + anchor.waterKm) / aspect : byArea;
        const height = Math.min(byArea, byWidth);
        return height >= min - 1e-9 ? height : undefined;
    }

}

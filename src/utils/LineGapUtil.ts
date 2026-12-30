import { IGeoJsonLayerGeometry } from "./GeoJsonLayerGeometryUtil";
import { TLonLat } from "./GreatCircleUtil";
import { IPlacedName } from "./GroundNameUtil";

type TLineData = IGeoJsonLayerGeometry['lines'];

/**
 * kilometers per degree, on the sphere of 6371 km, see AreaLabelUtil
 */
const KM_PER_DEG = 111.195;
const DEG_TO_RAD = Math.PI / 180;

/**
 * lon difference b - a, wrapped to -180..180
 */
const wrapLon = (d: number): number => ((d % 360) + 540) % 360 - 180;

/**
 * the outline of a name's block in a plane around its middle (x east, y north, in degrees of latitude), lengthened at both ends
 */
interface IGap {
    lon0: number;
    lat0: number;
    cos: number;
    xs: number[];
    ys: number[];
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
}

/**
 * size of the cells gaps are looked up in, in degrees
 */
const CELL_DEG = 5;

/**
 * steps to find where a segment enters or leaves a gap
 */
const BISECTIONS = 10;

/**
 * gaps in lines under their names: a line or polygon outline is not drawn where one of its layer's names lies on it (i.e. a country's name reaching over its coast), so the name reads clear of it
 *
 * @author deprojected
 * @since 14.12.2026
 */
export class LineGapUtil {

    /**
     * how far a gap reaches past either end of its name, as a share of the height of the letters
     */
    static readonly END_SHARE = 0.3;

    static toGap(name: IPlacedName): IGap {
        const { nx, ny, lons, lats } = name.grid;
        const mid = Math.floor(ny / 2) * (nx + 1) + Math.floor(nx / 2);
        const lon0 = lons[mid];
        const lat0 = lats[mid];
        // as the grid lies on the ground (also where it is squeezed near a pole, see GroundNameUtil.toParallelGrid)
        const cos = Math.max(1e-3, Math.cos(lat0 * DEG_TO_RAD));
        const toX = (lon: number) => wrapLon(lon - lon0) * cos;
        // the rows' ends pushed outwards along the rows
        const ext = name.heightKm * LineGapUtil.END_SHARE / KM_PER_DEG;
        const rowEnd = (row: number, end: 'start' | 'end'): [number, number] => {
            const [i, j] = end === 'start' ? [0, 1] : [nx, nx - 1];
            const x = toX(lons[row * (nx + 1) + i]);
            const y = lats[row * (nx + 1) + i] - lat0;
            const dx = x - toX(lons[row * (nx + 1) + j]);
            const dy = y - (lats[row * (nx + 1) + j] - lat0);
            const length = Math.hypot(dx, dy) || 1;
            return [x + dx / length * ext, y + dy / length * ext];
        };
        const xs: number[] = [];
        const ys: number[] = [];
        const push = ([x, y]: [number, number]) => {
            xs.push(x);
            ys.push(y);
        };
        push(rowEnd(0, 'start'));
        for (let i = 0; i <= nx; i++) {
            push([toX(lons[i]), lats[i] - lat0]);
        }
        push(rowEnd(0, 'end'));
        push(rowEnd(ny, 'end'));
        for (let i = nx; i >= 0; i--) {
            push([toX(lons[ny * (nx + 1) + i]), lats[ny * (nx + 1) + i] - lat0]);
        }
        push(rowEnd(ny, 'start'));
        return { lon0, lat0, cos, xs, ys, minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
    }

    /**
     * true if the position is inside the gap (even-odd)
     */
    static isInside(gap: IGap, lon: number, lat: number): boolean {
        const x = wrapLon(lon - gap.lon0) * gap.cos;
        const y = lat - gap.lat0;
        if (x < gap.minX || x > gap.maxX || y < gap.minY || y > gap.maxY) {
            return false;
        }
        const { xs, ys } = gap;
        let inside = false;
        for (let i = 0, j = xs.length - 1; i < xs.length; j = i++) {
            if ((ys[i] > y) !== (ys[j] > y) && x < (xs[j] - xs[i]) * (y - ys[i]) / (ys[j] - ys[i]) + xs[i]) {
                inside = !inside;
            }
        }
        return inside;
    }

    /**
     * a line in one piece with the parts under the names left out, the pieces that remain, as cut does for the lines of layers
     * the line itself where no name is on it
     */
    static cutPath(path: TLonLat[], names: IPlacedName[] | undefined): TLonLat[][] {
        const gaps = (names ?? []).map(name => ({ gap: LineGapUtil.toGap(name), stepDeg: name.heightKm / 2 / KM_PER_DEG }));
        const pieces: TLonLat[][] = [];
        let piece: TLonLat[] = path.slice(0, 1);
        const isInside = ([lon, lat]: TLonLat) => gaps.some(({ gap }) => LineGapUtil.isInside(gap, lon, lat));
        let inside = path.length > 0 && isInside(path[0]);
        if (inside) {
            piece = [];
        }
        for (let i = 1; i < path.length; i++) {
            const [a, b] = [path[i - 1], path[i]];
            const dLon = wrapLon(b[0] - a[0]);
            const dLat = b[1] - a[1];
            const at = (f: number): TLonLat => f === 1 ? b : [wrapLon(a[0] + dLon * f), a[1] + dLat * f];
            // steps short enough not to pass over a name, where one is near
            const length = Math.hypot(dLon * Math.cos(a[1] * DEG_TO_RAD), dLat);
            const steps = gaps.reduce((most, { gap, stepDeg }) => {
                const reach = length + Math.hypot(Math.max(-gap.minX, gap.maxX), Math.max(-gap.minY, gap.maxY));
                const near = Math.abs(a[1] - gap.lat0) <= reach && Math.abs(wrapLon(a[0] - gap.lon0)) * gap.cos <= reach;
                return near ? Math.max(most, Math.ceil(length / stepDeg)) : most;
            }, 1);
            for (let k = 1; k <= steps; k++) {
                const next = isInside(at(k / steps));
                if (next !== inside) {
                    let [lo, hi] = [(k - 1) / steps, k / steps];
                    for (let n = 0; n < BISECTIONS; n++) {
                        const f = (lo + hi) / 2;
                        if (isInside(at(f)) === inside) {
                            lo = f;
                        } else {
                            hi = f;
                        }
                    }
                    piece.push(at((lo + hi) / 2));
                    if (next) {
                        pieces.push(piece);
                        piece = [];
                    }
                    inside = next;
                }
            }
            if (!inside) {
                piece.push(b);
            }
        }
        pieces.push(piece);
        return pieces.filter(({ length }) => length >= 2);
    }

    /**
     * the segments of the lines or outlines (pairs of vertices) with the parts under the names left out, segments partly under a name shortened to where it starts
     * the lines as they are without names
     */
    static cut(lines: TLineData, names: IPlacedName[] | undefined): TLineData {
        if (!names || names.length === 0) {
            return lines;
        }
        const gaps = names.map(LineGapUtil.toGap);
        // the gaps by the cells their boxes touch
        const cells = new Map<number, IGap[]>();
        const cellKey = (cx: number, cy: number) => (((cx % 72) + 72) % 72) * 1000 + cy;
        for (const gap of gaps) {
            const lonSpan = Math.max(Math.abs(gap.minX), Math.abs(gap.maxX)) / gap.cos;
            const cx0 = Math.floor((gap.lon0 - lonSpan) / CELL_DEG);
            const cx1 = Math.floor((gap.lon0 + lonSpan) / CELL_DEG);
            const cy0 = Math.floor((gap.lat0 + gap.minY + 90) / CELL_DEG);
            const cy1 = Math.floor((gap.lat0 + gap.maxY + 90) / CELL_DEG);
            for (let cx = cx0; cx <= cx1; cx++) {
                for (let cy = cy0; cy <= cy1; cy++) {
                    const key = cellKey(cx, cy);
                    const list = cells.get(key) ?? [];
                    list.push(gap);
                    cells.set(key, list);
                }
            }
        }
        const isInside = (lon: number, lat: number): boolean => {
            const list = cells.get(cellKey(Math.floor(lon / CELL_DEG), Math.floor((lat + 90) / CELL_DEG)));
            return !!list && list.some(gap => LineGapUtil.isInside(gap, lon, lat));
        };

        const lons: number[] = [];
        const lats: number[] = [];
        const values: number[] = [];
        const features: number[] = [];
        const outlines: number[] = [];
        const push = (i: number, f: number, j: number) => {
            // f: share of the way from vertex i to vertex j
            const dLon = wrapLon(lines.lons[j] - lines.lons[i]);
            lons.push(wrapLon(lines.lons[i] + dLon * f));
            lats.push(lines.lats[i] + (lines.lats[j] - lines.lats[i]) * f);
            values.push(lines.values[i] + (lines.values[j] - lines.values[i]) * f);
            features.push(lines.features[i]);
            outlines.push(lines.outlines[i]);
        };
        // share along a segment where it crosses the edge of a gap, between an outside (f = 0 side) and an inside position
        const toEdge = (a: number, b: number, aInside: boolean): number => {
            let lo = 0;
            let hi = 1;
            for (let k = 0; k < BISECTIONS; k++) {
                const f = (lo + hi) / 2;
                const dLon = wrapLon(lines.lons[b] - lines.lons[a]);
                const inside = isInside(lines.lons[a] + dLon * f, lines.lats[a] + (lines.lats[b] - lines.lats[a]) * f);
                if (inside === aInside) {
                    lo = f;
                } else {
                    hi = f;
                }
            }
            return (lo + hi) / 2;
        };
        for (let a = 0; a + 1 < lines.lons.length; a += 2) {
            const b = a + 1;
            const aInside = isInside(lines.lons[a], lines.lats[a]);
            const bInside = isInside(lines.lons[b], lines.lats[b]);
            if (!aInside && !bInside) {
                push(a, 0, b);
                push(a, 1, b);
            } else if (!aInside) {
                push(a, 0, b);
                push(a, toEdge(a, b, false), b);
            } else if (!bInside) {
                push(a, 1 - toEdge(b, a, false), b);
                push(a, 1, b);
            }
        }
        return {
            lons: Float64Array.from(lons),
            lats: Float64Array.from(lats),
            values: Float32Array.from(values),
            features: Uint32Array.from(features),
            outlines: Uint8Array.from(outlines),
        };
    }

}

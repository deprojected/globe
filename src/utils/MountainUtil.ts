import { IGroundPrintLook } from "../components/types/ISymbology";
import { AssetUtil } from "./AssetUtil";
import { GeoUtil } from "./GeoUtil";
import { GreatCircleUtil } from "./GreatCircleUtil";
import { TGroundPrintContext } from "./GroundPrintUtil";
import { JsonLoader } from "./JsonLoader";

/**
 * longitude, latitude and how many meters the ground rises around there (see scripts/build-mountains.mjs)
 */
export type TMountain = [number, number, number];

/**
 * a sign as it is drawn: its middle, its width and which of the drawings it takes
 */
export interface IMountainSign {
    lon: number;
    lat: number;
    km: number;
    drawing: number;
}

/**
 * the texture: columns and rows of drawings, the first row are the peaks, the second one the hills
 */
const COLUMNS = 4;
const ROWS = 2;
const CELL_WIDTH = 512;
const CELL_HEIGHT = 384;

/**
 * ground rising by less is drawn as hills
 */
const PEAK_FROM_M = 1300;
/**
 * the smallest and the largest signs as shares of the size set, by how much the ground rises
 */
const SMALLEST = 0.6;
const LARGEST = 1.3;
const LARGEST_FROM_M = 4500;
/**
 * how close two signs may be, as shares of their width: to the sides and to the north and south, where the nearer (southern) one covers the foot of the other
 */
const SPACING_X = 0.62;
const SPACING_Y = 0.36;
/**
 * the vertices of a sign's mesh are at most this far apart
 */
const GRID_STEP_KM = 75;

/**
 * a repeatable sequence of numbers 0..1, so the drawings are the same each time (mulberry32)
 */
const toRandom = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

type TPoint = [number, number];

/**
 * the mountains as on old maps: small drawn peaks and hills where the ground rises, all seen from the south, printed on the ground (see MountainComponent)
 *
 * @author deprojected
 * @since 30.12.2026
 */
export class MountainUtil {

    static readonly PATH = 'images/mountains.json';

    /**
     * the sizes to choose from, about the width of a sign
     */
    static readonly LENGTHS_KM = [150, 200, 250, 300, 400, 500];

    static readonly DEFAULT_LOOK: IGroundPrintLook = { shown: false, color: 0xffffff, opacity: 0.6, km: 250 };

    static readonly TEXTURE_WIDTH = COLUMNS * CELL_WIDTH;
    static readonly TEXTURE_HEIGHT = ROWS * CELL_HEIGHT;

    private static source?: Promise<TMountain[]>;

    /**
     * downloaded once, when they are first shown
     */
    static load(): Promise<TMountain[]> {
        MountainUtil.source ??= new JsonLoader().load(AssetUtil.url(MountainUtil.PATH)).then(value => {
            if (!Array.isArray(value)) {
                throw new Error('the mountains are not a list');
            }
            return value as TMountain[];
        });
        // another try when they are shown the next time
        MountainUtil.source.catch(() => MountainUtil.source = undefined);
        return MountainUtil.source;
    }

    /**
     * the mountains there is room for at a size, the highest first, returned from north to south
     */
    static toSigns(mountains: TMountain[], size: number): IMountainSign[] {
        const signs: IMountainSign[] = [];
        // by bands of latitude no lower than the widest signs need, so only the neighbours are compared
        const kmPerDeg = GreatCircleUtil.EARTH_RADIUS_KM * GeoUtil.GRAD_TO_RAD;
        const bandDeg = size * LARGEST * SPACING_Y / kmPerDeg;
        const bands = new Map<number, IMountainSign[]>();
        mountains.forEach(([lon, lat, relief]) => {
            const km = size * (SMALLEST + (LARGEST - SMALLEST) * Math.min(1, relief / LARGEST_FROM_M));
            const band = Math.floor(lat / bandDeg);
            const cos = Math.cos(lat * GeoUtil.GRAD_TO_RAD);
            const isTaken = [band - 1, band, band + 1].some(b => bands.get(b)?.some(other => {
                const width = (km + other.km) / 2;
                const dLon = Math.abs(((lon - other.lon + 540) % 360) - 180);
                return Math.hypot(dLon * cos * kmPerDeg / (width * SPACING_X), (lat - other.lat) * kmPerDeg / (width * SPACING_Y)) < 1;
            }));
            if (!isTaken) {
                // by its place, so it keeps its drawing at any size
                const variant = Math.floor(toRandom(Math.round(lon * 100) * 40009 + Math.round(lat * 100))() * COLUMNS);
                const sign = { lon, lat, km, drawing: (relief < PEAK_FROM_M ? COLUMNS : 0) + variant };
                signs.push(sign);
                bands.set(band, [...(bands.get(band) ?? []), sign]);
            }
        });
        return signs.sort((a, b) => b.lat - a.lat);
    }

    /**
     * the vertices of the signs, from south to north: where two overlap, the one drawn first stays (see MountainComponent)
     */
    static toMesh(signs: IMountainSign[]): { places: TLonLatUv[], indices: number[] } {
        const places: TLonLatUv[] = [];
        const indices: number[] = [];
        [...signs].reverse().forEach(({ lon, lat, km, drawing }) => {
            const height = km * CELL_HEIGHT / CELL_WIDTH;
            const nx = Math.ceil(km / GRID_STEP_KM);
            const ny = Math.ceil(height / GRID_STEP_KM);
            const latSpan = height / GreatCircleUtil.EARTH_RADIUS_KM * GeoUtil.RAD_TO_GRAD;
            const lonSpan = km / GreatCircleUtil.EARTH_RADIUS_KM * GeoUtil.RAD_TO_GRAD / Math.cos(lat * GeoUtil.GRAD_TO_RAD);
            const column = drawing % COLUMNS;
            const row = Math.floor(drawing / COLUMNS);
            const first = places.length;
            for (let j = 0; j <= ny; j++) {
                for (let i = 0; i <= nx; i++) {
                    const x = lon + (i / nx - 0.5) * lonSpan;
                    places.push([((x + 180) % 360 + 360) % 360 - 180, Math.max(-90, Math.min(90, lat + (j / ny - 0.5) * latSpan)), (column + i / nx) / COLUMNS, 1 - (row + 1 - j / ny) / ROWS]);
                    if (i < nx && j < ny) {
                        const index = first + j * (nx + 1) + i;
                        const above = index + nx + 1;
                        indices.push(index, index + 1, above + 1, index, above + 1, above);
                    }
                }
            }
        });
        return { places, indices };
    }

    /**
     * the drawings: red where a sign covers what is behind it, green the ink on it
     */
    static draw(context: TGroundPrintContext): void {
        context.fillStyle = '#000000';
        context.fillRect(0, 0, MountainUtil.TEXTURE_WIDTH, MountainUtil.TEXTURE_HEIGHT);
        context.lineJoin = 'round';
        for (let drawing = 0; drawing < COLUMNS * ROWS; drawing++) {
            context.save();
            context.translate(drawing % COLUMNS * CELL_WIDTH, Math.floor(drawing / COLUMNS) * CELL_HEIGHT);
            const random = toRandom(drawing + 11);
            const draw = drawing < COLUMNS ? drawPeaks : drawHills;
            draw(context, drawing % COLUMNS, random);
            context.restore();
        }
    }

}

export type TLonLatUv = [number, number, number, number];

const MASK = '#ff0000';
const INK = '#ffff00';

/**
 * a line from one point to another as drawn by hand, without its first point
 */
const toRough = ([x0, y0]: TPoint, [x1, y1]: TPoint, steps: number, amount: number, random: () => number): TPoint[] => Array.from({ length: steps }, (_, i) => {
    const t = (i + 1) / steps;
    const free = i < steps - 1 ? amount : 0;
    return [x0 + (x1 - x0) * t + (random() - 0.5) * free, y0 + (y1 - y0) * t + (random() - 0.5) * free];
});

const trace = (context: TGroundPrintContext, points: TPoint[]) => {
    context.beginPath();
    points.forEach(([x, y], i) => i === 0 ? context.moveTo(x, y) : context.lineTo(x, y));
};

const stroke = (context: TGroundPrintContext, points: TPoint[], width: number) => {
    context.strokeStyle = INK;
    context.lineWidth = width;
    trace(context, points);
    context.stroke();
};

/**
 * the height of an outline at x, between its points
 */
const toYAt = (points: TPoint[], x: number): number => {
    const i = Math.max(1, points.findIndex(p => p[0] >= x));
    const [[x0, y0], [x1, y1]] = [points[i - 1], points[i]];
    return x1 === x0 ? y0 : y0 + (y1 - y0) * (x - x0) / (x1 - x0);
};

/**
 * one peak: its outline, open at the foot, a ridge running down from the top and the eastern side in shadow
 */
const drawPeak = (context: TGroundPrintContext, left: number, top: TPoint, right: number, foot: number, random: () => number) => {
    const west: TPoint[] = [[left, foot], ...toRough([left, foot], top, 5, 22, random)];
    const east: TPoint[] = [top, ...toRough(top, [right, foot], 5, 22, random)];
    context.fillStyle = MASK;
    trace(context, [...west, ...east.slice(1)]);
    context.closePath();
    context.fill();
    const ridgeEnd: TPoint = [top[0] + (right - top[0]) * 0.12, foot - (foot - top[1]) * 0.12];
    const ridge: TPoint[] = [top, ...toRough(top, ridgeEnd, 5, 30, random)];
    // the shadow: strokes falling from the outline towards the foot, closer together at the ridge
    const count = 8;
    for (let i = 1; i <= count; i++) {
        const x = top[0] + (right - top[0]) * (i / (count + 1)) ** 1.15;
        const y = toYAt(east, x);
        const length = (foot - y) * (0.88 - 0.25 * random());
        stroke(context, [[x, y], [x - 6 + 8 * random(), y + length / 2], [x - 16 + 10 * random(), y + length]], 8);
    }
    stroke(context, ridge, 9);
    // a few short strokes on the lit side
    for (let i = 0; i < 2; i++) {
        const x = left + (top[0] - left) * (0.42 + 0.26 * i);
        const y = toYAt(west, x) + (foot - top[1]) * 0.16;
        stroke(context, [[x, y], [x - 12, y + (foot - top[1]) * (0.16 + 0.1 * random())]], 7);
    }
    stroke(context, [...west, ...east.slice(1)], 13);
};

const drawPeaks = (context: TGroundPrintContext, variant: number, random: () => number) => {
    const foot = 340;
    [
        () => drawPeak(context, 60, [235, 45], 450, foot, random),
        () => {
            drawPeak(context, 210, [345, 120], 480, foot - 12, random);
            drawPeak(context, 34, [195, 48], 350, foot, random);
        },
        () => {
            drawPeak(context, 34, [150, 135], 290, foot - 12, random);
            drawPeak(context, 130, [290, 42], 478, foot, random);
        },
        () => {
            drawPeak(context, 150, [270, 48], 400, foot - 20, random);
            drawPeak(context, 285, [385, 165], 482, foot - 4, random);
            drawPeak(context, 30, [140, 145], 270, foot, random);
        },
    ][variant]();
};

/**
 * one hill: a round outline and strokes along its eastern side
 */
const drawHill = (context: TGroundPrintContext, left: number, right: number, top: number, foot: number, random: () => number) => {
    const steps = 14;
    const lean = 0.42 + 0.12 * random();
    const outline: TPoint[] = Array.from({ length: steps + 1 }, (_, i) => {
        const t = i / steps;
        const side = t < lean ? t / lean / 2 : 0.5 + (t - lean) / (1 - lean) / 2;
        return [left + (right - left) * t, foot - (foot - top) * Math.sin(side * Math.PI) ** 0.8 + (i > 0 && i < steps ? (random() - 0.5) * 9 : 0)];
    });
    context.fillStyle = MASK;
    trace(context, outline);
    context.closePath();
    context.fill();
    for (let i = 0; i < 5; i++) {
        const x = left + (right - left) * (0.56 + 0.075 * i);
        const y = toYAt(outline, x);
        stroke(context, [[x, y], [x + 4, y + (foot - y) * (0.6 - 0.15 * random())]], 8);
    }
    stroke(context, outline, 13);
};

const drawHills = (context: TGroundPrintContext, variant: number, random: () => number) => {
    const foot = 310;
    [
        () => drawHill(context, 80, 430, 130, foot, random),
        () => {
            drawHill(context, 215, 475, 150, foot - 14, random);
            drawHill(context, 40, 320, 118, foot, random);
        },
        () => {
            drawHill(context, 40, 270, 160, foot - 14, random);
            drawHill(context, 165, 470, 112, foot, random);
        },
        () => {
            drawHill(context, 145, 385, 105, foot - 30, random);
            drawHill(context, 285, 482, 180, foot - 4, random);
            drawHill(context, 30, 250, 170, foot, random);
        },
    ][variant]();
};

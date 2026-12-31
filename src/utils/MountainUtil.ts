import { IMountainLook } from "../components/types/ISymbology";
import { AssetUtil } from "./AssetUtil";
import { GeoUtil } from "./GeoUtil";
import { GreatCircleUtil } from "./GreatCircleUtil";
import { GroundPrintUtil, TGroundPrintContext } from "./GroundPrintUtil";
import { GroundSignUtil, ISmokingSignMesh } from "./GroundSignUtil";
import { JsonLoader } from "./JsonLoader";

/**
 * longitude, latitude and how many meters the ground rises around there (see scripts/build-mountains.mjs)
 */
export type TMountain = [number, number, number];

/**
 * longitude, latitude, meters above the sea, 1 if it erupted since 1900 and 1 if it is a shield (see scripts/build-volcanoes.mjs)
 */
export type TVolcano = [number, number, number, number, number];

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
 * the texture: columns and rows of drawings, the first row are the peaks, the second one the hills, the third one the volcanoes: two smoking, a quiet one and a shield
 */
const COLUMNS = 4;
const ROWS = 3;
const CELL_WIDTH = 512;
const CELL_HEIGHT = 384;
/**
 * the first drawing of a volcano
 */
const VOLCANO_DRAWING = 2 * COLUMNS;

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
 * volcanoes stand apart, as single mountains: from each other, and from the mountains around, which would hide their cone or their smoke
 */
const VOLCANO_SPACING_X = 1.3;
const VOLCANO_SPACING_Y = 1;
const BESIDE_VOLCANO_SPACING_X = 0.75;
const BESIDE_VOLCANO_SPACING_Y = 0.62;
/**
 * the drawing of a cone is narrower than its cell, so it takes a larger one
 */
const VOLCANO_SCALE = 1.15;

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
 * the mountains as on old maps: small drawn peaks and hills where the ground rises, and volcanoes, single cones with a crater, smoking if they erupted since 1900, all seen from the south, printed on the ground (see MountainComponent)
 *
 * @author deprojected
 * @since 30.12.2026
 */
export class MountainUtil {

    static readonly PATH = 'images/mountains.json';
    static readonly VOLCANOES_PATH = 'images/volcanoes.json';

    /**
     * the sizes to choose from, about the width of a sign
     */
    static readonly LENGTHS_KM = [150, 200, 250, 300, 400, 500];

    static readonly DEFAULT_LOOK: IMountainLook = { shown: false, color: 0xffffff, opacity: 0.6, km: 250, motion: 0.5 };

    /**
     * the middle of the craters in the drawings of the smoking volcanoes, from where the smoke rises (see SmokeUtil)
     */
    static readonly CRATERS: TPoint[] = [[245, 165], [255, 178]];

    static sanitizeLook(value: any, defaults: IMountainLook = MountainUtil.DEFAULT_LOOK): IMountainLook {
        return {
            ...GroundPrintUtil.sanitizeLook(MountainUtil, value, defaults),
            motion: Number.isFinite(value?.motion) ? Math.max(0, Math.min(1, value.motion)) : defaults.motion,
        };
    }

    static readonly TEXTURE_WIDTH = COLUMNS * CELL_WIDTH;
    static readonly TEXTURE_HEIGHT = ROWS * CELL_HEIGHT;

    private static source?: Promise<TMountain[]>;
    private static volcanoSource?: Promise<TVolcano[]>;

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
     * downloaded once, when they are first shown
     */
    static loadVolcanoes(): Promise<TVolcano[]> {
        MountainUtil.volcanoSource ??= new JsonLoader().load(AssetUtil.url(MountainUtil.VOLCANOES_PATH)).then(value => {
            if (!Array.isArray(value)) {
                throw new Error('the volcanoes are not a list');
            }
            return value as TVolcano[];
        });
        MountainUtil.volcanoSource.catch(() => MountainUtil.volcanoSource = undefined);
        return MountainUtil.volcanoSource;
    }

    /**
     * the mountains there is room for at a size, the highest first, returned from north to south
     * volcanoes come before all others, in their order, the mountains keep clear of them
     */
    static toSigns(mountains: TMountain[], size: number, volcanoes: TVolcano[] = []): IMountainSign[] {
        const signs: IMountainSign[] = [];
        // by bands of latitude no lower than the widest signs need, so only the neighbours are compared
        const kmPerDeg = GreatCircleUtil.EARTH_RADIUS_KM * GeoUtil.GRAD_TO_RAD;
        const bandDeg = size * LARGEST * (volcanoes.length > 0 ? VOLCANO_SCALE * VOLCANO_SPACING_Y : SPACING_Y) / kmPerDeg;
        const bands = new Map<number, IMountainSign[]>();
        const isVolcano = (drawing: number) => drawing >= VOLCANO_DRAWING;
        const place = (lon: number, lat: number, meters: number, scale: number, toDrawing: (variant: number) => number) => {
            const km = size * scale * (SMALLEST + (LARGEST - SMALLEST) * Math.min(1, meters / LARGEST_FROM_M));
            // by its place, so it keeps its drawing at any size
            const drawing = toDrawing(Math.floor(toRandom(Math.round(lon * 100) * 40009 + Math.round(lat * 100))() * COLUMNS));
            const band = Math.floor(lat / bandDeg);
            const cos = Math.cos(lat * GeoUtil.GRAD_TO_RAD);
            const isTaken = [band - 1, band, band + 1].some(b => bands.get(b)?.some(other => {
                const width = (km + other.km) / 2;
                const dLon = Math.abs(((lon - other.lon + 540) % 360) - 180);
                const [spacingX, spacingY] = isVolcano(drawing) ? [VOLCANO_SPACING_X, VOLCANO_SPACING_Y] : isVolcano(other.drawing) ? [BESIDE_VOLCANO_SPACING_X, BESIDE_VOLCANO_SPACING_Y] : [SPACING_X, SPACING_Y];
                return Math.hypot(dLon * cos * kmPerDeg / (width * spacingX), (lat - other.lat) * kmPerDeg / (width * spacingY)) < 1;
            }));
            if (!isTaken) {
                const sign = { lon, lat, km, drawing };
                signs.push(sign);
                bands.set(band, [...(bands.get(band) ?? []), sign]);
            }
        };
        volcanoes.forEach(([lon, lat, meters, active, shield]) => place(lon, lat, meters, VOLCANO_SCALE, variant => VOLCANO_DRAWING + (shield ? 3 : active ? variant % 2 : 2)));
        mountains.forEach(([lon, lat, relief]) => place(lon, lat, relief, 1, variant => (relief < PEAK_FROM_M ? COLUMNS : 0) + variant));
        return signs.sort((a, b) => b.lat - a.lat);
    }

    /**
     * the signs from south to north: where two overlap, the one drawn first stays (see GroundSignsComponent)
     */
    static toMesh(signs: IMountainSign[]): ISmokingSignMesh {
        const ordered = [...signs].reverse();
        const { places, indices, owners } = GroundSignUtil.toMesh(ordered.map(({ lon, lat, km, drawing }) => {
            const column = drawing % COLUMNS;
            const row = Math.floor(drawing / COLUMNS);
            return { lon, lat, width: km, height: km * CELL_HEIGHT / CELL_WIDTH, uv: [column / COLUMNS, 1 - (row + 1) / ROWS, (column + 1) / COLUMNS, 1 - row / ROWS] };
        }), GroundSignUtil.toGridPlace);
        // by its place, so it smokes alike at any size
        const phases = ordered.map(({ lon, lat, drawing }) => MountainUtil.CRATERS[drawing - VOLCANO_DRAWING] ? toRandom(Math.round(lon * 100) * 40009 + Math.round(lat * 100) + 1)() : -1);
        const plumes = places.flatMap(([, , u, v], i) => {
            const { drawing } = ordered[owners[i]];
            const [x, y] = MountainUtil.CRATERS[drawing - VOLCANO_DRAWING] ?? [0, 0];
            return [u * MountainUtil.TEXTURE_WIDTH - drawing % COLUMNS * CELL_WIDTH - x, (1 - v) * MountainUtil.TEXTURE_HEIGHT - Math.floor(drawing / COLUMNS) * CELL_HEIGHT - y];
        });
        return { places, indices, plumes, plumePhases: owners.map(owner => phases[owner]) };
    }

    /**
     * the drawings: red where a sign covers what is behind it, green the ink on it; the smoke is added by the shader, as it moves (see SmokeUtil)
     */
    static draw(context: TGroundPrintContext): void {
        context.fillStyle = '#000000';
        context.fillRect(0, 0, MountainUtil.TEXTURE_WIDTH, MountainUtil.TEXTURE_HEIGHT);
        context.lineJoin = 'round';
        for (let drawing = 0; drawing < COLUMNS * ROWS; drawing++) {
            context.save();
            context.translate(drawing % COLUMNS * CELL_WIDTH, Math.floor(drawing / COLUMNS) * CELL_HEIGHT);
            const random = toRandom(drawing + 11);
            const draw = drawing < COLUMNS ? drawPeaks : drawing < VOLCANO_DRAWING ? drawHills : drawVolcanoes;
            draw(context, drawing % COLUMNS, random);
            context.restore();
        }
    }

}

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

/**
 * one volcano: slopes getting steeper towards an open crater, the eastern side in shadow, gullies running down from the rim
 *
 * @param bend how hollow the slopes are, 1 is straight, below 1 they bulge like a shield
 */
const drawCone = (context: TGroundPrintContext, [left, right]: TPoint, [middle, top]: TPoint, rim: number, foot: number, bend: number, random: () => number) => {
    const steps = 10;
    const toSlope = (x0: number, x1: number): TPoint[] => Array.from({ length: steps + 1 }, (_, i) => {
        const t = i / steps;
        const free = i > 0 && i < steps ? (random() - 0.5) * 7 : 0;
        return [x0 + (x1 - x0) * t, foot - (foot - top) * t ** bend + free];
    });
    const west = toSlope(left, middle - rim);
    const east = toSlope(right, middle + rim).reverse();
    // the rim seen a little from above, its near edge hanging down
    const toEdge = (depth: number): TPoint[] => Array.from({ length: 9 }, (_, i) => {
        const angle = Math.PI * i / 8;
        return [middle - rim * Math.cos(angle), top + depth * Math.sin(angle)];
    });
    const near = toEdge(rim * 0.38);
    const far = toEdge(-rim * 0.3);
    context.fillStyle = MASK;
    trace(context, [...west, ...far, ...east]);
    context.closePath();
    context.fill();
    // the inside of the crater is dark
    context.fillStyle = INK;
    trace(context, [...far, ...[...near].reverse()]);
    context.closePath();
    context.fill();
    const count = 5;
    for (let i = 0; i <= count; i++) {
        const t = i / count;
        // from the near edge down to the foot, spreading like the slopes
        const x0 = middle + rim * (0.1 + 0.8 * t);
        const x1 = middle + (right - middle) * (0.08 + 0.74 * t);
        const end = 0.7 + 0.22 * random();
        // every other one starts lower, they would run together at the rim
        const start = i % 2 === 0 ? 0 : 0.25;
        const y0 = top + rim * 0.38 * Math.sqrt(1 - (0.1 + 0.8 * t) ** 2) + 8;
        stroke(context, Array.from({ length: 6 }, (_, j): TPoint => {
            const down = start + (end - start) * j / 5;
            return [x0 + (x1 - x0) * (1 - (1 - down) ** (1 / bend)), y0 + (foot - y0) * down];
        }), 8);
    }
    for (let i = 0; i < 2; i++) {
        const x0 = middle - rim * (0.35 + 0.35 * i);
        const x1 = middle + (left - middle) * (0.3 + 0.3 * i);
        const from = 0.12 + 0.1 * random();
        stroke(context, [from, from + 0.12, from + 0.24].map((down): TPoint => [x0 + (x1 - x0) * (1 - (1 - down) ** (1 / bend)), top + rim * 0.38 + (foot - top) * down]), 7);
    }
    stroke(context, west, 13);
    stroke(context, east, 13);
    stroke(context, [...far], 9);
};

const drawVolcanoes = (context: TGroundPrintContext, variant: number, random: () => number) => {
    const foot = 340;
    [
        () => drawCone(context, [55, 435], MountainUtil.CRATERS[0], 36, foot, 1.55, random),
        () => drawCone(context, [70, 440], MountainUtil.CRATERS[1], 42, foot, 1.4, random),
        () => drawCone(context, [55, 450], [250, 88], 38, foot, 1.6, random),
        () => drawCone(context, [22, 490], [256, 205], 62, foot, 0.85, random),
    ][variant]();
};

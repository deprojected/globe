import { IGroundPlace } from "../components/types/IGroundPrint";
import { GeoUtil } from "./GeoUtil";
import { GreatCircleUtil } from "./GreatCircleUtil";
import { IMovingSignMesh, TLonLatUv } from "./GroundSignUtil";
import { KeyframeUtil } from "./KeyframeUtil";

/**
 * a drawing in the water, its measures from its middle, in units (see WaveUtil.toMesh)
 */
export interface IWaveSource extends IGroundPlace {
    width: number;
    height: number;
    /**
     * from where to where its lower part goes, the one in the water
     */
    west: number;
    east: number;
    /**
     * the same waves for the same seed
     */
    seed: number;
}

/**
 * what drawing the waves needs of a canvas
 */
export type TWaveContext = Pick<CanvasRenderingContext2D, 'fillStyle' | 'strokeStyle' | 'lineWidth' | 'lineJoin' | 'fillRect' | 'beginPath' | 'moveTo' | 'lineTo' | 'stroke'>;

/**
 * the texture: long lines of waves below each other, each stroke on the globe is a piece of one of them
 */
const LINES = 16;
const LINE_LENGTH = 256;
const LINE_HEIGHT = 16;
/**
 * its pixels per unit
 */
const TEXTURE_SCALE = 4;

/**
 * a stroke is looked at for land at places this far apart, and has vertices about this far apart
 */
const SAMPLE_STEP = 10;
const VERTEX_STEP = 40;
/**
 * the water has to reach this far to the north and south of a stroke
 */
const SHORE = 7;
/**
 * what is left of a stroke cut off at a coast is drawn from this length on
 */
const MIN_LENGTH = 25;

/**
 * beyond this latitude the parallels bend so much that the waves go all around a drawing, elsewhere they are around its foot
 */
const POLAR_LAT = 75;

/**
 * at full motion: how fast the crests go along their stroke, in units per second of the video, and how long a stroke takes to the north, south and back, in seconds
 * a stroke is up to PACE_SPREAD faster or slower than that
 */
const CREST_SPEED = 24;
const BOB_SECONDS = 1.5;
const PACE_SPREAD = 0.25;
/**
 * how far a stroke goes to the north and south, well within SHORE
 */
const BOB = 2;

/**
 * the amount of waves (see ICreature.waves) up to which there are only those close by, with more the gaps between them fill and they reach further, up to this share further
 */
const CLOSE_AMOUNT = 0.5;
const FURTHER = 0.9;

/**
 * adds a stroke along the parallel at a latitude, from a longitude to the east, without its parts on land or where it must not be
 * drawn if there are more waves than its rank, 0..1; it takes its look out of the sequence given whether it is drawn or not, so the others stay as they are with more or fewer of them
 */
type TAddStroke = (lon: number, lat: number, length: number, rank: number, random: () => number, isFree?: (lon: number, lat: number) => boolean) => void;

const toNormalLon = (lon: number) => ((lon + 180) % 360 + 360) % 360 - 180;

/**
 * a repeatable sequence of numbers 0..1 (mulberry32)
 */
const toRandom = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/**
 * the waves around the ships and sea creatures: broken lines along the parallels, close together by the drawing, fewer and shorter away from it, none on land
 * made for the place a drawing has, so they are new once it is moved or resized; they are of the same size by a small and a large drawing
 * they move in key sequences (see toSeconds): the crests along their stroke, which stays between its ends, so off the land, and each stroke a little to the north and south
 *
 * @author deprojected
 * @since 30.12.2026
 */
export class WaveUtil {

    /**
     * the amount at first
     */
    static readonly DEFAULT_AMOUNT = CLOSE_AMOUNT;

    static readonly TEXTURE_WIDTH = LINE_LENGTH * TEXTURE_SCALE;
    static readonly TEXTURE_HEIGHT = LINES * LINE_HEIGHT * TEXTURE_SCALE;

    /**
     * glsl for the vertices of moving signs (see IMovingSignMesh): aBob is the way to the north, aPhase the phase, uSeconds the time
     */
    static readonly VERTEX_PARS = /* glsl */`
uniform float uSeconds;
attribute vec3 aBob;
attribute float aPhase;
float toWavePace( float phase ) {
    return 1.0 + ${(2 * PACE_SPREAD).toFixed(4)} * ( fract( phase * 7.0 ) - 0.5 );
}
`;
    /** after uv_vertex, the texture goes east */
    static readonly VERTEX_UV = /* glsl */`
    vMapUv.x -= uSeconds * toWavePace( aPhase ) * ${(CREST_SPEED / LINE_LENGTH).toFixed(6)};
`;
    /** after begin_vertex */
    static readonly VERTEX_POSITION = /* glsl */`
    transformed += aBob * sin( 6.2831853 * ( aPhase + uSeconds * toWavePace( aPhase ) / ${BOB_SECONDS.toFixed(4)} ) );
`;

    /**
     * the time of the waves at a frame of a key sequence, by the time of the video, not the simulated one, which may be days per second
     * the same frame always has the same waves; outside of a sequence they stand still, as in its first frame
     * @param motion 0..1, see ICreatureLook.motion
     */
    static toSeconds(frame: number | undefined, motion: number): number {
        return (frame ?? 0) / KeyframeUtil.FPS * motion;
    }

    /**
     * the lines of waves, white on black: small crests with a flat trough between them
     * the end of each line goes on at its start, so the texture can move along a stroke without end
     */
    static draw(context: TWaveContext): void {
        const random = toRandom(1);
        context.fillStyle = '#000000';
        context.fillRect(0, 0, WaveUtil.TEXTURE_WIDTH, WaveUtil.TEXTURE_HEIGHT);
        context.strokeStyle = '#ffffff';
        context.lineJoin = 'round';
        for (let line = 0; line < LINES; line++) {
            const y = (line + 0.5) * LINE_HEIGHT + 1;
            context.lineWidth = (3 + 1.4 * line / LINES) * TEXTURE_SCALE;
            context.beginPath();
            const crests: { step: number, rise: number }[] = [];
            let sum = 0;
            while (sum < LINE_LENGTH - 10) {
                const step = 20 + 18 * random();
                crests.push({ step, rise: 5 + 6 * random() });
                sum += step;
            }
            // the last crest once more before the first one, and the first one after the last, each cut off by the edge
            const last = crests[crests.length - 1];
            let x = -last.step * LINE_LENGTH / sum;
            context.moveTo(x * TEXTURE_SCALE, y * TEXTURE_SCALE);
            [last, ...crests, crests[0]].forEach(({ step: length, rise }) => {
                const step = length * LINE_LENGTH / sum;
                for (let i = 0; i < 8; i++) {
                    const t = i / 8;
                    const dy = t < 0.55 ? 0.35 * Math.sin(t / 0.55 * Math.PI) : -0.65 * Math.sin((t - 0.55) / 0.45 * Math.PI);
                    context.lineTo((x + step * t) * TEXTURE_SCALE, (y + rise * dy) * TEXTURE_SCALE);
                }
                x += step;
            });
            context.stroke();
        }
    }

    /**
     * the strokes around drawings, each a narrow strip along its parallel
     * @param unitKm the length of a unit in kilometers
     * @param isLand whether there is land at a place
     * @param amount 0..1, how many of them, see ICreature.waves
     */
    static toMesh(sources: IWaveSource[], unitKm: number, isLand: (lon: number, lat: number) => boolean, amount = WaveUtil.DEFAULT_AMOUNT): IMovingSignMesh {
        const places: TLonLatUv[] = [];
        const indices: number[] = [];
        const phases: number[] = [];
        sources.forEach(source => {
            const random = toRandom(source.seed);
            // a sequence of its own, so the strokes do not depend on it
            const randomPhase = toRandom(source.seed + 1000);
            // the ranks and the strokes further out as well
            const randomMore = toRandom(source.seed + 2000);
            const unitDeg = unitKm / GreatCircleUtil.EARTH_RADIUS_KM * GeoUtil.RAD_TO_GRAD;
            const addStroke: TAddStroke = (lon, lat, length, rank, random, isFree) => {
                const lonPerUnit = unitDeg / Math.cos(lat * GeoUtil.GRAD_TO_RAD);
                const line = Math.floor(random() * LINES);
                const phase = rank < CLOSE_AMOUNT ? randomPhase() : random();
                const shift = random() * Math.max(0, LINE_LENGTH - length);
                if (rank >= amount) {
                    return;
                }
                const isWet = (x: number) => {
                    const at = toNormalLon(lon + x * lonPerUnit);
                    return (!isFree || isFree(at, lat)) && ![0, SHORE, -SHORE].some(y => isLand(at, lat + y * unitDeg));
                };
                const addPiece = (from: number, to: number) => {
                    if (to - from < MIN_LENGTH) {
                        return;
                    }
                    // close to the pole the parallel bends within a few units
                    const toPole = (90 - Math.abs(lat)) / unitDeg;
                    const n = Math.ceil((to - from) / Math.min(VERTEX_STEP, toPole * 0.35));
                    const first = places.length;
                    [-0.5, 0.5].forEach(side => {
                        for (let i = 0; i <= n; i++) {
                            const x = from + (to - from) * i / n;
                            places.push([toNormalLon(lon + x * lonPerUnit), lat + side * LINE_HEIGHT * unitDeg, (shift + x) / LINE_LENGTH, 1 - (line + 0.5 - side) / LINES]);
                            phases.push(phase);
                        }
                    });
                    for (let i = first; i < first + n; i++) {
                        const above = i + n + 1;
                        indices.push(i, i + 1, above + 1, i, above + 1, above);
                    }
                };
                const steps = Math.max(1, Math.round(length / SAMPLE_STEP));
                let from: number | undefined;
                for (let i = 0; i <= steps; i++) {
                    const x = length * i / steps;
                    if (isWet(x)) {
                        from ??= x;
                    } else if (from !== undefined) {
                        addPiece(from, x - length / steps);
                        from = undefined;
                    }
                }
                if (from !== undefined) {
                    addPiece(from, length);
                }
            };
            if (Math.abs(source.lat) > POLAR_LAT) {
                WaveUtil.addAround(source, unitDeg, random, randomMore, addStroke);
            } else {
                WaveUtil.addByFoot(source, unitDeg, random, randomMore, addStroke);
            }
        });
        return { places, indices, phases, bobDeg: BOB * unitKm / GreatCircleUtil.EARTH_RADIUS_KM * GeoUtil.RAD_TO_GRAD };
    }

    /**
     * the rank of a stroke close by, those far from the drawing go first when there are fewer
     * @param away 0 by the drawing, 1 where the waves end
     */
    private static toRank(away: number, random: () => number): number {
        return Math.min(0.999, 0.65 * random() + 0.35 * away) * CLOSE_AMOUNT;
    }

    /**
     * the rank of a stroke that is only there with more waves
     * @param away 0 where those close by end or in a gap between them, 1 where the last ones are
     */
    private static toFurtherRank(away: number, random: () => number): number {
        return CLOSE_AMOUNT + (1 - CLOSE_AMOUNT) * Math.min(0.999, 0.35 * random() + 0.65 * away);
    }

    /**
     * rows of strokes around the lower part of a drawing and below it
     */
    private static addByFoot({ lon, lat, width, height, west, east }: IWaveSource, unitDeg: number, random: () => number, randomMore: () => number, addStroke: TAddStroke): void {
        const scale = Math.min(1, width / 500);
        const foot = height / 2;
        const above = Math.min(130, height * 0.36);
        const below = 45 + 50 * scale;
        // strokes from one place of a row to another, further out than those close by
        const addFurther = (y: number, from: number, to: number, toAway: (x: number) => number) => {
            for (let x = from + 30 * randomMore(); x < to - 40;) {
                const length = Math.max(MIN_LENGTH, Math.min(to - x, 45 + 110 * randomMore()));
                const away = Math.max(0, Math.min(1, toAway(x + length / 2)));
                const rowLat = lat - (y + 3 * randomMore()) * unitDeg;
                if (randomMore() > 0.25 + 0.35 * away && Math.abs(rowLat) < 88) {
                    addStroke(lon + x * unitDeg / Math.cos(rowLat * GeoUtil.GRAD_TO_RAD), rowLat, length, WaveUtil.toFurtherRank(away, randomMore), randomMore);
                }
                x += length + 14 + 44 * randomMore() * (0.4 + away);
            }
        };
        const aside = 110 * (0.4 + 0.6 * scale);
        for (let y = foot - above - 16; y > foot - above * (1 + FURTHER * 0.6); y -= 14 + 4 * randomMore()) {
            const up = (foot - above - y) / (above * FURTHER * 0.6);
            addFurther(y, west - aside * (1 - 0.5 * up), west + 30, () => up);
            addFurther(y, east - 30, east + aside * (1 - 0.5 * up), () => up);
        }
        let y = foot - above;
        for (; y < foot + below; y += 14 + 4 * random()) {
            // 0 at the foot, 1 where the waves end
            const away = y < foot ? (foot - y) / above : (y - foot) / below;
            const reach = (40 + 110 * Math.sqrt(1 - away)) * (0.4 + 0.6 * scale);
            const inset = y < foot ? 0 : (east - west) * 0.35 * away;
            const end = east - inset + reach * (0.5 + 0.5 * random());
            const start = west + inset - reach * (0.5 + 0.5 * random());
            for (let x = start; x < end - 40;) {
                const aside = Math.max(0, west + inset - x, x - east + inset) / reach;
                const length = Math.max(MIN_LENGTH, Math.min(end - x, 45 + 140 * random() * (1 - 0.5 * aside)));
                const rowLat = lat - (y + 3 * random()) * unitDeg;
                const isClose = random() > 0.18 + 0.35 * aside + 0.25 * away;
                if (Math.abs(rowLat) < 88) {
                    const rank = isClose ? WaveUtil.toRank(Math.max(aside, away), randomMore) : WaveUtil.toFurtherRank(0, randomMore);
                    addStroke(lon + x * unitDeg / Math.cos(rowLat * GeoUtil.GRAD_TO_RAD), rowLat, length, rank, isClose ? random : randomMore);
                }
                x += length + 14 + 44 * random() * (0.4 + aside + away);
            }
            const further = (60 + reach) * FURTHER;
            addFurther(y, start - 14 - further, start - 14, x => (start - x) / further);
            addFurther(y, end + 14, end + 14 + further, x => (x - end) / further);
        }
        for (; y < foot + below * (1 + FURTHER); y += 14 + 4 * randomMore()) {
            const down = (y - foot - below) / (below * FURTHER);
            const half = (east - west) * (0.25 - 0.1 * down) + 60 * (1 - down);
            addFurther(y, (west + east) / 2 - half, (west + east) / 2 + half, () => down);
        }
    }

    /**
     * all around a drawing close to a pole, along the parallels, which are circles there
     * with more of them only the gaps fill, further out they would cover the numbers of the hour dial
     */
    private static addAround({ lon, lat, width, height }: IWaveSource, unitDeg: number, random: () => number, randomMore: () => number, addStroke: TAddStroke): void {
        const reach = Math.hypot(width, height) / 2 * 0.85 + 50;
        const toDistance = (atLon: number, atLat: number) => GreatCircleUtil.toDistanceKm({ lon, lat }, { lon: atLon, lat: atLat }) / GreatCircleUtil.EARTH_RADIUS_KM * GeoUtil.RAD_TO_GRAD / unitDeg;
        const isFree = (atLon: number, atLat: number) => toDistance(atLon, atLat) < reach;
        const toPole = (90 - Math.abs(lat)) / unitDeg;
        for (let r = Math.max(30, toPole - reach); r < toPole + reach; r += 15 + 4 * random()) {
            const rowLat = Math.sign(lat) * (90 - r * unitDeg);
            const around = 360 * Math.cos(rowLat * GeoUtil.GRAD_TO_RAD) / unitDeg;
            const start = random() * 360;
            for (let x = 0; x < around - 40;) {
                const length = Math.min(around - x - 15, 50 + 110 * random());
                const at = start + x / around * 360;
                const away = toDistance(at + length / around * 180, rowLat) / reach;
                if (random() > 0.2 + 0.4 * away) {
                    addStroke(at, rowLat, length, WaveUtil.toRank(Math.min(1, away), randomMore), random, isFree);
                } else {
                    // evenly up to the largest amount, as there are none further out
                    addStroke(at, rowLat, length, WaveUtil.toFurtherRank(randomMore(), randomMore), randomMore, isFree);
                }
                x += length + 16 + 40 * random();
            }
        }
    }

}

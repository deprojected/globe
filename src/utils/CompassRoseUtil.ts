import { ICompassRose } from "../components/types/ICompassRose";
import { ICompassRoseLook } from "../components/types/ISymbology";
import { GeoUtil } from "./GeoUtil";
import { GreatCircleUtil, TLonLat } from "./GreatCircleUtil";
import { GroundPrintUtil, IGroundPrintLayout, TGroundPrintContext } from "./GroundPrintUtil";

/**
 * the layout of the rose, as shares of the radius of its ring: the inner line of the ring, the tips of the points (the four main ones, the four between them, the eight between those) and how far their sides are from the middle, where the letters are and their size, the lines
 */
const RING_INNER = 0.93;
const TIPS = [0.9, 0.68, 0.48];
const WAISTS = [0.19, 0.17, 0.14];
const LETTER_AT = 1.17;
const FONT_SIZE = 0.24;
const DIGIT_HEIGHT = 0.68;
const LILY_FOOT = 1.05;
const LILY_HEIGHT = 0.34;
const LINE_WIDTH = 0.012;
/**
 * the whole print
 */
const EXTENT = 1.42;

/**
 * where the rhumb lines begin, beyond the ring, those to the north, east, south and west beyond the letters
 */
const LINE_FROM = 1.04;
const LINE_FROM_LETTER = 1.36;

/**
 * the rhumb lines are followed in steps of this length, where they meet a coast is found to about a kilometer
 */
const STEP_KM = 25;
const COAST_HALVINGS = 5;
/**
 * shorter pieces between two coasts are left out
 */
const MIN_RUN_KM = 100;
/**
 * a line to the next land ends this far before it, so it is seen to end in the water, or after this length where there is none
 */
const LAND_MARGIN_KM = 100;
const MAX_REACH_KM = 20000;
/**
 * they end here, closer to a pole they would wind around it
 */
const MAX_LINE_LAT = 82;

const toRadians = (deg: number) => deg * GeoUtil.GRAD_TO_RAD;
const toNormalLon = (lon: number) => ((lon + 180) % 360 + 360) % 360 - 180;
/**
 * the stretched latitude of the mercator projection, a rhumb line is straight there
 */
const toMercator = (latRad: number) => Math.log(Math.tan(Math.PI / 4 + latRad / 2));

export interface IRhumbLine {
    /**
     * degrees clockwise from north
     */
    bearing: number;
    /**
     * one of the eight main winds
     */
    main: boolean;
    /**
     * its pieces over the sea
     */
    runs: TLonLat[][];
}

/**
 * the compass rose on the ground with its rhumb lines, the lines of constant bearing (see CompassRoseComponent)
 * the rose is laid out by rhumb lines too: every place of it lies in the direction and at the distance along such a line, so its points run on in the lines without a kink
 *
 * @author deprojected
 * @since 30.12.2026
 */
export class CompassRoseUtil {

    static readonly STORAGE_KEY = 'globe.compassRose.v1';

    static readonly LENGTHS_KM = [1000, 1500, 2000, 2500, 3000];

    /**
     * as reachKm: every line goes to the first land it meets
     */
    static readonly TO_LAND = 0;

    static readonly REACHES_KM = [CompassRoseUtil.TO_LAND, 2500, 5000, 7500, 10000, 15000];

    /**
     * in the atlantic between brazil and africa, north of the ocean's name, at a crossing of the graticule, so its main points lie on the lines
     */
    static readonly DEFAULT: ICompassRose = { lon: -20, lat: -15, km: 1500, reachKm: CompassRoseUtil.TO_LAND };

    static readonly DEFAULT_LOOK: ICompassRoseLook = { shown: false, color: 0xffffff, opacity: 0.7, lineOpacity: 0.4 };

    static readonly LAYOUT: IGroundPrintLayout = { west: EXTENT / 2, east: EXTENT / 2, above: EXTENT / 2, below: EXTENT / 2 };

    static readonly ANCHOR = 'its middle';

    static readonly TEXTURE_WIDTH = 1536;

    static readonly TONE_MAPPED = true;

    /**
     * the place in a direction (degrees clockwise from north) at a distance along the rhumb line, undefined beyond a pole
     */
    static toRhumbPlace(lon: number, lat: number, bearing: number, km: number): TLonLat | undefined {
        const from = toRadians(lat);
        const delta = km / GreatCircleUtil.EARTH_RADIUS_KM;
        const to = from + delta * Math.cos(toRadians(bearing));
        if (Math.abs(to) >= Math.PI / 2) {
            return undefined;
        }
        // along a parallel the quotient of the two differences is the cosine of the latitude
        const stretch = Math.abs(to - from) > 1e-6 ? (to - from) / (toMercator(to) - toMercator(from)) : Math.cos((from + to) / 2);
        return [toNormalLon(lon + delta * Math.sin(toRadians(bearing)) / stretch * GeoUtil.RAD_TO_GRAD), to * GeoUtil.RAD_TO_GRAD];
    }

    /**
     * its own latitude, or the closest one that leaves room to the pole
     */
    static toLat({ lat, km }: Pick<ICompassRose, 'lat' | 'km'>): number {
        const maxLat = 90 - 1.5 * EXTENT / 2 * km / GreatCircleUtil.EARTH_RADIUS_KM * GeoUtil.RAD_TO_GRAD;
        return Math.max(-maxLat, Math.min(maxLat, lat));
    }

    /**
     * the place of a point of the print, x to the east and y to the north of its middle in kilometers
     */
    static toPlace(rose: Pick<ICompassRose, 'lon' | 'lat' | 'km'>, x: number, y: number): TLonLat {
        const lat = CompassRoseUtil.toLat(rose);
        // the corners of the print, which are empty, may lie beyond a pole
        return CompassRoseUtil.toRhumbPlace(rose.lon, lat, Math.atan2(x, y) * GeoUtil.RAD_TO_GRAD, Math.hypot(x, y)) ?? [rose.lon, Math.sign(lat) * 90];
    }

    /**
     * the sixteen rhumb lines, only over the sea: up to the reach, going on behind land, or to the next land
     */
    static toRhumbLines(rose: ICompassRose, isLand: (lon: number, lat: number) => boolean): IRhumbLine[] {
        const { lon, km } = rose;
        const lat = CompassRoseUtil.toLat(rose);
        const toLand = rose.reachKm === CompassRoseUtil.TO_LAND;
        const halfParallelKm = Math.PI * GreatCircleUtil.EARTH_RADIUS_KM * Math.cos(toRadians(lat));
        return Array.from({ length: 16 }, (_, index) => {
            const bearing = index * 22.5;
            // the lines to the east and to the west meet on the other side of the earth
            const reachKm = Math.min(toLand ? MAX_REACH_KM : rose.reachKm, index % 8 === 4 ? halfParallelKm : Infinity);
            const toSea = (at: number): TLonLat | undefined => {
                const place = CompassRoseUtil.toRhumbPlace(lon, lat, bearing, at);
                return place && Math.abs(place[1]) <= MAX_LINE_LAT && !isLand(...place) ? place : undefined;
            };
            // the last place at sea between one there and one on land
            const toCoast = (sea: number, land: number): number => {
                for (let i = 0; i < COAST_HALVINGS; i++) {
                    const middle = (sea + land) / 2;
                    if (toSea(middle)) {
                        sea = middle;
                    } else {
                        land = middle;
                    }
                }
                return sea;
            };
            const runs: TLonLat[][] = [];
            let run: number[] = [];
            const finish = (margin = 0) => {
                const end = run[run.length - 1] - margin;
                if (margin > 0 && end > run[0]) {
                    run = [...run.filter(at => at < end), end];
                } else if (margin > 0) {
                    run = [];
                }
                if (run.length > 1 && run[run.length - 1] - run[0] >= MIN_RUN_KM) {
                    runs.push(run.map(at => toSea(at)!));
                }
                run = [];
            };
            const start = (index % 4 === 0 ? LINE_FROM_LETTER : LINE_FROM) * km / 2;
            const steps = Math.max(0, Math.ceil((reachKm - start) / STEP_KM));
            for (let i = 0; i <= steps; i++) {
                const at = Math.min(reachKm, start + i * STEP_KM);
                if (toSea(at)) {
                    if (run.length === 0 && i > 0) {
                        run.push(toCoast(at, at - STEP_KM));
                    }
                    if (at > (run[run.length - 1] ?? -1)) {
                        run.push(at);
                    }
                } else if (run.length > 0) {
                    const last = run[run.length - 1];
                    const coast = toCoast(last, at);
                    if (coast > last) {
                        run.push(coast);
                    }
                    finish(toLand ? LAND_MARGIN_KM : 0);
                }
                // on land: the line went as far as it should, or the rose lies there
                if (toLand && run.length === 0) {
                    return { bearing, main: index % 2 === 0, runs };
                }
            }
            finish();
            return { bearing, main: index % 2 === 0, runs };
        });
    }

    /**
     * the ring with a tick every 5 degrees, the star of 16 points, each with one half filled as if lit from the side, a lily to the north, letters for the other directions
     */
    static draw(context: TGroundPrintContext, _km: number, fontFamily: string, color = '#ffffff'): void {
        const { width, height } = GroundPrintUtil.toTextureSize(CompassRoseUtil);
        const radius = width / EXTENT / 2;
        const [cx, cy] = [width / 2, height / 2];
        // a direction clockwise from north and a share of the radius to pixels
        const at = (deg: number, share: number): [number, number] => [cx + Math.sin(toRadians(deg)) * share * radius, cy - Math.cos(toRadians(deg)) * share * radius];
        const path = (...points: [number, number][]) => {
            context.beginPath();
            points.forEach(([x, y], index) => index === 0 ? context.moveTo(x, y) : context.lineTo(x, y));
            context.closePath();
        };
        context.clearRect(0, 0, width, height);
        context.fillStyle = color;
        context.strokeStyle = color;
        context.lineWidth = LINE_WIDTH * radius;
        context.lineJoin = 'round';
        [1 - LINE_WIDTH / 2, RING_INNER].forEach(share => {
            context.beginPath();
            context.arc(cx, cy, share * radius, 0, 2 * Math.PI);
            context.stroke();
        });
        for (let deg = 0; deg < 360; deg += 5) {
            context.beginPath();
            context.moveTo(...at(deg, deg % 10 === 0 ? RING_INNER : (1 + RING_INNER) / 2));
            context.lineTo(...at(deg, 1 - LINE_WIDTH / 2));
            context.stroke();
        }
        // from the lowest up: a point covers what is below it, so it is cleared before it is drawn
        const points = [[2, 22.5, 45, 22.5], [1, 45, 90, 22.5], [0, 0, 90, 45]];
        points.forEach(([rank, first, step, side]) => {
            for (let deg = first; deg < 360; deg += step) {
                const tip = at(deg, TIPS[rank]);
                const [left, right] = [at(deg - side, WAISTS[rank]), at(deg + side, WAISTS[rank])];
                context.globalCompositeOperation = 'destination-out';
                path([cx, cy], left, tip, right);
                context.fill();
                context.globalCompositeOperation = 'source-over';
                context.stroke();
                path([cx, cy], tip, right);
                context.fill();
            }
        });
        context.font = `${Math.round(FONT_SIZE * radius)}px ${fontFamily}`;
        context.textAlign = 'center';
        context.textBaseline = 'alphabetic';
        [['E', 90], ['S', 180], ['W', 270]].forEach(([text, deg]: [string, number]) => {
            const [x, y] = at(deg, LETTER_AT);
            context.fillText(text, x, y + DIGIT_HEIGHT / 2 * FONT_SIZE * radius);
        });
        CompassRoseUtil.drawLily(context, cx, cy - LILY_FOOT * radius, LILY_HEIGHT * radius);
    }

    /**
     * the fleur-de-lis that marks north on old charts, standing on a point
     */
    private static drawLily(context: TGroundPrintContext, x: number, foot: number, size: number): void {
        const p = (dx: number, dy: number): [number, number] => [x + dx * size, foot - dy * size];
        // the leaf in the middle
        context.beginPath();
        context.moveTo(...p(0, 1));
        context.bezierCurveTo(...p(0.2, 0.78), ...p(0.2, 0.62), ...p(0.07, 0.36));
        context.lineTo(...p(-0.07, 0.36));
        context.bezierCurveTo(...p(-0.2, 0.62), ...p(-0.2, 0.78), ...p(0, 1));
        context.fill();
        // the leaves curling to the sides, and the foot below the band
        [-1, 1].forEach(side => {
            context.beginPath();
            context.moveTo(...p(side * 0.1, 0.36));
            context.bezierCurveTo(...p(side * 0.16, 0.62), ...p(side * 0.3, 0.8), ...p(side * 0.44, 0.7));
            context.bezierCurveTo(...p(side * 0.56, 0.6), ...p(side * 0.48, 0.42), ...p(side * 0.36, 0.46));
            context.bezierCurveTo(...p(side * 0.42, 0.56), ...p(side * 0.32, 0.6), ...p(side * 0.22, 0.36));
            context.closePath();
            context.fill();
            context.beginPath();
            context.moveTo(...p(0, 0.24));
            context.lineTo(...p(side * 0.12, 0.24));
            context.bezierCurveTo(...p(side * 0.14, 0.12), ...p(side * 0.24, 0.1), ...p(side * 0.24, 0.02));
            context.bezierCurveTo(...p(side * 0.12, 0.04), ...p(side * 0.04, 0.08), ...p(0, 0));
            context.closePath();
            context.fill();
        });
        const [left, top] = p(-0.26, 0.335);
        context.fillRect(left, top, 0.52 * size, 0.07 * size);
    }

    static sanitize(value: any): ICompassRose {
        const { DEFAULT, REACHES_KM } = CompassRoseUtil;
        return {
            ...GroundPrintUtil.sanitize(CompassRoseUtil, value),
            reachKm: REACHES_KM.includes(value?.reachKm) ? value.reachKm : DEFAULT.reachKm,
        };
    }

    static sanitizeLook(value: any, defaults: ICompassRoseLook = CompassRoseUtil.DEFAULT_LOOK): ICompassRoseLook {
        return {
            ...GroundPrintUtil.sanitizeLook(value, defaults),
            lineOpacity: Number.isFinite(value?.lineOpacity) ? Math.max(0, Math.min(1, value.lineOpacity)) : defaults.lineOpacity,
        };
    }

}

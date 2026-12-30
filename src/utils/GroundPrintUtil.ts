import { IGroundPrint } from "../components/types/IGroundPrint";
import { IGroundPrintLook } from "../components/types/ISymbology";
import { GeoUtil } from "./GeoUtil";
import { GreatCircleUtil } from "./GreatCircleUtil";

/**
 * the vertices of a print's mesh are about this far apart, about a quarter of a degree, so it follows the terrain
 */
const GRID_STEP_KM = 28;

/**
 * what drawing a print needs of a canvas
 */
export type TGroundPrintContext = Pick<CanvasRenderingContext2D, 'fillStyle' | 'strokeStyle' | 'lineWidth' | 'font' | 'textAlign' | 'textBaseline' | 'clearRect' | 'fillRect' | 'strokeRect' | 'fillText'
    | 'globalCompositeOperation' | 'lineJoin' | 'beginPath' | 'moveTo' | 'lineTo' | 'bezierCurveTo' | 'arc' | 'closePath' | 'fill' | 'stroke'>;

/**
 * the area a print covers around its place, as shares of its length: to the west, the east, the north and the south
 */
export interface IGroundPrintLayout {
    west: number;
    east: number;
    above: number;
    below: number;
    /**
     * whether it reaches far to the north and south: its width is true halfway up then, narrower towards the pole and wider towards the equator, else on the parallel through its place
     */
    upright?: boolean;
}

/**
 * a kind of print: ScaleBarUtil, TintKeyUtil, CompassRoseUtil
 */
export interface IGroundPrintKind {
    readonly STORAGE_KEY: string;
    readonly LENGTHS_KM: number[];
    readonly DEFAULT: IGroundPrint;
    readonly LAYOUT: IGroundPrintLayout;
    /**
     * what of it lies at its place, for the texts of the panel
     */
    readonly ANCHOR: string;
    readonly TEXTURE_WIDTH: number;
    /**
     * whether the renderer's tone mapping applies, which makes bright colors paler and more alike
     */
    readonly TONE_MAPPED: boolean;
    /**
     * onto a canvas of GroundPrintUtil.toTextureSize
     */
    draw(context: TGroundPrintContext, km: number, fontFamily: string, color?: string): void;
    /**
     * for a print that is not laid out along parallels and meridians: the latitude it is drawn at, and the place of a point of it, x to the east and y to the north of its place in kilometers
     */
    toLat?(print: Pick<IGroundPrint, 'lat' | 'km'>): number;
    toPlace?(print: IGroundPrint, x: number, y: number): [number, number];
}

type TGroundPrintShape = Pick<IGroundPrintKind, 'LAYOUT' | 'toLat' | 'toPlace'>;

/**
 * what is printed on the ground (see GroundPrintComponent): its rows run along parallels, like the lines of the graticule, its sides along meridians
 *
 * @author deprojected
 * @since 30.12.2026
 */
export class GroundPrintUtil {

    /**
     * the latitude a print is drawn at: its own, or where that is so close to a pole that the print (with its margins) would reach more than half around it, for an upright one at any of its rows, the closest one where it does not
     */
    static toLat(kind: TGroundPrintShape, print: Pick<IGroundPrint, 'lat' | 'km'>): number {
        if (kind.toLat) {
            return kind.toLat(print);
        }
        const { lat, km } = print;
        const { west, east, above, below, upright } = kind.LAYOUT;
        const maxLat = Math.acos(km * (west + east) / (Math.PI * GreatCircleUtil.EARTH_RADIUS_KM)) * GeoUtil.RAD_TO_GRAD;
        const latSpan = upright ? km / GreatCircleUtil.EARTH_RADIUS_KM * GeoUtil.RAD_TO_GRAD : 0;
        return Math.max(-maxLat + below * latSpan, Math.min(maxLat - above * latSpan, lat));
    }

    /**
     * a grid of places covering the texture, row by row from its lower left corner, nx + 1 places per row
     * the rows run along parallels, the columns along meridians, so an upright print gets narrower towards the pole like the fields of the graticule
     */
    static toGrid(kind: TGroundPrintShape, print: IGroundPrint): { nx: number, ny: number, places: [number, number][] } {
        const { west, east, above, below, upright } = kind.LAYOUT;
        const { lon, km } = print;
        const lat = GroundPrintUtil.toLat(kind, print);
        const nx = Math.ceil(km * (west + east) / GRID_STEP_KM);
        const ny = Math.max(2, Math.ceil(km * (above + below) / GRID_STEP_KM));
        const latSpan = km / GreatCircleUtil.EARTH_RADIUS_KM * GeoUtil.RAD_TO_GRAD;
        const scaleLat = upright ? lat + (above - below) / 2 * latSpan : lat;
        const lonSpan = latSpan / Math.cos(scaleLat * GeoUtil.GRAD_TO_RAD);
        const places: [number, number][] = [];
        for (let j = 0; j <= ny; j++) {
            const y = lat + (-below + (above + below) * j / ny) * latSpan;
            for (let i = 0; i <= nx; i++) {
                if (kind.toPlace) {
                    places.push(kind.toPlace(print, (-west + (west + east) * i / nx) * km, (-below + (above + below) * j / ny) * km));
                    continue;
                }
                const x = lon + (-west + (west + east) * i / nx) * lonSpan;
                places.push([((x + 180) % 360 + 360) % 360 - 180, y]);
            }
        }
        return { nx, ny, places };
    }

    static toTextureSize({ LAYOUT, TEXTURE_WIDTH }: Pick<IGroundPrintKind, 'LAYOUT' | 'TEXTURE_WIDTH'>): { width: number, height: number } {
        return { width: TEXTURE_WIDTH, height: Math.round(TEXTURE_WIDTH * (LAYOUT.above + LAYOUT.below) / (LAYOUT.west + LAYOUT.east)) };
    }

    /**
     * a stored print, the default for what is not usable
     */
    static sanitize({ DEFAULT, LENGTHS_KM }: Pick<IGroundPrintKind, 'DEFAULT' | 'LENGTHS_KM'>, value: any): IGroundPrint {
        const placed = Number.isFinite(value?.lon) && Math.abs(value.lon) <= 180 && Number.isFinite(value?.lat) && Math.abs(value.lat) <= 90;
        return {
            lon: placed ? value.lon : DEFAULT.lon,
            lat: placed ? value.lat : DEFAULT.lat,
            km: LENGTHS_KM.includes(value?.km) ? value.km : DEFAULT.km,
        };
    }

    static sanitizeLook(value: any, defaults: IGroundPrintLook): IGroundPrintLook {
        return {
            shown: typeof value?.shown === 'boolean' ? value.shown : defaults.shown,
            color: Number.isInteger(value?.color) && value.color >= 0 && value.color <= 0xffffff ? value.color : defaults.color,
            opacity: Number.isFinite(value?.opacity) ? Math.max(0, Math.min(1, value.opacity)) : defaults.opacity,
        };
    }

    /**
     * @param sanitize for a print that holds more than its place and length
     */
    static load<T extends IGroundPrint = IGroundPrint>(kind: IGroundPrintKind & { DEFAULT: T }, sanitize: (value: any) => T = value => GroundPrintUtil.sanitize(kind, value) as T): T {
        try {
            return sanitize(JSON.parse(window.localStorage.getItem(kind.STORAGE_KEY) ?? 'null'));
        } catch {
            return { ...kind.DEFAULT };
        }
    }

    static save(kind: IGroundPrintKind, print: IGroundPrint): void {
        try {
            window.localStorage.setItem(kind.STORAGE_KEY, JSON.stringify(print));
        } catch {
            // storage unavailable or full, the print is back at its default place after a reload
        }
    }

}

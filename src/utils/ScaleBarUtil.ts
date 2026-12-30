import { IScaleBar } from "../components/types/IScaleBar";
import { IScaleBarLook } from "../components/types/ISymbology";
import { GeoUtil } from "./GeoUtil";
import { GreatCircleUtil } from "./GreatCircleUtil";

/**
 * the texture's width in pixels
 */
const TEXTURE_WIDTH = 2048;

/**
 * the vertices of the bar's mesh are about this far apart, about a quarter of a degree, so it follows the terrain
 */
const GRID_STEP_KM = 28;

/**
 * the layout of the bar, as shares of its length: the room beside it (for half of the labels at its ends), above and below the middle of the bar, the bar's height, the size of the numbers and their space to the bar
 */
const MARGIN_X = 0.19;
const ABOVE = 0.13;
const BELOW = 0.025;
const BAR_HEIGHT = 0.03;
const FONT_SIZE = 0.09;
const FONT_GAP = 0.022;
const OUTLINE_WIDTH = 0.005;

/**
 * what drawing the bar needs of a canvas
 */
export type TScaleBarContext = Pick<CanvasRenderingContext2D, 'fillStyle' | 'strokeStyle' | 'lineWidth' | 'font' | 'textAlign' | 'textBaseline' | 'clearRect' | 'fillRect' | 'strokeRect' | 'fillText'>;

/**
 * the scale bar on the ground (see ScaleBarComponent): it runs along the parallel through its middle, like the lines of the graticule, its length measured along that parallel, so it is true at any latitude
 *
 * @author deprojected
 * @since 30.12.2026
 */
export class ScaleBarUtil {

    static readonly STORAGE_KEY = 'globe.scaleBar.v1';

    /**
     * the lengths to choose from
     */
    static readonly LENGTHS_KM = [200, 500, 1000, 2000, 5000];

    /**
     * in the empty south pacific, where printed globes have it, below the ocean's name
     */
    static readonly DEFAULT: IScaleBar = { lon: -118, lat: -48, km: 2000 };

    /**
     * white as print on the dark globe
     */
    static readonly DEFAULT_LOOK: IScaleBarLook = { shown: true, color: 0xffffff, opacity: 0.7 };

    /**
     * the pieces a length is divided into, each a round length too: 5 x 1000 km, 4 x 500 km, 4 x 250 km
     */
    static toSegments(km: number): number {
        return String(km).startsWith('5') ? 5 : 4;
    }

    /**
     * the numbers above the bar and where, as a share of its length: at its ends and, where a piece ends there, in its middle, few and large, so they are readable with the whole globe in view
     */
    static toLabels(km: number): { text: string, at: number }[] {
        const middle = ScaleBarUtil.toSegments(km) % 2 === 0 ? [{ text: `${km / 2}`, at: 0.5 }] : [];
        return [{ text: '0', at: 0 }, ...middle, { text: `${km} km`, at: 1 }];
    }

    /**
     * the latitude the bar is drawn at: its own, or where that is so close to a pole that the bar (with its numbers) would reach more than half around it, the closest one where it does not
     */
    static toLat({ lat, km }: Pick<IScaleBar, 'lat' | 'km'>): number {
        const maxLat = Math.acos(km * (1 + 2 * MARGIN_X) / (Math.PI * GreatCircleUtil.EARTH_RADIUS_KM)) * GeoUtil.RAD_TO_GRAD;
        return Math.max(-maxLat, Math.min(maxLat, lat));
    }

    /**
     * a grid of places covering the texture, row by row from its lower left corner, nx + 1 places per row
     * the rows run along parallels, the columns along meridians, the scale is that of the bar's parallel
     */
    static toGrid(scaleBar: IScaleBar): { nx: number, ny: number, places: [number, number][] } {
        const { lon, km } = scaleBar;
        const lat = ScaleBarUtil.toLat(scaleBar);
        const nx = Math.ceil(km * (1 + 2 * MARGIN_X) / GRID_STEP_KM);
        const ny = Math.max(2, Math.ceil(km * (ABOVE + BELOW) / GRID_STEP_KM));
        const latSpan = km / GreatCircleUtil.EARTH_RADIUS_KM * GeoUtil.RAD_TO_GRAD;
        const lonSpan = latSpan / Math.cos(lat * GeoUtil.GRAD_TO_RAD);
        const places: [number, number][] = [];
        for (let j = 0; j <= ny; j++) {
            const y = lat + (-BELOW + (ABOVE + BELOW) * j / ny) * latSpan;
            for (let i = 0; i <= nx; i++) {
                const x = lon + (-0.5 - MARGIN_X + (1 + 2 * MARGIN_X) * i / nx) * lonSpan;
                places.push([((x + 180) % 360 + 360) % 360 - 180, y]);
            }
        }
        return { nx, ny, places };
    }

    static toTextureSize(): { width: number, height: number } {
        return { width: TEXTURE_WIDTH, height: Math.round(TEXTURE_WIDTH * (ABOVE + BELOW) / (1 + 2 * MARGIN_X)) };
    }

    /**
     * draw the bar white (a material colors it): the outline, every other piece filled, the numbers above
     */
    static draw(context: TScaleBarContext, km: number, fontFamily: string): void {
        const { width, height } = ScaleBarUtil.toTextureSize();
        const length = width / (1 + 2 * MARGIN_X);
        const left = MARGIN_X * length;
        const top = (ABOVE - BAR_HEIGHT / 2) * length;
        const segments = ScaleBarUtil.toSegments(km);
        context.clearRect(0, 0, width, height);
        context.fillStyle = '#ffffff';
        context.strokeStyle = '#ffffff';
        for (let i = 0; i < segments; i += 2) {
            context.fillRect(left + i * length / segments, top, length / segments, BAR_HEIGHT * length);
        }
        // inside of the bar's length, so the outline does not make it longer
        const line = OUTLINE_WIDTH * length;
        context.lineWidth = line;
        context.strokeRect(left + line / 2, top + line / 2, length - line, BAR_HEIGHT * length - line);
        context.font = `${Math.round(FONT_SIZE * length)}px ${fontFamily}`;
        context.textAlign = 'center';
        context.textBaseline = 'alphabetic';
        ScaleBarUtil.toLabels(km).forEach(({ text, at }) => context.fillText(text, left + at * length, top - FONT_GAP * length));
    }

    /**
     * a stored bar, the default for what is not usable
     */
    static sanitize(value: any): IScaleBar {
        const { DEFAULT, LENGTHS_KM } = ScaleBarUtil;
        const placed = Number.isFinite(value?.lon) && Math.abs(value.lon) <= 180 && Number.isFinite(value?.lat) && Math.abs(value.lat) <= 90;
        return {
            lon: placed ? value.lon : DEFAULT.lon,
            lat: placed ? value.lat : DEFAULT.lat,
            km: LENGTHS_KM.includes(value?.km) ? value.km : DEFAULT.km,
        };
    }

    static sanitizeLook(value: any, defaults: IScaleBarLook = ScaleBarUtil.DEFAULT_LOOK): IScaleBarLook {
        return {
            shown: typeof value?.shown === 'boolean' ? value.shown : defaults.shown,
            color: Number.isInteger(value?.color) && value.color >= 0 && value.color <= 0xffffff ? value.color : defaults.color,
            opacity: Number.isFinite(value?.opacity) ? Math.max(0, Math.min(1, value.opacity)) : defaults.opacity,
        };
    }

    static load(): IScaleBar {
        try {
            return ScaleBarUtil.sanitize(JSON.parse(window.localStorage.getItem(ScaleBarUtil.STORAGE_KEY) ?? 'null'));
        } catch {
            return { ...ScaleBarUtil.DEFAULT };
        }
    }

    static save(scaleBar: IScaleBar): void {
        try {
            window.localStorage.setItem(ScaleBarUtil.STORAGE_KEY, JSON.stringify(scaleBar));
        } catch {
            // storage unavailable or full, the bar is back at its default place after a reload
        }
    }

}

import { useEffect, useState } from "react";
import { ICloudLayerLook, TCloudLayer } from "../components/types/ISymbology";
import { AssetUtil } from "./AssetUtil";
import { IStepIndex, IWindStep, WindUtil } from "./WindUtil";

/**
 * the clouds fetched by "npm run fetch:clouds" (see scripts/fetch-wind.js), public/clouds/index.json
 */
export interface ICloudIndex extends IStepIndex {
    source: string;
    /**
     * size of each image: lon -180..180 (exclusive) from the left, lat 90..-90 (inclusive) from the top, like the wind's
     */
    width: number;
    height: number;
    /**
     * red holds the low cloud cover in % times this, green the middle, blue the high
     */
    scale: number;
    steps: IWindStep[];
}

/**
 * a layer of the clouds: the channel of the images it is in, the altitude of its shell and its render order
 */
export interface ICloudLayer {
    key: TCloudLayer;
    channel: 0 | 1 | 2;
    /**
     * meters, about the middle of the layer as GFS bounds it (low below ~2 km, middle ~2 to 7 km, high above)
     */
    altitude: number;
    /**
     * the level of the wind (hPa) that moves the layer between the steps (see CloudComponent), within the layer's heights
     */
    windLevel: number;
    /**
     * low and middle before the wind below the storms (see WindComponent), high after the storms, before the wind at cruising levels
     */
    renderOrder: number;
}

const DIR = 'clouds';

let indexPromise: Promise<ICloudIndex | undefined> | undefined;

/**
 * the default opacities of earlier versions, replaced by CloudUtil.DEFAULT_OPACITY
 */
const FORMER_DEFAULT_OPACITIES: Record<TCloudLayer, number[]> = { low: [0.8, 0.12], middle: [0.7, 0.12], high: [0.5, 0.12] };

const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/**
 * the cloud cover of the instant from GFS, in three layers, each a shell around the globe (see CloudComponent)
 *
 * @author deprojected
 * @since 18.12.2026
 */
export class CloudUtil {

    static readonly LAYERS: ICloudLayer[] = [
        { key: 'low', channel: 0, altitude: 1500, windLevel: 850, renderOrder: 5.2 },
        { key: 'middle', channel: 1, altitude: 4500, windLevel: 500, renderOrder: 5.25 },
        { key: 'high', channel: 2, altitude: 9500, windLevel: 250, renderOrder: 5.45 },
    ];

    /**
     * the opacity of every layer by default, faint, so the three layers together still let the ground show through
     */
    static readonly DEFAULT_OPACITY = 0.2;

    /**
     * the color of every layer by default, white
     */
    static readonly DEFAULT_COLOR = 0xffffff;

    /**
     * all shown, all at DEFAULT_OPACITY, all DEFAULT_COLOR
     */
    static defaults(): Record<TCloudLayer, ICloudLayerLook> {
        return {
            low: { shown: true, opacity: CloudUtil.DEFAULT_OPACITY, color: CloudUtil.DEFAULT_COLOR },
            middle: { shown: true, opacity: CloudUtil.DEFAULT_OPACITY, color: CloudUtil.DEFAULT_COLOR },
            high: { shown: true, opacity: CloudUtil.DEFAULT_OPACITY, color: CloudUtil.DEFAULT_COLOR },
        };
    }

    /**
     * a stored look, the defaults for what is missing; the defaults of earlier versions (80, 70 and 50 %, then 12 %) are taken as not set, so styles saved with them get the current default
     */
    static sanitize(value: any): Record<TCloudLayer, ICloudLayerLook> {
        const defaults = CloudUtil.defaults();
        return Object.fromEntries(CloudUtil.LAYERS.map(({ key }) => [key, {
            shown: typeof value?.[key]?.shown === 'boolean' ? value[key].shown : defaults[key].shown,
            opacity: isFiniteNumber(value?.[key]?.opacity) && !FORMER_DEFAULT_OPACITIES[key].includes(value[key].opacity) ? Math.max(0, Math.min(1, value[key].opacity)) : defaults[key].opacity,
            color: isFiniteNumber(value?.[key]?.color) && value[key].color >= 0 && value[key].color <= 0xffffff ? Math.round(value[key].color) : defaults[key].color,
        }])) as Record<TCloudLayer, ICloudLayerLook>;
    }

    /**
     * whether any layer is shown and there is data for the instant (see WindUtil.toSpan)
     */
    static isShownAt(index: ICloudIndex | undefined, look: Record<TCloudLayer, ICloudLayerLook>, instant: number): boolean {
        return CloudUtil.LAYERS.some(({ key }) => look[key].shown && look[key].opacity > 0) && !!WindUtil.toSpan(index, instant);
    }

    /**
     * the index, loaded once, undefined if there is none (no clouds fetched)
     */
    static loadIndex(): Promise<ICloudIndex | undefined> {
        indexPromise ??= fetch(AssetUtil.url(`${DIR}/index.json`))
            .then(response => response.ok ? response.json() : undefined)
            .then(index => index && Array.isArray(index.steps) && isFiniteNumber(index.scale) ? { ...index, dir: DIR } as ICloudIndex : undefined)
            // the dev server answers a missing file with the app's html
            .catch(() => undefined);
        return indexPromise;
    }

}

/**
 * the cloud index once loaded, undefined while loading or if there is none
 */
export const useCloudIndex = (): ICloudIndex | undefined => {
    const [index, setIndex] = useState<ICloudIndex>();
    useEffect(() => {
        let cancelled = false;
        CloudUtil.loadIndex().then(i => !cancelled && setIndex(i));
        return () => {
            cancelled = true;
        };
    }, []);
    return index;
};

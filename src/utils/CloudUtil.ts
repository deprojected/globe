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
     * all shown, the high clouds (thin cirrus) fainter than the low ones
     */
    static defaults(): Record<TCloudLayer, ICloudLayerLook> {
        return {
            low: { shown: true, opacity: 0.8 },
            middle: { shown: true, opacity: 0.7 },
            high: { shown: true, opacity: 0.5 },
        };
    }

    static sanitize(value: any): Record<TCloudLayer, ICloudLayerLook> {
        const defaults = CloudUtil.defaults();
        return Object.fromEntries(CloudUtil.LAYERS.map(({ key }) => [key, {
            shown: typeof value?.[key]?.shown === 'boolean' ? value[key].shown : defaults[key].shown,
            opacity: isFiniteNumber(value?.[key]?.opacity) ? Math.max(0, Math.min(1, value[key].opacity)) : defaults[key].opacity,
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

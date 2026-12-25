import { IViewState } from "../components/types/IControlsProps";
import { DEFAULT_LAYER_SETTINGS, ILayerSettings, sanitizeLayerSetting } from "../components/types/ILayerSettings";
import { KeyframeStorageUtil } from "./KeyframeStorageUtil";
import { SymbologyUtil } from "./SymbologyUtil";
import { ViewStorageUtil } from "./ViewStorageUtil";
import { WindUtil } from "./WindUtil";

/**
 * the state shown after a (re)load
 */
export interface IInitialState {
    instant: number;
    degS: number;
    flight?: string;
    pathDate?: number;
    view?: IViewState;
}

/**
 * what the user interface keeps in local storage itself: the layer settings, the title and subtitle, and the state after a (re)load
 *
 * @author deprojected
 * @since 24.12.2026
 */
export class UiStorageUtil {

    static readonly LAYERS_STORAGE_KEY = 'globe.layers.v1';
    static readonly TITLE_STORAGE_KEY = 'globe.title.v1';
    static readonly SUBTITLE_STORAGE_KEY = 'globe.subtitle.v1';
    static readonly CAPTURE_SIZE_STORAGE_KEY = 'globe.captureSize.v1';

    static loadText(key: string): string {
        try {
            return window.localStorage.getItem(key) ?? '';
        } catch {
            return '';
        }
    }

    static storeText(key: string, text: string): void {
        try {
            window.localStorage.setItem(key, text);
        } catch {
            // storage unavailable or full, the text is kept until reload
        }
    }

    /**
     * the wind had a switch of its own among the display settings (before that, its time ranges were shown one by one): stored as off, its levels are hidden instead
     * the switch and the ranges are removed from storage then, so this happens once, later calls change nothing
     */
    static migrateWindSwitch(): void {
        try {
            const text = window.localStorage.getItem(UiStorageUtil.LAYERS_STORAGE_KEY);
            const stored = text !== null ? JSON.parse(text) : undefined;
            const legacy = WindUtil.loadLegacyShown();
            const off = stored?.wind === false || (!!stored && typeof stored.wind !== 'boolean' && legacy === false);
            if (off) {
                const symbology = SymbologyUtil.load();
                SymbologyUtil.save({ ...symbology, wind: WindUtil.toHidden(symbology.wind) });
            }
            if (stored && typeof stored === 'object' && 'wind' in stored) {
                delete stored.wind;
                window.localStorage.setItem(UiStorageUtil.LAYERS_STORAGE_KEY, JSON.stringify(stored));
            }
            if (legacy !== undefined) {
                WindUtil.removeLegacyShown();
            }
        } catch {
            // storage unavailable or invalid, the settings load with their defaults
        }
    }

    /**
     * layer visibility from local storage, missing or invalid entries fall back to the defaults
     */
    static loadLayers(): ILayerSettings {
        UiStorageUtil.migrateWindSwitch();
        try {
            const stored = JSON.parse(window.localStorage.getItem(UiStorageUtil.LAYERS_STORAGE_KEY) ?? '{}');
            const layers = { ...DEFAULT_LAYER_SETTINGS };
            (Object.keys(layers) as (keyof ILayerSettings)[]).forEach(key => {
                // booleans for the checkboxes, numbers 0..1 for the sliders, colors
                const value = sanitizeLayerSetting(key, stored?.[key]);
                if (value !== undefined) {
                    (layers as Record<string, unknown>)[key] = value;
                }
            });
            return layers;
        } catch {
            return { ...DEFAULT_LAYER_SETTINGS };
        }
    }

    static saveLayers(layers: ILayerSettings): void {
        try {
            window.localStorage.setItem(UiStorageUtil.LAYERS_STORAGE_KEY, JSON.stringify(layers));
        } catch {
            // storage unavailable or full, the layers fall back to the defaults after reload
        }
    }

    /**
     * the first stored key if there is one, otherwise the last view (curvature and camera) at the current time, otherwise the defaults
     */
    static loadInitialState(): IInitialState {
        const firstKey = KeyframeStorageUtil.load()[0];
        if (firstKey) {
            return {
                instant: firstKey.instant,
                degS: firstKey.degS,
                flight: firstKey.flight,
                pathDate: firstKey.pathDate,
                view: { position: firstKey.position, target: firstKey.target },
            };
        }
        const stored = ViewStorageUtil.load();
        return {
            instant: Date.now(),
            degS: stored?.degS ?? 180.00,
            view: stored ? { position: stored.position, target: stored.target } : undefined,
        };
    }

}

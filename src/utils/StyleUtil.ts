import { IFillSymbol, IGeoJsonLayer, TBuiltInLayer, TGeoJsonLayerKind } from "../components/types/IGeoJsonLayer";
import { DEFAULT_LAYER_SETTINGS, ILayerSettings } from "../components/types/ILayerSettings";
import { GeoJsonLayerUtil, TGeoJsonLayerStyle } from "./GeoJsonLayerUtil";
import { ObjectUtil } from "./ObjectUtil";
import { TLabelStyles } from "../components/types/ILabelSymbol";
import { LabelSymbolUtil } from "./LabelSymbolUtil";
import { TRouteStyles } from "../components/types/IRouteSymbol";
import { RouteSymbolUtil } from "./RouteSymbolUtil";

/**
 * the display settings a style holds, the rotation is not among them (it changes how the globe moves, not how it looks)
 */
export const STYLE_DISPLAY_KEYS = ['dayNight', 'terminator', 'atmosphere', 'axis', 'reliefHeight', 'reliefShading', 'wash'] as const;
export type TStyleDisplayKey = typeof STYLE_DISPLAY_KEYS[number];
export type TStyleDisplay = Pick<ILayerSettings, TStyleDisplayKey>;

/**
 * how a layer looks: its style without the label field (which names features, it does not change how they are drawn)
 */
export type TLayerLook = Omit<TGeoJsonLayerStyle, 'labelField'>;

/**
 * the look of one layer in a style: a built-in layer by its id, an uploaded one by its file name and kind (applied when a layer of that name and kind is loaded)
 */
export interface IStyleLayer {
    builtIn?: TBuiltInLayer;
    fileName?: string;
    /**
     * the kind of an uploaded layer, its look holds a symbol for that kind
     */
    kind?: TGeoJsonLayerKind;
    visible: boolean;
    look: TLayerLook;
}

/**
 * a named look of the globe: display settings and the look of the layers, never their data
 */
export interface IStyle {
    id: string;
    name: string;
    /**
     * set for the styles that come with the app, they can not be changed or deleted
     */
    builtIn?: boolean;
    display: TStyleDisplay;
    layers: IStyleLayer[];
    /**
     * the base symbols of the labels per kind (what single labels change is not part of a style), not set in styles saved before labels had symbols, those keep the labels as they are
     */
    labels?: TLabelStyles;
    /**
     * the base symbols of the routes of flights and great circles (what single routes change is not part of a style), not set in styles saved before routes had symbols, those keep the routes as they are
     */
    routes?: TRouteStyles;
}

const STORAGE_KEY = 'globe.styles.v1';
/**
 * the id of the style chosen last
 */
const ACTIVE_STORAGE_KEY = 'globe.style.v1';
/**
 * marks an exported style file
 */
const FILE_TYPE = 'globe-style';
const FILE_VERSION = 1;

const toLook = (style: TGeoJsonLayerStyle): TLayerLook => {
    const { labelField, ...look } = style;
    return look;
};

const builtInLayers = (overrides: Partial<Record<TBuiltInLayer, { visible?: boolean, look?: Partial<TLayerLook> }>> = {}): IStyleLayer[] =>
    (Object.keys(GeoJsonLayerUtil.BUILT_IN) as TBuiltInLayer[]).map(builtIn => ({
        builtIn,
        visible: overrides[builtIn]?.visible ?? true,
        look: { ...toLook(GeoJsonLayerUtil.builtInStyle(builtIn)), ...overrides[builtIn]?.look },
    }));

/**
 * json with object keys sorted, so equal styles give equal text whatever order their keys were set in
 */
const stableStringify = (value: unknown): string => JSON.stringify(value, (_key, v) => v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]]))
    : v);

/**
 * the layer of a style a layer on the globe takes its look from
 */
const findStyleLayer = (style: IStyle, layer: IGeoJsonLayer): IStyleLayer | undefined => layer.builtIn
    ? style.layers.find(s => s.builtIn === layer.builtIn)
    : style.layers.find(s => !s.builtIn && s.fileName === layer.fileName && s.kind === GeoJsonLayerUtil.kindOf(layer));

const KINDS: TGeoJsonLayerKind[] = ['point', 'line', 'polygon'];

/**
 * named looks of the globe, saved in the browser, exported and imported as json files, two of them come with the app
 *
 * @author deprojected
 * @since 12.12.2026
 */
export class StyleUtil {

    /**
     * the styles that come with the app
     * satellite: the look of the photographic globe with day and night, the layers in their default style
     * atlas: a globe on a desk, daylight everywhere and glossy, the countries in map colors with a band along their borders
     */
    static readonly BUILT_IN: IStyle[] = [
        {
            id: 'satellite',
            name: 'satellite',
            builtIn: true,
            display: { ...ObjectUtil.pick(DEFAULT_LAYER_SETTINGS, STYLE_DISPLAY_KEYS) },
            layers: builtInLayers(),
            labels: LabelSymbolUtil.defaults(),
            routes: RouteSymbolUtil.defaults(),
        },
        {
            id: 'atlas',
            name: 'atlas',
            builtIn: true,
            display: { dayNight: false, terminator: false, atmosphere: false, axis: false, reliefHeight: 0.15, reliefShading: 0.25, wash: 0.9 },
            layers: builtInLayers({
                countries: {
                    look: {
                        field: 'mapcolor',
                        scheme: 'pastel',
                        symbol: {
                            ...GeoJsonLayerUtil.builtInStyle('countries').symbol as IFillSymbol,
                            opacity: 0.2,
                            bandOpacity: 0.8,
                            bandWidth: 150,
                            outline: { color: GeoJsonLayerUtil.toOutlineColor(0xaaaaaa), opacity: 0.5, width: 1, dashed: false },
                        },
                    },
                },
                cities: { visible: false },
            }),
            labels: LabelSymbolUtil.defaults(),
            routes: RouteSymbolUtil.defaults(),
        },
    ];

    static readonly DEFAULT_ID = 'satellite';

    /**
     * the current look as a style
     */
    static capture(name: string, layers: ILayerSettings, geoJsonLayers: IGeoJsonLayer[], labels?: TLabelStyles, routes?: TRouteStyles): IStyle {
        return {
            ...(routes ? { routes: JSON.parse(JSON.stringify(routes)) as TRouteStyles } : {}),
            ...(labels ? { labels: JSON.parse(JSON.stringify(labels)) as TLabelStyles } : {}),
            id: ObjectUtil.createId(),
            name,
            display: { ...ObjectUtil.pick(layers, STYLE_DISPLAY_KEYS) },
            layers: geoJsonLayers.map(layer => {
                const { id, fileName, builtIn, features, visible, labelField, ...look } = layer;
                return builtIn ? { builtIn, visible, look } : { fileName, kind: GeoJsonLayerUtil.kindOf(layer), visible, look };
            }),
        };
    }

    /**
     * the settings and layers with a style applied: its display settings, and the look of every layer it has one for (layers it has none for keep theirs)
     */
    static apply(style: IStyle, layers: ILayerSettings, geoJsonLayers: IGeoJsonLayer[]): { layers: ILayerSettings, geoJsonLayers: IGeoJsonLayer[] } {
        return {
            layers: { ...layers, ...style.display },
            geoJsonLayers: geoJsonLayers.map(layer => {
                const styleLayer = findStyleLayer(style, layer);
                return styleLayer ? { ...layer, ...styleLayer.look, visible: styleLayer.visible } : layer;
            }),
        };
    }

    /**
     * the base symbols of the labels with a style applied, those given if the style has none
     */
    static applyLabels(style: IStyle, labels: TLabelStyles): TLabelStyles {
        return style.labels ? JSON.parse(JSON.stringify(style.labels)) : labels;
    }

    /**
     * the base symbols of the routes with a style applied, those given if the style has none
     */
    static applyRoutes(style: IStyle, routes: TRouteStyles): TRouteStyles {
        return style.routes ? JSON.parse(JSON.stringify(style.routes)) : routes;
    }

    /**
     * true if the globe looks as the style says (applying it would change nothing)
     * @param labels the base symbols of the labels, compared if given and the style has them
     * @param routes the base symbols of the routes, likewise
     */
    static isApplied(style: IStyle, layers: ILayerSettings, geoJsonLayers: IGeoJsonLayer[], labels?: TLabelStyles, routes?: TRouteStyles): boolean {
        if (labels && style.labels && stableStringify(style.labels) !== stableStringify(labels)) {
            return false;
        }
        if (routes && style.routes && stableStringify(style.routes) !== stableStringify(routes)) {
            return false;
        }
        const applied = StyleUtil.apply(style, layers, geoJsonLayers);
        const toText = (l: ILayerSettings, g: IGeoJsonLayer[]) => stableStringify({
            display: ObjectUtil.pick(l, STYLE_DISPLAY_KEYS),
            layers: g.map(({ features, ...rest }) => rest),
        });
        return toText(applied.layers, applied.geoJsonLayers) === toText(layers, geoJsonLayers);
    }

    /**
     * a stored or imported style, validated, undefined if it is not usable
     */
    static sanitize(value: any): IStyle | undefined {
        if (!value || typeof value !== 'object' || typeof value.name !== 'string' || value.name.trim().length === 0) {
            return undefined;
        }
        const display = { ...ObjectUtil.pick(DEFAULT_LAYER_SETTINGS, STYLE_DISPLAY_KEYS) };
        STYLE_DISPLAY_KEYS.forEach(key => {
            const stored = value.display?.[key];
            if (typeof display[key] === 'boolean' && typeof stored === 'boolean') {
                (display as Record<string, unknown>)[key] = stored;
            } else if (typeof display[key] === 'number' && typeof stored === 'number' && Number.isFinite(stored)) {
                (display as Record<string, unknown>)[key] = Math.max(0, Math.min(1, stored));
            }
        });
        const layers: IStyleLayer[] = (Array.isArray(value.layers) ? value.layers : []).flatMap((layer: any): IStyleLayer[] => {
            const builtIn = typeof layer?.builtIn === 'string' && layer.builtIn in GeoJsonLayerUtil.BUILT_IN ? layer.builtIn as TBuiltInLayer : undefined;
            const fileName = typeof layer?.fileName === 'string' ? layer.fileName : undefined;
            if (!builtIn && !fileName) {
                return [];
            }
            const visible = typeof layer.visible === 'boolean' ? layer.visible : true;
            if (builtIn) {
                return [{ builtIn, visible, look: toLook(GeoJsonLayerUtil.sanitizeStyle(layer.look, builtIn)) }];
            }
            // stored before layers had a single kind: a look for every kind, each with its symbol from the settings the look had for all kinds
            const kinds = KINDS.includes(layer.kind) ? [layer.kind as TGeoJsonLayerKind] : KINDS;
            return kinds.map(kind => ({ fileName, kind, visible, look: toLook(GeoJsonLayerUtil.sanitizeStyle(layer.look, undefined, kind)) }));
        });
        return {
            id: typeof value.id === 'string' ? value.id : ObjectUtil.createId(),
            name: value.name.trim(),
            display,
            layers,
            ...(value.labels && typeof value.labels === 'object' ? { labels: LabelSymbolUtil.sanitize(value.labels) } : {}),
            ...(value.routes && typeof value.routes === 'object' ? { routes: RouteSymbolUtil.sanitize(value.routes) } : {}),
        };
    }

    /**
     * the styles saved in this browser (not the built-in ones)
     */
    static load(): IStyle[] {
        try {
            const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '[]');
            return Array.isArray(stored) ? stored.map(StyleUtil.sanitize).filter((s): s is IStyle => !!s) : [];
        } catch {
            return [];
        }
    }

    /**
     * @returns false if the styles could not be stored
     */
    static save(styles: IStyle[]): boolean {
        try {
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify(styles.filter(s => !s.builtIn)));
            return true;
        } catch {
            return false;
        }
    }

    static loadActiveId(): string {
        try {
            return window.localStorage.getItem(ACTIVE_STORAGE_KEY) ?? StyleUtil.DEFAULT_ID;
        } catch {
            return StyleUtil.DEFAULT_ID;
        }
    }

    static saveActiveId(id: string): void {
        try {
            window.localStorage.setItem(ACTIVE_STORAGE_KEY, id);
        } catch {
            // the choice is only a convenience
        }
    }

    /**
     * the style as the text of an exported file
     */
    static toFileText(style: IStyle): string {
        const { id, builtIn, ...rest } = style;
        return JSON.stringify({ type: FILE_TYPE, version: FILE_VERSION, ...rest }, null, 2);
    }

    /**
     * a style from the text of an exported file, with a new id, throws if the text is not a style
     */
    static fromFileText(text: string): IStyle {
        const value = JSON.parse(text);
        if (value?.type !== FILE_TYPE) {
            throw new Error('not a style file');
        }
        const style = StyleUtil.sanitize({ ...value, id: undefined });
        if (!style) {
            throw new Error('the style has no name');
        }
        return style;
    }

    /**
     * a file name for an exported style, i.e. "globe-style-atlas.json"
     */
    static toFileName(style: IStyle): string {
        return `globe-style-${style.name.trim().replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'style'}.json`;
    }

}

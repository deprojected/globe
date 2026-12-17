import { IGeoJsonLayer, TBuiltInLayer, TGeoJsonLayerKind } from "../components/types/IGeoJsonLayer";
import { DEFAULT_LAYER_SETTINGS, ILayerSettings, sanitizeLayerSetting } from "../components/types/ILayerSettings";
import { GeoJsonLayerUtil, TGeoJsonLayerStyle } from "./GeoJsonLayerUtil";
import { ObjectUtil } from "./ObjectUtil";

/**
 * the display settings a style holds, the rotation is not among them (it changes how the globe moves, not how it looks)
 */
export const STYLE_DISPLAY_KEYS = ['dayNight', 'terminator', 'atmosphere', 'axis', 'reliefHeight', 'reliefShading', 'wash', 'washColor'] as const;
export type TStyleDisplayKey = typeof STYLE_DISPLAY_KEYS[number];
export type TStyleDisplay = Pick<ILayerSettings, TStyleDisplayKey>;

/**
 * how a layer looks: its style without the label field and the order of the names (which belong to its data, they do not change how features are drawn)
 */
export type TLayerLook = Omit<TGeoJsonLayerStyle, 'labelField' | 'labelRank'>;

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
    const { labelField, labelRank, ...look } = style;
    return look;
};

const builtInLayers = (overrides: Partial<Record<TBuiltInLayer, { visible?: boolean, look?: Partial<TLayerLook> }>> = {}): IStyleLayer[] =>
    (Object.keys(GeoJsonLayerUtil.BUILT_IN) as TBuiltInLayer[]).map(builtIn => ({
        builtIn,
        visible: overrides[builtIn]?.visible ?? GeoJsonLayerUtil.BUILT_IN[builtIn].visible ?? true,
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
     * atlas: a globe on a desk, daylight everywhere and glossy, the countries in map colors with a band along their borders, dark cities, rivers in dark blue by rank, the names of all layers on the ground (the oceans' and rivers' in dark blue, the graticule's and circles' on their lines)
     */
    static readonly BUILT_IN: IStyle[] = [
        {
            id: 'satellite',
            name: 'satellite',
            builtIn: true,
            display: { ...ObjectUtil.pick(DEFAULT_LAYER_SETTINGS, STYLE_DISPLAY_KEYS) },
            layers: builtInLayers(),
        },
        {
            id: 'atlas',
            name: 'atlas',
            builtIn: true,
            display: { dayNight: false, terminator: false, atmosphere: true, axis: false, reliefHeight: 0.15, reliefShading: 0.25, wash: 0.9, washColor: 0xffffff },
            layers: builtInLayers({
                cities: {
                    look: {
                        symbol: { type: 'point', color: 0x5f5f5d, opacity: 0.35, size: 4, bandOpacity: 0.75, bandWidth: 20 },
                        scheme: 'bold', reversed: false, overrides: {}, opacity: 1, nightDim: true,
                        areaLabels: { type: 'areaText', shown: true, font: 'serif', fontStyle: 'plain', color: 0x3c3c3c, opacity: 0.5, size: 75, offset: 0.75 },
                    },
                },
                circles: {
                    look: {
                        symbol: { type: 'line', color: 0xffffff, opacity: 0.35, width: 1, dashed: true, bandOpacity: 0.5, bandWidth: 0 },
                        field: 'type', scheme: 'bold', reversed: false,
                        overrides: { 'tropic': { color: 0xffffff }, 'polar circle': { color: 0xa0a0a0 } },
                        opacity: 1, nightDim: true,
                        areaLabels: { type: 'areaText', shown: true, font: 'serif', fontStyle: 'italic', color: 0x646464, opacity: 0.5, size: 120, offset: 0 },
                    },
                },
                graticule: {
                    look: {
                        symbol: { type: 'line', color: 0xffffff, opacity: 0.15, width: 1, dashed: false, bandOpacity: 0.5, bandWidth: 0 },
                        field: 'type', scheme: 'bold', reversed: false,
                        overrides: { '15°': { color: 0xadadad, opacity: 0.3 }, '5°': { color: 0xadadad, opacity: 0.1 } },
                        opacity: 1, nightDim: true,
                        areaLabels: { type: 'areaText', shown: true, font: 'serif', fontStyle: 'italic', color: 0x646464, opacity: 0.5, size: 120, offset: 0 },
                    },
                },
                rivers: {
                    look: {
                        symbol: { type: 'line', color: 0x325167, opacity: 0.25, width: 1, dashed: false, bandOpacity: 0.15, bandWidth: 50 },
                        field: 'scalerank', scheme: 'bold', reversed: false,
                        overrides: {
                            '0': { color: 0x2d3976, opacity: 0.5, width: 1 },
                            '1': { color: 0x2d3976, opacity: 0.45, width: 1 },
                            '2': { color: 0x2d3976, opacity: 0.4, width: 1 },
                            '3': { color: 0x2d3976, opacity: 0.35 },
                            '4': { color: 0x2d3976, opacity: 0.3, dashed: false },
                            '5': { color: 0x2d3976, opacity: 0.25 },
                        },
                        opacity: 0.5, nightDim: true,
                        // on their lines, dark blue
                        areaLabels: { type: 'areaText', shown: true, font: 'serif', fontStyle: 'italic', color: 0x1a2247, opacity: 0.5, size: 60, offset: 0 },
                    },
                },
                countries: {
                    look: {
                        symbol: {
                            type: 'fill', color: 0xaaaaaa, opacity: 0.33, bandOpacity: 0.75, bandWidth: 200,
                            outline: { color: 0xbfbfbf, opacity: 0.33, width: 1, dashed: false },
                            outlineFromFill: true,
                        },
                        field: 'mapcolor', scheme: 'pastel', reversed: false, overrides: {}, opacity: 1, nightDim: true,
                        // names on the ground, dark and faint like print
                        areaLabels: { type: 'areaText', shown: true, font: 'serif', fontStyle: 'plain', color: 0x3c3c3c, opacity: 0.55, size: 250, offset: 0.75 },
                    },
                },
                oceans: {
                    look: {
                        // only the names, in dark blue
                        areaLabels: { type: 'areaText', shown: true, font: 'serif', fontStyle: 'plain', color: 0x1b2246, opacity: 0.5, size: 250, offset: 0.75 },
                    },
                },
            }),
        },
    ];

    static readonly DEFAULT_ID = 'satellite';

    /**
     * the current look as a style
     */
    static capture(name: string, layers: ILayerSettings, geoJsonLayers: IGeoJsonLayer[]): IStyle {
        return {
            id: ObjectUtil.createId(),
            name,
            display: { ...ObjectUtil.pick(layers, STYLE_DISPLAY_KEYS) },
            layers: geoJsonLayers.map(layer => {
                const { id, fileName, builtIn, features, visible, labelField, labelRank, ...look } = layer;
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
     * true if the globe looks as the style says (applying it would change nothing)
     */
    static isApplied(style: IStyle, layers: ILayerSettings, geoJsonLayers: IGeoJsonLayer[]): boolean {
        const applied = StyleUtil.apply(style, layers, geoJsonLayers);
        // an outline taking its fill's color does not use its own, it may differ (i.e. derived by an earlier lightening) and change nothing
        const toComparable = ({ features, ...rest }: IGeoJsonLayer) => rest.symbol.type === 'fill' && rest.symbol.outlineFromFill
            ? { ...rest, symbol: { ...rest.symbol, outline: { ...rest.symbol.outline, color: 0 } } }
            : rest;
        const toText = (l: ILayerSettings, g: IGeoJsonLayer[]) => stableStringify({
            display: ObjectUtil.pick(l, STYLE_DISPLAY_KEYS),
            layers: g.map(toComparable),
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
            // a style saved before a setting existed takes its default
            const stored = sanitizeLayerSetting(key, value.display?.[key]);
            if (stored !== undefined) {
                (display as Record<string, unknown>)[key] = stored;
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

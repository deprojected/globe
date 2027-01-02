import { IGeoJsonLayer, TBuiltInLayer, TGeoJsonLayerKind } from "../components/types/IGeoJsonLayer";
import { DEFAULT_LAYER_SETTINGS, ILayerSettings, sanitizeLayerSetting, withSwitches } from "../components/types/ILayerSettings";
import { GeoJsonLayerUtil, TGeoJsonLayerStyle } from "./GeoJsonLayerUtil";
import { CompassRoseUtil } from "./CompassRoseUtil";
import { DateLineUtil } from "./DateLineUtil";
import { LatitudeCircleUtil } from "./LatitudeCircleUtil";
import { ElevationUtil } from "./ElevationUtil";
import { ObjectUtil } from "./ObjectUtil";
import { ICloudLayerLook, ISymbology } from "../components/types/ISymbology";
import { CloudUtil } from "./CloudUtil";
import { WindUtil } from "./WindUtil";
import { ScaleBarUtil } from "./ScaleBarUtil";
import { SymbologyUtil } from "./SymbologyUtil";
import { IFlightTrack } from "../components/types/IFlightTrack";
import { IGroundLabel } from "../components/types/IGroundLabel";
import { IGreatCircle } from "../components/types/IGreatCircle";
import { ITriangle } from "../components/types/ITriangle";
import { IBuffer } from "../components/types/IBuffer";
import { ISunPath } from "../components/types/ISunPath";
import { IEclipseItem } from "../components/types/IEclipseItem";
import { EclipseUtil, IEclipse } from "./EclipseUtil";

/**
 * the display settings a style holds, the rotation is not among them (it changes how the globe moves, not how it looks)
 */
export const STYLE_DISPLAY_KEYS = ['dayNight', 'terminator', 'atmosphere', 'gloss', 'axis', 'storms', 'reliefHeight', 'reliefShading', 'wash', 'washColor', 'grain', 'tintsShown', 'tints', 'waterlinesShown', 'waterlines', 'waterlineColor', 'waterlinesHatched', 'cartouche'] as const;
export type TStyleDisplayKey = typeof STYLE_DISPLAY_KEYS[number];
/**
 * the storms are missing in styles saved before they were part of them, such a style leaves them as they are
 */
export type TStyleDisplay = Pick<ILayerSettings, Exclude<TStyleDisplayKey, 'storms'>> & Partial<Pick<ILayerSettings, 'storms'>>;

/**
 * how a layer looks: its symbols and its names (the label field and their order included)
 */
export type TLayerLook = TGeoJsonLayerStyle;

/**
 * the look of one layer in a style: a built-in layer by its id, an uploaded one by its file name and kind (applied when a layer of that name and kind is loaded), a drawn group by its name and kind
 */
export interface IStyleLayer {
    builtIn?: TBuiltInLayer;
    fileName?: string;
    /**
     * true for a drawn group, so it is told apart from a file of the same name
     */
    drawn?: boolean;
    /**
     * the kind of an uploaded layer, its look holds a symbol for that kind
     */
    kind?: TGeoJsonLayerKind;
    visible: boolean;
    look: TLayerLook;
}

/**
 * which elements of the content a style shows, by what identifies them across browsers where it can
 * elements a style does not know are shown, eclipses only where the style lists them (the wind is a display setting)
 */
export interface IStyleVisibility {
    /**
     * by file name, so the same kml dropped again is shown or hidden alike
     */
    flights: Record<string, boolean>;
    /**
     * labels, great circles, triangles, buffers and sun paths by their id (they are placed in this browser)
     */
    labels: Record<string, boolean>;
    circles: Record<string, boolean>;
    triangles: Record<string, boolean>;
    buffers: Record<string, boolean>;
    sunPaths: Record<string, boolean>;
    /**
     * the eclipses shown
     */
    eclipses: Pick<IEclipse, 'body' | 'kind' | 'peak'>[];
}

/**
 * everything a style decides about: the display settings, the geojson layers (their look and visibility), the symbology, and the visibility of the other content
 */
export interface IStyleState {
    layers: ILayerSettings;
    geoJsonLayers: IGeoJsonLayer[];
    symbology: ISymbology;
    flights: IFlightTrack[];
    labels: IGroundLabel[];
    circles: IGreatCircle[];
    triangles: ITriangle[];
    buffers: IBuffer[];
    sunPaths: ISunPath[];
    eclipses: IEclipseItem[];
}

/**
 * a named look of the globe: display settings, the look and visibility of the layers, the look of the items of the content (see ISymbology) and which of them are shown, never their data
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
    symbology: ISymbology;
    visibility: IStyleVisibility;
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

/**
 * the wind of the styles with a dark globe: faint, light grey particles moving far per step, fainter towards the ground, so the clouds stay in front
 */
const LIGHT_WIND: ISymbology['wind'] = {
    '250': { opacity: 0.09, advance: 5 },
    '500': { opacity: 0.06, advance: 5, color: 0xdcdcdc, shown: true },
    '850': { opacity: 0.03, advance: 5, color: 0xbebebe, shown: true },
};

/**
 * the default look of the clouds but hidden, so they look right as soon as they are switched on, in one color where the default ones would not show on the style's ground
 */
const hiddenClouds = (color?: number): ISymbology['cloud'] => {
    const { low, middle, high } = CloudUtil.defaults();
    const hide = (look: ICloudLayerLook): ICloudLayerLook => ({ ...look, shown: false, color: color ?? look.color });
    return { low: hide(low), middle: hide(middle), high: hide(high) };
};

const builtInVisible = (builtIn: TBuiltInLayer): boolean => GeoJsonLayerUtil.BUILT_IN[builtIn].visible ?? true;

/**
 * what a built-in style sets for the built-in layers, their defaults for the rest
 */
type TLayerOverrides = Partial<Record<TBuiltInLayer, { visible?: boolean, look?: Partial<TLayerLook> }>>;

const builtInLayers = (overrides: TLayerOverrides = {}): IStyleLayer[] =>
    (Object.keys(GeoJsonLayerUtil.BUILT_IN) as TBuiltInLayer[]).map(builtIn => ({
        builtIn,
        visible: overrides[builtIn]?.visible ?? builtInVisible(builtIn),
        look: { ...GeoJsonLayerUtil.builtInStyle(builtIn), ...overrides[builtIn]?.look },
    }));

/**
 * the layers of atlas, and of physical but for the countries: dark, printed on a bright globe
 */
const ATLAS_LAYERS: TLayerOverrides = {
    cities: {
        look: {
            symbol: { type: 'point', color: 0x5f5f5d, opacity: 0.35, size: 4, bandOpacity: 0.75, bandWidth: 20 },
            scheme: 'bold', reversed: false, overrides: {}, opacity: 1, nightDim: true,
            areaLabels: { type: 'areaText', shown: true, font: 'serif', fontStyle: 'plain', color: 0x3c3c3c, opacity: 0.5, size: 75, offset: 0.75 },
        },
    },
    // dark blue like the names of the oceans, its own name beside it
    dateline: {
        visible: true,
        look: {
            symbol: { type: 'line', color: 0x1b2246, opacity: 0.3, width: 1.5, dashed: true, bandOpacity: 0.5, bandWidth: 0 },
            areaLabels: { type: 'areaText', shown: true, font: 'serif', fontStyle: 'italic', color: 0x1b2246, opacity: 0.6, size: 120, offset: 0.75 },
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
    // hidden, once shown brown and blue like print
    contours: {
        look: {
            symbol: { type: 'line', color: 0x6b4526, opacity: 0.4, width: 1, dashed: false, bandOpacity: 0.5, bandWidth: 0 },
            areaLabels: { type: 'areaText', shown: true, font: 'serif', fontStyle: 'italic', color: 0x5a3a20, opacity: 0.7, size: 60, offset: 0 },
        },
    },
    depths: {
        look: {
            symbol: { type: 'line', color: 0x24527f, opacity: 0.35, width: 1, dashed: false, bandOpacity: 0.5, bandWidth: 0 },
            areaLabels: { type: 'areaText', shown: true, font: 'serif', fontStyle: 'italic', color: 0x1b2246, opacity: 0.6, size: 60, offset: 0 },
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
            // only the names, in dark blue, italic and smaller than those of the countries, as water is named on maps
            areaLabels: { type: 'areaText', shown: true, font: 'serif', fontStyle: 'italic', color: 0x1b2246, opacity: 0.5, size: 175, offset: 0.75 },
        },
    },
};

const ATLAS_SYMBOLOGY: ISymbology = {
    ...SymbologyUtil.defaults(),
    // hidden, once shown faint, nearly black particles moving far per step, dark on the bright globe
    wind: {
        '250': { opacity: 0.06, advance: 5, color: 0x171711, shown: false },
        '500': { opacity: 0.04, advance: 5, color: 0x171711, shown: false },
        '850': { opacity: 0.02, advance: 5, color: 0x17170e, shown: false },
    },
    // hidden as well, once shown black instead of the default colors, shadows on the bright globe rather than white over it
    cloud: hiddenClouds(0x000000),
    // printed in the dark blue of the oceans' names
    scaleBar: { shown: true, color: 0x1b2246, opacity: 0.5, km: 2000 },
    tintKey: { shown: true, color: 0x1b2246, opacity: 0.9, km: 1500 },
    compassRose: { shown: true, color: 0x1b2246, opacity: 0.35, lineOpacity: 0.15, km: 1500, reachKm: CompassRoseUtil.TO_LAND },
    hourDial: { shown: true, color: 0x1b2246, opacity: 0.6, km: 1300 },
    mountains: { shown: false, color: 0x1b2246, opacity: 0.6, km: 250, motion: 0.5 },
    creatures: { shown: false, color: 0x1b2246, opacity: 0.6, km: 1000, motion: 0.5 },
};

/**
 * vintage: brown ink on parchment, a dull red for the date line
 */
const INK = 0x3d2614;
const FADED_INK = 0x6b4a2a;
const PARCHMENT = 0xe3c48d;
const PARCHMENT_LAND = 0xd3ab6b;
const RED_INK = 0x8a2a1c;

const inkNames = (size: number, opacity: number, fontStyle: 'plain' | 'italic', offset: number): TLayerLook['areaLabels'] =>
    ({ type: 'areaText', shown: true, font: 'fell', fontStyle, color: INK, opacity, size, offset });

const inkLines = (opacity: number): TLayerLook['symbol'] =>
    ({ type: 'line', color: FADED_INK, opacity, width: 1, dashed: false, bandOpacity: 0.5, bandWidth: 0 });

/**
 * the layers of vintage, all in ink, land and sea filled like paper, as the satellite image would show through the wash
 */
const VINTAGE_LAYERS: TLayerOverrides = {
    // the land in one color, its borders and names off
    countries: {
        look: {
            symbol: {
                type: 'fill', color: PARCHMENT_LAND, opacity: 0.85, bandOpacity: 0, bandWidth: 120,
                outline: { color: INK, opacity: 0, width: 1.5, dashed: false },
                outlineFromFill: false,
            },
            areaLabels: { ...inkNames(250, 0.85, 'plain', 0.75), shown: false },
        },
    },
    // named in latin, as on maps of those days
    oceans: {
        look: {
            labelField: 'latin',
            symbol: {
                type: 'fill', color: PARCHMENT, opacity: 1, bandOpacity: 0, bandWidth: 0,
                outline: { color: PARCHMENT, opacity: 0, width: 1, dashed: false },
                outlineFromFill: false,
            },
            areaLabels: inkNames(180, 0.75, 'italic', 0.75),
        },
    },
    // hidden: too many names between the mountains
    cities: {
        visible: false,
        look: {
            symbol: { type: 'point', color: INK, opacity: 0.6, size: 4, bandOpacity: 0.75, bandWidth: 20 },
            areaLabels: inkNames(75, 0.7, 'plain', 0.75),
        },
    },
    rivers: { look: { symbol: inkLines(0.4), areaLabels: { ...inkNames(60, 0.6, 'italic', 0), shown: false } } },
    circles: { look: { labelField: LatitudeCircleUtil.LATIN_FIELD, symbol: { type: 'line', color: RED_INK, opacity: 0.45, width: 1, dashed: true, bandOpacity: 0.5, bandWidth: 0 }, overrides: { 'tropic': { color: 0x978059, opacity: 0.4 }, 'polar circle': { color: 0xa0a0a0 } }, areaLabels: inkNames(120, 0.6, 'italic', 0) } },
    graticule: { look: { symbol: inkLines(0.18), overrides: { '15°': { color: 0xffffff }, '5°': { color: 0x6c6c6c } }, areaLabels: { ...inkNames(120, 0.5, 'italic', 0), shown: false } } },
    // hidden, there was none in the days of such maps, nor the lines of equal elevation
    dateline: { look: { labelField: DateLineUtil.LATIN_FIELD, symbol: { type: 'line', color: RED_INK, opacity: 0.5, width: 1.5, dashed: true, bandOpacity: 0.5, bandWidth: 0 }, areaLabels: inkNames(120, 0.6, 'italic', 0.75) } },
    contours: { look: { symbol: inkLines(0.4), areaLabels: inkNames(60, 0.6, 'italic', 0) } },
    depths: { look: { symbol: inkLines(0.35), areaLabels: inkNames(60, 0.6, 'italic', 0) } },
};

/**
 * every element shown, no eclipse
 */
const emptyVisibility = (): IStyleVisibility => ({ flights: {}, labels: {}, circles: {}, triangles: {}, buffers: {}, sunPaths: {}, eclipses: [] });

const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

const sanitizeFlags = (value: unknown): Record<string, boolean> => value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).filter(([, v]) => typeof v === 'boolean'))
    : {};

const sanitizeVisibility = (value: any): IStyleVisibility => ({
    flights: sanitizeFlags(value?.flights),
    labels: sanitizeFlags(value?.labels),
    circles: sanitizeFlags(value?.circles),
    triangles: sanitizeFlags(value?.triangles),
    buffers: sanitizeFlags(value?.buffers),
    sunPaths: sanitizeFlags(value?.sunPaths),
    eclipses: (Array.isArray(value?.eclipses) ? value.eclipses : [])
        .filter((e: any) => (e?.body === 'solar' || e?.body === 'lunar') && typeof e.kind === 'string' && isFiniteNumber(e.peak))
        .map((e: any) => ({ body: e.body, kind: e.kind, peak: e.peak })),
});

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
    : style.layers.find(s => !s.builtIn && !!s.drawn === !!layer.drawn && s.fileName === layer.fileName && s.kind === GeoJsonLayerUtil.kindOf(layer));

const KINDS: TGeoJsonLayerKind[] = ['point', 'line', 'polygon'];

/**
 * a style as stored, the label field and the order of the names null where none is chosen, so they do not fall back to the defaults of a built-in layer when loaded
 */
const toStored = (style: IStyle) => ({
    ...style,
    layers: style.layers.map(layer => ({ ...layer, look: { ...layer.look, labelField: layer.look.labelField ?? null, labelRank: layer.look.labelRank ?? null } })),
});

/**
 * named looks of the globe, saved in the browser, exported and imported as json files, five of them come with the app
 *
 * @author deprojected
 * @since 12.12.2026
 */
export class StyleUtil {

    /**
     * the styles that come with the app
     * satellite: the look of the photographic globe with day and night, the layers in their default style, the storms and the wind shown, the wind faint at all levels
     * atlas: a globe on a desk, daylight everywhere and glossy, the countries in map colors with a band along their borders, waterlines along the coasts, dark cities, rivers in dark blue by rank, the names of all layers on the ground (the oceans' and rivers' in dark blue, the graticule's and circles' on their lines), the wind and the clouds hidden, faint and dark once they are shown
     * physical: atlas colored by elevation (see HypsometricUtil) with its key, contours and depth lines along the steps, the countries as thin borders without fills
     * vintage: an old map in brown ink on parchment with a paper grain, written in an old typeface, the frame info in a cartouche (see CartoucheUtil), the mountains drawn as small peaks (see MountainUtil), ships and creatures on the seas (see CreatureUtil), hatched coasts, the seas, tropics and polar circles named in latin, land and sea in plain fills instead of the image, no cities, no borders and no names of countries
     * slate: a reduced display, the land plain grey on dark blue water, no color image, the terrain to scale, day and night, no names and no weather
     */
    /**
     * the "type" of an exported style file, so a dropped .json is told apart from keyframes and geojson (see FileImportUtil)
     */
    static readonly FILE_TYPE = FILE_TYPE;

    static readonly BUILT_IN: IStyle[] = [
        {
            id: 'satellite',
            name: 'satellite',
            builtIn: true,
            // the terrain 10 times higher than in nature
            display: { ...ObjectUtil.pick(DEFAULT_LAYER_SETTINGS, STYLE_DISPLAY_KEYS), storms: true, reliefHeight: ElevationUtil.toReliefHeight(10) },
            layers: builtInLayers(),
            symbology: {
                ...SymbologyUtil.defaults(),
                wind: LIGHT_WIND,
                // a photograph, nothing printed on it
                scaleBar: { ...ScaleBarUtil.DEFAULT_LOOK, shown: false },
            },
            visibility: emptyVisibility(),
        },
        {
            id: 'atlas',
            name: 'atlas',
            builtIn: true,
            display: { dayNight: false, terminator: false, atmosphere: true, gloss: true, axis: false, storms: false, reliefHeight: 0.15, reliefShading: 0.25, wash: 0.9, washColor: 0xffffff, grain: 0, tintsShown: false, tints: 1, waterlinesShown: true, waterlines: 0.5, waterlineColor: 0x1b2246, waterlinesHatched: false, cartouche: false },
            layers: builtInLayers(ATLAS_LAYERS),
            symbology: ATLAS_SYMBOLOGY,
            visibility: emptyVisibility(),
        },
        {
            id: 'physical',
            name: 'physical',
            builtIn: true,
            // colored by elevation, with more relief than atlas
            display: { dayNight: false, terminator: false, atmosphere: true, gloss: true, axis: false, storms: false, reliefHeight: 0.3, reliefShading: 0.5, wash: 0, washColor: 0xffffff, grain: 0, tintsShown: true, tints: 1, waterlinesShown: false, waterlines: 0.5, waterlineColor: 0x1b2246, waterlinesHatched: false, cartouche: false },
            layers: builtInLayers({
                ...ATLAS_LAYERS,
                // stronger than in atlas, over the colors
                dateline: { ...ATLAS_LAYERS.dateline, look: { ...ATLAS_LAYERS.dateline!.look, symbol: { type: 'line', color: 0x1b2246, opacity: 0.6, width: 1.5, dashed: true, bandOpacity: 0.5, bandWidth: 0 } } },
                // along the steps of the tints
                contours: { ...ATLAS_LAYERS.contours, visible: true },
                depths: { ...ATLAS_LAYERS.depths, visible: true },
                countries: {
                    look: {
                        // thin dark borders without fills, so the colors are those of the elevation alone
                        symbol: {
                            type: 'fill', color: 0xaaaaaa, opacity: 0, bandOpacity: 0, bandWidth: 0,
                            outline: { color: 0x4a3f38, opacity: 0.5, width: 1, dashed: false },
                            outlineFromFill: false,
                        },
                        areaLabels: ATLAS_LAYERS.countries!.look!.areaLabels,
                    },
                },
            }),
            // the tints are busy enough without the compass rose with its rhumb lines and the hour dial, once shown they are stronger than in atlas
            symbology: {
                ...ATLAS_SYMBOLOGY,
                compassRose: { ...ATLAS_SYMBOLOGY.compassRose, shown: false, opacity: 0.6, lineOpacity: 0.4 },
                hourDial: { ...ATLAS_SYMBOLOGY.hourDial, shown: false, km: 2000 },
            },
            visibility: emptyVisibility(),
        },
        {
            id: 'vintage',
            name: 'vintage',
            builtIn: true,
            // paper instead of varnish, nearly flat, the mountains are drawn
            display: { dayNight: false, terminator: false, atmosphere: false, gloss: false, axis: false, storms: false, reliefHeight: ElevationUtil.toReliefHeight(1), reliefShading: 0.1, wash: 1, washColor: PARCHMENT, grain: 0.2, tintsShown: false, tints: 1, waterlinesShown: true, waterlines: 0.55, waterlineColor: FADED_INK, waterlinesHatched: true, cartouche: true },
            layers: builtInLayers(VINTAGE_LAYERS),
            symbology: {
                ...ATLAS_SYMBOLOGY,
                // the labels placed by hand in the typeface of the names on the ground
                label: { ...ATLAS_SYMBOLOGY.label, symbols: { ...ATLAS_SYMBOLOGY.label.symbols, text: { ...ATLAS_SYMBOLOGY.label.symbols.text, font: 'fell' } } },
                scaleBar: { shown: true, color: 0x624627, opacity: 0.8, km: 2000, font: 'fell' },
                tintKey: { shown: true, color: INK, opacity: 0.9, km: 1500, font: 'fell' },
                compassRose: { shown: true, color: 0x5c452b, opacity: 0.85, lineOpacity: 0.45, km: 2000, reachKm: CompassRoseUtil.TO_LAND, font: 'fell' },
                // small enough for the name of the arctic ocean around it
                hourDial: { shown: true, color: INK, opacity: 0.7, km: 1200, font: 'fell' },
                mountains: { shown: true, color: INK, opacity: 0.75, km: 300, motion: 0.5 },
                creatures: { shown: true, color: INK, opacity: 0.6, km: 1500, motion: 0.5 },
            },
            visibility: emptyVisibility(),
        },
        {
            id: 'slate',
            name: 'slate',
            builtIn: true,
            // the color image washed out entirely, the terrain as high as in nature
            display: { ...ObjectUtil.pick(DEFAULT_LAYER_SETTINGS, STYLE_DISPLAY_KEYS), storms: false, reliefHeight: ElevationUtil.toReliefHeight(1), wash: 1, washColor: 0x0c1528, waterlineColor: 0xb5bbd9 },
            layers: builtInLayers({
                cities: {
                    look: {
                        symbol: { type: 'point', color: 0x8a93a8, opacity: 0.35, size: 4, bandOpacity: 0.5, bandWidth: 0 },
                    },
                },
                countries: {
                    look: {
                        // all in one color, so they read as land
                        symbol: {
                            type: 'fill', color: 0x757b95, opacity: 0.7, bandOpacity: 0.8, bandWidth: 0,
                            outline: { color: 0xb5bbd9, opacity: 0.25, width: 1, dashed: false },
                            outlineFromFill: true,
                        },
                    },
                },
            }),
            symbology: {
                ...SymbologyUtil.defaults(),
                // hidden, once shown as in satellite
                wind: WindUtil.toHidden(LIGHT_WIND),
                cloud: hiddenClouds(),
                // hidden like the names, once shown in the color of the borders
                scaleBar: { shown: false, color: 0xb5bbd9, opacity: 0.6, km: 2000 },
                compassRose: { shown: false, color: 0xb5bbd9, opacity: 0.6, lineOpacity: 0.4, km: 1500, reachKm: CompassRoseUtil.TO_LAND },
                hourDial: { shown: false, color: 0xb5bbd9, opacity: 0.6, km: 2000 },
                mountains: { shown: false, color: 0xb5bbd9, opacity: 0.6, km: 250, motion: 0.5 },
                creatures: { shown: false, color: 0xb5bbd9, opacity: 0.6, km: 1000, motion: 0.5 },
            },
            visibility: emptyVisibility(),
        },
    ];

    static readonly DEFAULT_ID = 'satellite';

    /**
     * the current look and what is shown as a style
     */
    static capture(name: string, state: IStyleState): IStyle {
        return {
            id: ObjectUtil.createId(),
            name,
            display: { ...ObjectUtil.pick(state.layers, STYLE_DISPLAY_KEYS) },
            layers: state.geoJsonLayers.map(layer => {
                const { id, fileName, builtIn, drawn, features, visible, ...look } = layer;
                return builtIn ? { builtIn, visible, look } : { fileName, ...(drawn ? { drawn } : {}), kind: GeoJsonLayerUtil.kindOf(layer), visible, look };
            }),
            symbology: JSON.parse(JSON.stringify(state.symbology)),
            visibility: {
                flights: Object.fromEntries(state.flights.map(f => [f.fileName, f.visible !== false])),
                labels: Object.fromEntries(state.labels.map(l => [l.id, l.visible])),
                circles: Object.fromEntries(state.circles.map(c => [c.id, c.visible])),
                triangles: Object.fromEntries(state.triangles.map(t => [t.id, t.visible])),
                buffers: Object.fromEntries(state.buffers.map(b => [b.id, b.visible])),
                sunPaths: Object.fromEntries(state.sunPaths.map(p => [p.id, p.visible])),
                eclipses: state.eclipses.filter(e => e.visible).map(({ body, kind, peak }) => ({ body, kind, peak })),
            },
        };
    }

    /**
     * the geojson layers with a style applied: the look and visibility of every layer it has them for, layers it does not know keep their look and are shown, but for built-in ones that start hidden (a style saved before there were contours does not show them)
     */
    static applyGeoJsonLayers(style: IStyle, geoJsonLayers: IGeoJsonLayer[]): IGeoJsonLayer[] {
        return geoJsonLayers.map(layer => {
            const styleLayer = findStyleLayer(style, layer);
            return styleLayer ? { ...layer, ...styleLayer.look, visible: styleLayer.visible } : { ...layer, visible: layer.builtIn ? builtInVisible(layer.builtIn) : true };
        });
    }

    static applyFlights(style: IStyle, flights: IFlightTrack[]): IFlightTrack[] {
        return flights.map(f => ({ ...f, visible: style.visibility.flights[f.fileName] ?? true }));
    }

    static applyLabels(style: IStyle, labels: IGroundLabel[]): IGroundLabel[] {
        return labels.map(l => ({ ...l, visible: style.visibility.labels[l.id] ?? true }));
    }

    static applyCircles(style: IStyle, circles: IGreatCircle[]): IGreatCircle[] {
        return circles.map(c => ({ ...c, visible: style.visibility.circles[c.id] ?? true }));
    }

    static applyTriangles(style: IStyle, triangles: ITriangle[]): ITriangle[] {
        return triangles.map(t => ({ ...t, visible: style.visibility.triangles[t.id] ?? true }));
    }

    static applyBuffers(style: IStyle, buffers: IBuffer[]): IBuffer[] {
        return buffers.map(b => ({ ...b, visible: style.visibility.buffers[b.id] ?? true }));
    }

    static applySunPaths(style: IStyle, sunPaths: ISunPath[]): ISunPath[] {
        return sunPaths.map(p => ({ ...p, visible: style.visibility.sunPaths[p.id] ?? true }));
    }

    /**
     * the eclipses the style lists shown (added where they are not stored yet), all others hidden (they stay stored, with their keys)
     */
    static applyEclipses(style: IStyle, eclipses: IEclipseItem[]): IEclipseItem[] {
        const shown = new Set(style.visibility.eclipses.map(EclipseUtil.toKey));
        const stored = new Set(eclipses.map(EclipseUtil.toKey));
        return [
            ...eclipses.map(e => ({ ...e, visible: shown.has(EclipseUtil.toKey(e)) })),
            ...style.visibility.eclipses.filter(e => !stored.has(EclipseUtil.toKey(e))).map(e => EclipseUtil.createItem(e)),
        ].sort((a, b) => a.peak - b.peak);
    }

    /**
     * the state with a style applied: its display settings (not the rotation), the look and visibility of the layers, its symbology and what of the content it shows
     */
    static apply(style: IStyle, state: IStyleState): IStyleState {
        return {
            layers: { ...state.layers, ...style.display },
            geoJsonLayers: StyleUtil.applyGeoJsonLayers(style, state.geoJsonLayers),
            symbology: JSON.parse(JSON.stringify(style.symbology)),
            flights: StyleUtil.applyFlights(style, state.flights),
            labels: StyleUtil.applyLabels(style, state.labels),
            circles: StyleUtil.applyCircles(style, state.circles),
            triangles: StyleUtil.applyTriangles(style, state.triangles),
            buffers: StyleUtil.applyBuffers(style, state.buffers),
            sunPaths: StyleUtil.applySunPaths(style, state.sunPaths),
            eclipses: StyleUtil.applyEclipses(style, state.eclipses),
        };
    }

    /**
     * true if the globe looks as the style says and shows what it says (applying it would change nothing)
     */
    static isApplied(style: IStyle, state: IStyleState): boolean {
        const applied = StyleUtil.apply(style, state);
        // an outline taking its fill's color does not use its own, it may differ (i.e. derived by an earlier lightening) and change nothing
        const toComparable = ({ features, ...rest }: IGeoJsonLayer) => rest.symbol.type === 'fill' && rest.symbol.outlineFromFill
            ? { ...rest, symbol: { ...rest.symbol, outline: { ...rest.symbol.outline, color: 0 } } }
            : rest;
        const toText = (s: IStyleState) => stableStringify({
            display: ObjectUtil.pick(s.layers, STYLE_DISPLAY_KEYS),
            layers: s.geoJsonLayers.map(toComparable),
            symbology: { ...s.symbology, wind: WindUtil.toComparable(s.symbology.wind) },
            flights: s.flights.map(f => f.visible !== false),
            labels: s.labels.map(l => l.visible),
            circles: s.circles.map(c => c.visible),
            triangles: s.triangles.map(t => t.visible),
            buffers: s.buffers.map(b => b.visible),
            sunPaths: s.sunPaths.map(p => p.visible),
            eclipses: s.eclipses.filter(e => e.visible).map(EclipseUtil.toKey).sort(),
        });
        return toText(applied) === toText(state);
    }

    /**
     * a stored or imported style, validated, undefined if it is not usable
     */
    static sanitize(value: any): IStyle | undefined {
        if (!value || typeof value !== 'object' || typeof value.name !== 'string' || value.name.trim().length === 0) {
            return undefined;
        }
        const display: TStyleDisplay = { ...ObjectUtil.pick(DEFAULT_LAYER_SETTINGS, STYLE_DISPLAY_KEYS) };
        delete display.storms;
        const storedDisplay = withSwitches(value.display);
        STYLE_DISPLAY_KEYS.forEach(key => {
            // a style saved before a setting existed takes its default (but the storms, see TStyleDisplay)
            const stored = sanitizeLayerSetting(key, storedDisplay?.[key]);
            if (stored !== undefined) {
                (display as Record<string, unknown>)[key] = stored;
            }
        });
        // saved while the wind had a switch of its own (or, before that, showed its time ranges one by one): off, its levels are hidden instead
        const windOff = value.display?.wind === false || (typeof value.display?.wind !== 'boolean' && Array.isArray(value.visibility?.wind) && value.visibility.wind.length === 0);
        const symbology = SymbologyUtil.sanitize(value.symbology);
        const layers: IStyleLayer[] = (Array.isArray(value.layers) ? value.layers : []).flatMap((layer: any): IStyleLayer[] => {
            const builtIn = typeof layer?.builtIn === 'string' && layer.builtIn in GeoJsonLayerUtil.BUILT_IN ? layer.builtIn as TBuiltInLayer : undefined;
            const fileName = typeof layer?.fileName === 'string' ? layer.fileName : undefined;
            if (!builtIn && !fileName) {
                return [];
            }
            if (builtIn) {
                return [{ builtIn, visible: typeof layer.visible === 'boolean' ? layer.visible : builtInVisible(builtIn), look: GeoJsonLayerUtil.sanitizeStyle(layer.look, builtIn) }];
            }
            const visible = typeof layer.visible === 'boolean' ? layer.visible : true;
            // stored before layers had a single kind: a look for every kind, each with its symbol from the settings the look had for all kinds
            const kinds = KINDS.includes(layer.kind) ? [layer.kind as TGeoJsonLayerKind] : KINDS;
            return kinds.map(kind => ({ fileName, ...(layer.drawn === true ? { drawn: true } : {}), kind, visible, look: GeoJsonLayerUtil.sanitizeStyle(layer.look, undefined, kind) }));
        });
        return {
            id: typeof value.id === 'string' ? value.id : ObjectUtil.createId(),
            name: value.name.trim(),
            display,
            layers,
            symbology: windOff ? { ...symbology, wind: WindUtil.toHidden(symbology.wind) } : symbology,
            visibility: sanitizeVisibility(value.visibility),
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
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify(styles.filter(s => !s.builtIn).map(toStored)));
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
        const { id, builtIn, ...rest } = toStored(style);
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

import { Position } from "geojson";
import { IGeoJsonLayer, IGeoJsonLayerFeature, TBuiltInLayer, TCategoricalScheme, TColorScheme, TContinuousScheme, TGeoJsonLayerGeometry, TGeoJsonLayerKind, TGeoJsonValue } from "../components/types/IGeoJsonLayer";
import { ObjectUtil } from "./ObjectUtil";
import { AssetUtil } from "./AssetUtil";
import { JsonLoader } from "./JsonLoader";
import { GraticuleUtil } from "./GraticuleUtil";
import { LatitudeCircleUtil } from "./LatitudeCircleUtil";

/**
 * list of layers with their symbology (small, written on every change)
 */
const STORAGE_KEY = 'globe.geojsonLayers.v1';
/**
 * features of one layer (large, written once per upload), followed by the layer id
 */
const DATA_KEY_PREFIX = 'globe.geojsonLayers.v1.data.';
/**
 * the earlier layer toggles of the view panel, the countries toggle ("borders") seeds the visibility of the built-in countries layer once
 */
const LEGACY_LAYERS_KEY = 'globe.layers.v1';

/**
 * style of a layer, everything but identity and features
 */
export type TGeoJsonLayerStyle = Omit<IGeoJsonLayer, 'id' | 'fileName' | 'builtIn' | 'features' | 'visible'>;

/**
 * how a layer is placed and drawn, fixed per layer (not part of its style), see GeoJsonLayerUtil.renderingOf
 */
export interface IGeoJsonLayerRendering {
    /**
     * true: on the terrain (on the seafloor in the sea), false: at a fixed height just above sea level, i.e. for a graticule with clean circles
     */
    followTerrain: boolean;
    /**
     * dim by the depth of the water below sea level (only with followTerrain)
     */
    waterDim: boolean;
    /**
     * render order of the lines, 5 draws them after the clouds (4)
     */
    lineRenderOrder: number;
}

const DEFAULT_RENDERING: IGeoJsonLayerRendering = {
    followTerrain: true,
    waterDim: true,
    lineRenderOrder: 3.1,
};

/**
 * a layer that comes with the app
 */
interface IBuiltInLayerDefinition {
    label: string;
    /**
     * known before the features are loaded, so the layer keeps its place in the list
     */
    kind: TGeoJsonLayerKind;
    /**
     * path of the geojson in the app's assets (see AssetUtil), or a function creating the features
     */
    path?: string;
    generate?: () => IGeoJsonLayerFeature[];
    rendering?: Partial<IGeoJsonLayerRendering>;
    /**
     * style differing from the defaults of uploaded layers
     */
    style: Partial<TGeoJsonLayerStyle>;
}

const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/**
 * one distinct value of a field, as listed in the legend
 */
export interface IDistinctValue {
    /**
     * see GeoJsonLayerUtil.toValueKey
     */
    key: string;
    label: string;
    count: number;
    color: number;
}

/**
 * the numeric range of a field colored with a continuous ramp, undefined when the field is not numeric (then values are spread by order)
 */
export interface IValueRange {
    min: number;
    max: number;
}

/**
 * color between a and b (0xrrggbb), linear in rgb
 */
const mixColors = (a: number, b: number, f: number): number => {
    const mix = (shift: number) => Math.round(((a >> shift) & 0xff) + (((b >> shift) & 0xff) - ((a >> shift) & 0xff)) * f);
    return (mix(16) << 16) | (mix(8) << 8) | mix(0);
};

/**
 * thrown for a position that is not lon/lat, so parsing can tell the reason
 */
class CoordinateError extends Error { }

/**
 * a position as [lon, lat], elevation dropped
 */
const toPosition = (value: unknown): Position => {
    if (!Array.isArray(value) || value.length < 2 || !isFiniteNumber(value[0]) || !isFiniteNumber(value[1])) {
        throw new Error('invalid coordinates');
    }
    if (Math.abs(value[1]) > 90 || Math.abs(value[0]) > 540) {
        throw new CoordinateError(`coordinates are not longitude / latitude (i.e. ${value[0]}, ${value[1]}), only WGS84 (EPSG:4326) is supported`);
    }
    return [value[0], value[1]];
};

const toLine = (value: unknown): Position[] => {
    if (!Array.isArray(value)) {
        throw new Error('invalid coordinates');
    }
    return value.map(toPosition);
};

const toPolygon = (value: unknown): Position[][] => {
    if (!Array.isArray(value)) {
        throw new Error('invalid coordinates');
    }
    return value.map(toLine).filter(ring => ring.length >= 3);
};

/**
 * geometries of the supported types, a geometry collection gives its parts, unsupported or empty geometries give none
 */
const toGeometries = (geometry: any): TGeoJsonLayerGeometry[] => {
    if (!geometry || typeof geometry !== 'object') {
        return [];
    }
    switch (geometry.type) {
        case 'Point':
            return [{ type: 'Point', coordinates: toPosition(geometry.coordinates) }];
        case 'MultiPoint':
            return [{ type: 'MultiPoint', coordinates: toLine(geometry.coordinates) }];
        case 'LineString': {
            const coordinates = toLine(geometry.coordinates);
            return coordinates.length >= 2 ? [{ type: 'LineString', coordinates }] : [];
        }
        case 'MultiLineString':
            return [{ type: 'MultiLineString', coordinates: (Array.isArray(geometry.coordinates) ? geometry.coordinates : []).map(toLine).filter((l: Position[]) => l.length >= 2) }];
        case 'Polygon': {
            const coordinates = toPolygon(geometry.coordinates);
            return coordinates.length > 0 ? [{ type: 'Polygon', coordinates }] : [];
        }
        case 'MultiPolygon':
            return [{ type: 'MultiPolygon', coordinates: (Array.isArray(geometry.coordinates) ? geometry.coordinates : []).map(toPolygon).filter((p: Position[][]) => p.length > 0) }];
        case 'GeometryCollection':
            return (Array.isArray(geometry.geometries) ? geometry.geometries : []).flatMap(toGeometries);
        default:
            return [];
    }
};

/**
 * attribute values that can be told apart by the renderer (strings, numbers, booleans, null), others are dropped
 */
const toProperties = (properties: unknown): Record<string, TGeoJsonValue> => {
    const result: Record<string, TGeoJsonValue> = {};
    if (properties && typeof properties === 'object') {
        Object.entries(properties).forEach(([key, value]) => {
            if (value === null || typeof value === 'string' || typeof value === 'boolean' || isFiniteNumber(value)) {
                result[key] = value;
            }
        });
    }
    return result;
};

/**
 * the features of a parsed geojson object (FeatureCollection, Feature or a bare geometry)
 * features that fail to parse are counted, unless all fail, then the reason is thrown
 */
const toFeatures = (geojson: any): { features: IGeoJsonLayerFeature[], skipped: number } => {

    let rawFeatures: { geometry: unknown, properties: unknown }[];
    if (geojson?.type === 'FeatureCollection' && Array.isArray(geojson.features)) {
        rawFeatures = geojson.features;
    } else if (geojson?.type === 'Feature') {
        rawFeatures = [geojson];
    } else if (typeof geojson?.type === 'string') {
        rawFeatures = [{ geometry: geojson, properties: {} }];
    } else {
        throw new Error('not a geojson object');
    }

    const features: IGeoJsonLayerFeature[] = [];
    let skipped = 0;
    let firstError: unknown;
    for (const rawFeature of rawFeatures) {
        try {
            const properties = toProperties(rawFeature?.properties);
            toGeometries(rawFeature?.geometry).forEach(geometry => features.push({ geometry, properties }));
        } catch (error) {
            // positions that are not lon/lat concern the whole file
            if (error instanceof CoordinateError) {
                throw error;
            }
            skipped++;
            firstError ??= error;
        }
    }
    if (features.length === 0) {
        throw firstError ?? new Error('no points, lines or polygons found');
    }
    return { features, skipped };

};

/**
 * validate a stored style over the given defaults, invalid or missing values fall back to them
 */
const sanitizeStyle = (value: any, defaults: TGeoJsonLayerStyle): TGeoJsonLayerStyle => {
    const toOpacity = (opacity: unknown, fallback: number) => isFiniteNumber(opacity) ? Math.max(0, Math.min(1, opacity)) : fallback;
    const overrides: Record<string, number> = {};
    if (value?.overrides && typeof value.overrides === 'object') {
        Object.entries(value.overrides).forEach(([key, color]) => {
            if (isFiniteNumber(color)) {
                overrides[key] = color;
            }
        });
    }
    return {
        color: isFiniteNumber(value?.color) ? value.color : defaults.color,
        field: typeof value?.field === 'string' ? value.field : undefined,
        // stored as null when none was chosen, missing in layers stored before there was a label field
        labelField: typeof value?.labelField === 'string' ? value.labelField : value?.labelField === null ? undefined : defaults.labelField,
        scheme: typeof value?.scheme === 'string' && GeoJsonLayerUtil.isScheme(value.scheme) ? value.scheme : defaults.scheme,
        reversed: typeof value?.reversed === 'boolean' ? value.reversed : false,
        period: isFiniteNumber(value?.period) && value.period > 0 ? value.period : undefined,
        overrides,
        fillOpacity: toOpacity(value?.fillOpacity, defaults.fillOpacity),
        bandOpacity: toOpacity(value?.bandOpacity, defaults.bandOpacity),
        bandWidth: isFiniteNumber(value?.bandWidth) ? Math.max(0, value.bandWidth) : defaults.bandWidth,
        lineOpacity: toOpacity(value?.lineOpacity, defaults.lineOpacity),
        // layers stored before points had an opacity of their own used the line opacity for them
        pointOpacity: toOpacity(value?.pointOpacity, toOpacity(value?.lineOpacity, defaults.pointOpacity)),
        lineWidth: isFiniteNumber(value?.lineWidth) ? Math.max(0.5, value.lineWidth) : defaults.lineWidth,
        dashed: typeof value?.dashed === 'boolean' ? value.dashed : defaults.dashed,
        pointSize: isFiniteNumber(value?.pointSize) ? Math.max(1, value.pointSize) : defaults.pointSize,
        nightDim: typeof value?.nightDim === 'boolean' ? value.nightDim : defaults.nightDim,
    };
};

/**
 * validate a stored layer, undefined if it is not usable
 */
const sanitizeLayer = (value: any, features: IGeoJsonLayerFeature[]): IGeoJsonLayer | undefined => {
    const builtIn = typeof value?.builtIn === 'string' && value.builtIn in GeoJsonLayerUtil.BUILT_IN ? value.builtIn as TBuiltInLayer : undefined;
    // the features of a built-in layer are loaded later, see loadBuiltInFeatures
    if (!value || typeof value.id !== 'string' || (features.length === 0 && !builtIn)) {
        return undefined;
    }
    return {
        id: builtIn ?? value.id,
        fileName: builtIn ? GeoJsonLayerUtil.BUILT_IN[builtIn].label : typeof value.fileName === 'string' ? value.fileName : value.id,
        builtIn,
        features,
        visible: typeof value.visible === 'boolean' ? value.visible : true,
        // stored style over the defaults, for a built-in layer over its own defaults
        ...sanitizeStyle(value, GeoJsonLayerUtil.defaultStyle(builtIn)),
    };
};

/**
 * ids of layers whose features are in local storage already, so they are written once only
 */
const storedDataIds = new Set<string>();

/**
 * parsing, symbology and persistence of uploaded geojson layers
 *
 * @author deprojected
 * @since 07.12.2026
 */
export class GeoJsonLayerUtil {

    /**
     * largest geojson file accepted for upload
     * the features are kept in local storage, which holds about 5 MB per site, shared with flights, keyframes and labels: 2 MB leaves room for the rest and a second layer
     */
    static readonly MAX_FILE_BYTES = 2 * 1024 * 1024;

    /**
     * layers that come with the app, in the order they are listed and drawn (before uploads)
     * countries: outlines like the earlier borders layer (gray, 33%), the fill starts transparent, it is only built once made visible
     */
    static readonly BUILT_IN: Record<TBuiltInLayer, IBuiltInLayerDefinition> = {
        countries: {
            label: 'countries',
            kind: 'polygon',
            path: 'images/custom.geo6.json',
            style: { color: 0xaaaaaa, labelField: 'name', fillOpacity: 0, lineOpacity: 0.33, lineWidth: 1 },
        },
        // points of about 1900 cities (property name), small and yellow, on the terrain
        cities: {
            label: 'cities',
            kind: 'point',
            path: 'images/cities.json',
            style: { color: 0xffff00, labelField: 'name', fillOpacity: 0, lineOpacity: 0.3, pointOpacity: 0.3, lineWidth: 1, pointSize: 4 },
        },
        // dashed tropics (white) and polar circles (light gray), in grays like the graticule, at the obliquity of the date the app loads, at sea level over the clouds like the graticule, above it in the list
        circles: {
            label: 'tropics and polar circles',
            kind: 'line',
            generate: () => LatitudeCircleUtil.toFeatures(),
            style: {
                color: 0xffffff,
                field: LatitudeCircleUtil.TYPE_FIELD,
                overrides: { [LatitudeCircleUtil.TROPIC]: 0xffffff, [LatitudeCircleUtil.POLAR]: 0xa0a0a0 },
                labelField: LatitudeCircleUtil.NAME_FIELD,
                fillOpacity: 0,
                lineOpacity: 0.35,
                lineWidth: 1,
                dashed: true,
            },
            rendering: { followTerrain: false, waterDim: false, lineRenderOrder: 5 },
        },
        // as the earlier graticule: white at 15%, the 5° lines at 15% brightness (in linear color, 0x6c6c6c as displayed), at sea level, over the clouds
        graticule: {
            label: 'graticule',
            kind: 'line',
            generate: () => GraticuleUtil.toFeatures(15, 5),
            style: {
                color: 0xffffff,
                field: GraticuleUtil.TYPE_FIELD,
                overrides: { [GraticuleUtil.toTypeValue(15)]: 0xffffff, [GraticuleUtil.toTypeValue(5)]: 0x6c6c6c },
                fillOpacity: 0,
                lineOpacity: 0.15,
                lineWidth: 1,
            },
            rendering: { followTerrain: false, waterDim: false, lineRenderOrder: 5 },
        },
    };

    /**
     * placement and drawing of a layer, uploads follow the terrain
     */
    static renderingOf(builtIn: TBuiltInLayer | undefined): IGeoJsonLayerRendering {
        return { ...DEFAULT_RENDERING, ...(builtIn ? GeoJsonLayerUtil.BUILT_IN[builtIn].rendering : undefined) };
    }

    /**
     * categorical schemes of the unique value renderer, colors are used in order and repeat when there are more values
     * bold, pastel, paired and dark after ColorBrewer (Set1, Set3, Paired, Dark2, by Cynthia Brewer, Apache License 2.0)
     */
    static readonly SCHEMES: Record<TCategoricalScheme, number[]> = {
        bold: [0xe41a1c, 0x377eb8, 0x4daf4a, 0x984ea3, 0xff7f00, 0xffff33, 0xa65628, 0xf781bf, 0x999999],
        pastel: [0x8dd3c7, 0xffffb3, 0xbebada, 0xfb8072, 0x80b1d3, 0xfdb462, 0xb3de69, 0xfccde5, 0xd9d9d9, 0xbc80bd, 0xccebc5, 0xffed6f],
        paired: [0xa6cee3, 0x1f78b4, 0xb2df8a, 0x33a02c, 0xfb9a99, 0xe31a1c, 0xfdbf6f, 0xff7f00, 0xcab2d6, 0x6a3d9a, 0xffff99, 0xb15928],
        dark: [0x1b9e77, 0xd95f02, 0x7570b3, 0xe7298a, 0x66a61e, 0xe6ab02, 0xa6761d, 0x666666],
        earth: [0x8c6d46, 0xc2a36b, 0x5f7a3a, 0x9bb067, 0x3f6e78, 0x86aeb5, 0xb5654a, 0xe0b48a, 0x6b5b7a, 0xa89cb8],
    };

    /**
     * continuous ramps of the unique value renderer, as evenly spaced stops, colors in between are interpolated
     * viridis, magma, inferno, plasma (matplotlib, CC0) and cividis (Nuñez et al.) are perceptually uniform and readable with color vision deficiencies
     * blues, yellow-red (YlOrRd), spectral and red-blue (RdBu) after ColorBrewer
     * hue-wheel and dusk are cyclic (see CYCLIC), built in OKLCH: hue-wheel turns through all hues at constant lightness and chroma, dusk runs light, blue, dark, red, light
     */
    static readonly RAMPS: Record<TContinuousScheme, number[]> = {
        viridis: [0x440154, 0x482475, 0x414487, 0x355f8d, 0x2a788e, 0x21918c, 0x22a884, 0x44bf70, 0x7ad151, 0xbddf26, 0xfde725],
        magma: [0x000004, 0x140e36, 0x3b0f70, 0x641a80, 0x8c2981, 0xb73779, 0xde4968, 0xf7705c, 0xfe9f6d, 0xfecf92, 0xfcfdbf],
        inferno: [0x000004, 0x160b39, 0x420a68, 0x6a176e, 0x932667, 0xbc3754, 0xdd513a, 0xf37819, 0xfca50a, 0xf6d746, 0xfcffa4],
        plasma: [0x0d0887, 0x41049d, 0x6a00a8, 0x8f0da4, 0xb12a90, 0xcc4778, 0xe16462, 0xf2844b, 0xfca636, 0xfcce25, 0xf0f921],
        cividis: [0x00224e, 0x083370, 0x35456c, 0x4f576c, 0x666970, 0x7d7c78, 0x948f78, 0xaea371, 0xc8b866, 0xe5cf52, 0xfee838],
        blues: [0xf7fbff, 0xdeebf7, 0xc6dbef, 0x9ecae1, 0x6baed6, 0x4292c6, 0x2171b5, 0x08519c, 0x08306b],
        'yellow-red': [0xffffcc, 0xffeda0, 0xfed976, 0xfeb24c, 0xfd8d3c, 0xfc4e2a, 0xe31a1c, 0xbd0026, 0x800026],
        spectral: [0x9e0142, 0xd53e4f, 0xf46d43, 0xfdae61, 0xfee08b, 0xffffbf, 0xe6f598, 0xabdda4, 0x66c2a5, 0x3288bd, 0x5e4fa2],
        'red-blue': [0x67001f, 0xb2182b, 0xd6604d, 0xf4a582, 0xfddbc7, 0xf7f7f7, 0xd1e5f0, 0x92c5de, 0x4393c3, 0x2166ac, 0x053061],
        'hue-wheel': [0xe88577, 0xde904f, 0xc4a03b, 0x9daf4f, 0x69ba78, 0x28bea6, 0x00b9ce, 0x4fafe9, 0x84a1f2, 0xaf93e8, 0xcf87cb, 0xe382a3],
        dusk: [0xebebeb, 0xc5e0fe, 0x7ebdfd, 0x418ad1, 0x1b5a94, 0x1c3b59, 0x2e2e2e, 0x562b24, 0x8c3b30, 0xc86556, 0xf79b8c, 0xfdd2ca],
    };

    /**
     * ramps that wrap around: after the last stop the colors run back to the first, t is taken modulo 1
     * values that are neighbours across the wrap (i.e. UTC-12 and UTC+12 at the date line) get the same or similar colors instead of the two ends of a ramp
     */
    static readonly CYCLIC: ReadonlySet<TContinuousScheme> = new Set<TContinuousScheme>(['hue-wheel', 'dusk']);

    /**
     * color of the empty value with a continuous ramp, which has no place on the ramp
     */
    static readonly NO_VALUE_COLOR = 0x808080;

    static isScheme(scheme: string): scheme is TColorScheme {
        return scheme in GeoJsonLayerUtil.SCHEMES || scheme in GeoJsonLayerUtil.RAMPS;
    }

    static isContinuous(scheme: TColorScheme): scheme is TContinuousScheme {
        return scheme in GeoJsonLayerUtil.RAMPS;
    }

    static isCyclic(scheme: TColorScheme): scheme is TContinuousScheme {
        return GeoJsonLayerUtil.CYCLIC.has(scheme as TContinuousScheme);
    }

    /**
     * the stops of a ramp, a cyclic ramp closed with its first stop
     */
    static rampStops(scheme: TContinuousScheme): number[] {
        const stops = GeoJsonLayerUtil.RAMPS[scheme];
        return GeoJsonLayerUtil.isCyclic(scheme) ? [...stops, stops[0]] : stops;
    }

    /**
     * color of a continuous ramp at t (0..1, clamped, for a cyclic ramp taken modulo 1)
     */
    static rampColor(scheme: TContinuousScheme, t: number, reversed = false): number {
        const stops = GeoJsonLayerUtil.rampStops(scheme);
        const tR = reversed ? 1 - t : t;
        const tW = GeoJsonLayerUtil.isCyclic(scheme) ? tR - Math.floor(tR) : tR;
        const tC = Math.min(Math.max(tW, 0), 1) * (stops.length - 1);
        const index = Math.min(Math.floor(tC), stops.length - 2);
        return mixColors(stops[index], stops[index + 1], tC - index);
    }

    /**
     * css gradient of a continuous ramp, i.e. for the legend
     */
    static toCssGradient(scheme: TContinuousScheme, reversed = false): string {
        const stops = GeoJsonLayerUtil.rampStops(scheme);
        const colors = (reversed ? [...stops].reverse() : stops).map(c => `#${c.toString(16).padStart(6, '0')}`);
        return `linear-gradient(to right, ${colors.join(', ')})`;
    }

    /**
     * single colors for new layers, the first one not in use is taken
     */
    static readonly LAYER_COLORS = [0x4dd0e1, 0xffb74d, 0xaed581, 0xf06292, 0x9575cd, 0xfff176];

    /**
     * a new layer with default symbology
     */
    static create(fileName: string, features: IGeoJsonLayerFeature[], color: number): IGeoJsonLayer {
        // a field called name (in any case) names the features of a new layer
        const nameField = features.flatMap(f => Object.keys(f.properties)).find(key => key.toLowerCase() === 'name');
        return {
            id: ObjectUtil.createId(),
            fileName,
            features,
            visible: true,
            color,
            field: undefined,
            labelField: nameField,
            scheme: 'bold',
            reversed: false,
            overrides: {},
            fillOpacity: 0.35,
            bandOpacity: 0.8,
            bandWidth: 0,
            lineOpacity: 0.85,
            pointOpacity: 0.85,
            lineWidth: 1.5,
            dashed: false,
            pointSize: 8,
            nightDim: true,
        };
    }

    /**
     * a built-in layer with its default style, without features (see loadBuiltInFeatures)
     */
    static createBuiltIn(builtIn: TBuiltInLayer, visible: boolean): IGeoJsonLayer {
        const definition = GeoJsonLayerUtil.BUILT_IN[builtIn];
        return {
            ...GeoJsonLayerUtil.create(definition.label, [], 0xffffff),
            ...definition.style,
            id: builtIn,
            builtIn,
            visible,
        };
    }

    /**
     * the default style of a built-in layer, i.e. to reset it
     */
    /**
     * the default style of a built-in layer, or of an uploaded one (its color aside, which is picked per upload)
     */
    static defaultStyle(builtIn?: TBuiltInLayer): TGeoJsonLayerStyle {
        if (builtIn) {
            return GeoJsonLayerUtil.builtInStyle(builtIn);
        }
        const { id, fileName, builtIn: _builtIn, features, visible, ...style } = GeoJsonLayerUtil.create('', [], 0xffffff);
        return style;
    }

    /**
     * a stored style, validated over the defaults of the given built-in layer (or of an upload), see StyleUtil
     */
    static sanitizeStyle(value: unknown, builtIn?: TBuiltInLayer): TGeoJsonLayerStyle {
        return sanitizeStyle(value, GeoJsonLayerUtil.defaultStyle(builtIn));
    }

    static builtInStyle(builtIn: TBuiltInLayer): TGeoJsonLayerStyle {
        const { id, fileName, builtIn: _builtIn, features, visible, ...style } = GeoJsonLayerUtil.createBuiltIn(builtIn, true);
        return style;
    }

    /**
     * the features of a built-in layer, generated or downloaded from the app's assets (listed by the loading indicator)
     */
    static async loadBuiltInFeatures(builtIn: TBuiltInLayer): Promise<IGeoJsonLayerFeature[]> {
        const definition = GeoJsonLayerUtil.BUILT_IN[builtIn];
        if (definition.generate) {
            return definition.generate();
        }
        const geojson = await new JsonLoader().load(AssetUtil.url(definition.path!));
        return toFeatures(geojson).features;
    }

    /**
     * the first of LAYER_COLORS not used by the given layers
     */
    static nextColor(layers: IGeoJsonLayer[]): number {
        const used = new Set(layers.map(l => l.color));
        return GeoJsonLayerUtil.LAYER_COLORS.find(c => !used.has(c)) ?? GeoJsonLayerUtil.LAYER_COLORS[layers.length % GeoJsonLayerUtil.LAYER_COLORS.length];
    }

    /**
     * parse the text of a geojson file into a new layer
     * @throws Error with a message for the user if the text is not usable
     */
    static parse(text: string, fileName: string, color: number): { layer: IGeoJsonLayer, skipped: number } {
        let geojson: unknown;
        try {
            geojson = JSON.parse(text);
        } catch {
            throw new Error('not valid json');
        }
        const { features, skipped } = toFeatures(geojson);
        return { layer: GeoJsonLayerUtil.create(fileName, features, color), skipped };
    }

    /**
     * i.e. "1.4 MB"
     */
    static formatBytes(bytes: number): string {
        return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.ceil(bytes / 1024)} KB`;
    }

    /**
     * true for file names that are taken as geojson
     */
    static isGeoJsonFile(fileName: string): boolean {
        const lower = fileName.toLowerCase();
        return lower.endsWith('.geojson') || lower.endsWith('.json');
    }

    /**
     * number of features by kind, i.e. for the summary in the panel
     */
    static countGeometries(layer: IGeoJsonLayer): { points: number, lines: number, polygons: number } {
        const counts = { points: 0, lines: 0, polygons: 0 };
        layer.features.forEach(({ geometry }) => {
            if (geometry.type === 'Point' || geometry.type === 'MultiPoint') {
                counts.points++;
            } else if (geometry.type === 'LineString' || geometry.type === 'MultiLineString') {
                counts.lines++;
            } else {
                counts.polygons++;
            }
        });
        return counts;
    }

    /**
     * fields that occur in the features, in order of first appearance
     */
    static fieldsOf(layer: IGeoJsonLayer): string[] {
        const fields = new Set<string>();
        layer.features.forEach(f => Object.keys(f.properties).forEach(key => fields.add(key)));
        return Array.from(fields);
    }

    /**
     * key under which a value is grouped, a missing value and null share the empty key
     */
    static toValueKey(value: TGeoJsonValue | undefined): string {
        return value === null || value === undefined ? '' : String(value);
    }

    /**
     * the distinct values of the layer's field with their colors: numbers in numeric order, text in natural order, the empty value last
     * colors come from the scheme, unless overridden:
     *   categorical schemes give their colors in that order
     *   continuous ramps are interpolated, numeric fields by value between their minimum and maximum, others evenly by order, the empty value is gray
     *   cyclic ramps take numeric values modulo the period (see cyclePeriodOf), other values evenly by order around the full turn, so the last value does not get the color of the first
     */
    static distinctValues(layer: IGeoJsonLayer): IDistinctValue[] {

        if (!layer.field) {
            return [];
        }
        const field = layer.field;

        const counts = new Map<string, { value: TGeoJsonValue | undefined, count: number }>();
        layer.features.forEach(f => {
            const value = f.properties[field];
            const key = GeoJsonLayerUtil.toValueKey(value);
            const entry = counts.get(key);
            if (entry) {
                entry.count++;
            } else {
                counts.set(key, { value, count: 1 });
            }
        });

        const entries = Array.from(counts.entries());
        const allNumbers = entries.some(([key]) => key !== '') && entries.every(([key, { value }]) => key === '' || typeof value === 'number');
        entries.sort(([keyA, a], [keyB, b]) => {
            if (keyA === '' || keyB === '') {
                return keyA === '' ? (keyB === '' ? 0 : 1) : -1;
            }
            return allNumbers ? (a.value as number) - (b.value as number) : keyA.localeCompare(keyB, undefined, { numeric: true });
        });

        const toLabel = (key: string) => key === '' ? '(no value)' : key;
        const layerScheme = layer.scheme;

        if (GeoJsonLayerUtil.isContinuous(layerScheme)) {
            const range = allNumbers ? GeoJsonLayerUtil.valueRangeOf(layer) : undefined;
            const valueCount = entries.filter(([key]) => key !== '').length;
            const cyclic = GeoJsonLayerUtil.isCyclic(layerScheme);
            const period = GeoJsonLayerUtil.cyclePeriodOf(layer);
            return entries.map(([key, { value, count }], index) => {
                let t: number;
                if (range && cyclic) {
                    t = period > 0 ? ((value as number) - range.min) / period : 0;
                } else if (range) {
                    t = range.max > range.min ? ((value as number) - range.min) / (range.max - range.min) : 0.5;
                } else if (cyclic) {
                    t = valueCount > 0 ? index / valueCount : 0;
                } else {
                    t = valueCount > 1 ? index / (valueCount - 1) : 0.5;
                }
                const color = key === '' ? GeoJsonLayerUtil.NO_VALUE_COLOR : GeoJsonLayerUtil.rampColor(layerScheme, t, layer.reversed);
                return { key, label: toLabel(key), count, color: layer.overrides[key] ?? color };
            });
        }

        const scheme = GeoJsonLayerUtil.SCHEMES[layerScheme];
        return entries.map(([key, { count }], index) => ({
            key,
            label: toLabel(key),
            count,
            color: layer.overrides[key] ?? scheme[index % scheme.length],
        }));

    }

    /**
     * minimum and maximum of the layer's field, undefined unless all its values are numbers (missing values aside)
     */
    static valueRangeOf(layer: IGeoJsonLayer): IValueRange | undefined {
        if (!layer.field) {
            return undefined;
        }
        let min = Infinity;
        let max = -Infinity;
        for (const feature of layer.features) {
            const value = feature.properties[layer.field];
            if (typeof value === 'number') {
                min = Math.min(min, value);
                max = Math.max(max, value);
            } else if (value !== null && value !== undefined) {
                return undefined;
            }
        }
        return min <= max ? { min, max } : undefined;
    }

    /**
     * the values one turn of a cyclic ramp covers: the layer's period, or else the range of its numeric field (0 if there is none)
     */
    static cyclePeriodOf(layer: IGeoJsonLayer): number {
        if (layer.period !== undefined && layer.period > 0) {
            return layer.period;
        }
        const range = GeoJsonLayerUtil.valueRangeOf(layer);
        return range ? range.max - range.min : 0;
    }

    /**
     * the color of each feature, by the layer's renderer
     */
    static featureColors(layer: IGeoJsonLayer): number[] {
        if (!layer.field) {
            return layer.features.map(() => layer.color);
        }
        const field = layer.field;
        const colors = new Map(GeoJsonLayerUtil.distinctValues(layer).map(v => [v.key, v.color]));
        return layer.features.map(f => colors.get(GeoJsonLayerUtil.toValueKey(f.properties[field])) ?? layer.color);
    }

    /**
     * stored layers, invalid entries are dropped, the built-in layers first (without features, see loadBuiltInFeatures), created with their defaults when not stored yet
     */
    static load(): IGeoJsonLayer[] {
        const uploads = GeoJsonLayerUtil.loadStored();
        const builtIns = (Object.keys(GeoJsonLayerUtil.BUILT_IN) as TBuiltInLayer[]).map(builtIn =>
            uploads.find(l => l.builtIn === builtIn) ?? GeoJsonLayerUtil.createBuiltIn(builtIn, GeoJsonLayerUtil.legacyVisible(builtIn))
        );
        return GeoJsonLayerUtil.sortByKind([...builtIns, ...uploads.filter(l => !l.builtIn)]);
    }

    /**
     * the kind of geometry of a layer, as its built-in definition says, or by its features: polygon if it has any, else line if it has any, else point
     */
    static kindOf(layer: IGeoJsonLayer): TGeoJsonLayerKind {
        if (layer.builtIn) {
            return GeoJsonLayerUtil.BUILT_IN[layer.builtIn].kind;
        }
        const types = new Set(layer.features.map(f => f.geometry.type));
        if (types.has('Polygon') || types.has('MultiPolygon')) {
            return 'polygon';
        }
        if (types.has('LineString') || types.has('MultiLineString')) {
            return 'line';
        }
        return 'point';
    }

    /**
     * the layers in list order: points first, then lines, then polygons, in their given order within each kind (stable)
     * the list is also the drawing order, a layer higher in the list is drawn over those below it
     */
    static sortByKind(layers: IGeoJsonLayer[]): IGeoJsonLayer[] {
        const rank: Record<TGeoJsonLayerKind, number> = { point: 0, line: 1, polygon: 2 };
        return layers.map((layer, index) => ({ layer, index, rank: rank[GeoJsonLayerUtil.kindOf(layer)] }))
            .sort((a, b) => a.rank - b.rank || a.index - b.index)
            .map(({ layer }) => layer);
    }

    /**
     * visibility of a built-in layer from the earlier view panel toggles, true if there is none
     */
    private static legacyVisible(builtIn: TBuiltInLayer): boolean {
        try {
            const legacyKey = builtIn === 'countries' ? 'borders' : builtIn;
            const legacy = JSON.parse(window.localStorage.getItem(LEGACY_LAYERS_KEY) ?? '{}')?.[legacyKey];
            return typeof legacy === 'boolean' ? legacy : true;
        } catch {
            return true;
        }
    }

    private static loadStored(): IGeoJsonLayer[] {
        try {
            const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '[]');
            if (!Array.isArray(stored)) {
                return [];
            }
            const layers: IGeoJsonLayer[] = [];
            for (const value of stored) {
                if (typeof value?.id !== 'string') {
                    continue;
                }
                if (typeof value.builtIn === 'string') {
                    const layer = sanitizeLayer(value, []);
                    if (layer) {
                        layers.push(layer);
                    }
                    continue;
                }
                try {
                    const { features } = toFeatures(JSON.parse(window.localStorage.getItem(DATA_KEY_PREFIX + value.id) ?? 'null'));
                    const layer = sanitizeLayer(value, features);
                    if (layer) {
                        layers.push(layer);
                        storedDataIds.add(layer.id);
                    }
                } catch (error) {
                    console.warn(`failed to restore geojson layer ${value.id}`, error);
                }
            }
            return layers;
        } catch {
            return [];
        }
    }

    /**
     * store the symbology of all layers, the features of new uploads, and remove the features of layers no longer present
     * the features of built-in layers are not stored, they come from the app's assets
     * @returns false if something could not be stored (i.e. the storage quota is exceeded)
     */
    static save(layers: IGeoJsonLayer[]): boolean {
        try {
            const ids = new Set(layers.map(l => l.id));
            // removed first, which frees space for new layers
            for (let i = window.localStorage.length - 1; i >= 0; i--) {
                const key = window.localStorage.key(i);
                if (key?.startsWith(DATA_KEY_PREFIX) && !ids.has(key.substring(DATA_KEY_PREFIX.length))) {
                    window.localStorage.removeItem(key);
                    storedDataIds.delete(key.substring(DATA_KEY_PREFIX.length));
                }
            }
            let complete = true;
            for (const layer of layers) {
                if (layer.builtIn || storedDataIds.has(layer.id)) {
                    continue;
                }
                try {
                    // as a feature collection, so it reads as geojson again
                    window.localStorage.setItem(DATA_KEY_PREFIX + layer.id, JSON.stringify({
                        type: 'FeatureCollection',
                        features: layer.features.map(f => ({ type: 'Feature', geometry: f.geometry, properties: f.properties })),
                    }));
                    storedDataIds.add(layer.id);
                } catch (error) {
                    console.warn(`failed to store geojson layer ${layer.fileName}`, error);
                    complete = false;
                }
            }
            // only layers with stored (or built-in) features are listed, the others could not be restored anyway
            // labelField null: none chosen, so it does not fall back to the default of a built-in layer when loaded
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify(layers.filter(l => l.builtIn || storedDataIds.has(l.id)).map(({ features, ...style }) => ({ ...style, labelField: style.labelField ?? null }))));
            return complete;
        } catch (error) {
            console.warn('failed to store geojson layers', error);
            return false;
        }
    }

}

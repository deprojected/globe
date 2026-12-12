import { LineString, MultiLineString, MultiPoint, MultiPolygon, Point, Polygon } from "geojson";

/**
 * geometry types shown from uploaded geojson (geometry collections are split into their parts)
 */
export type TGeoJsonLayerGeometry = Point | MultiPoint | LineString | MultiLineString | Polygon | MultiPolygon;

/**
 * attribute value of a feature, other values (objects, arrays) are dropped on upload
 */
export type TGeoJsonValue = string | number | boolean | null;

export interface IGeoJsonLayerFeature {
    geometry: TGeoJsonLayerGeometry;
    properties: Record<string, TGeoJsonValue>;
}

/**
 * names of the color schemes for the unique value renderer, see GeoJsonLayerUtil.SCHEMES and GeoJsonLayerUtil.RAMPS
 * categorical schemes give distinct colors in turn, continuous ramps are interpolated (by value for numeric fields, by order otherwise)
 * cyclic ramps end in the color they start with, for values that wrap around (time zones, hours, directions)
 */
export type TCategoricalScheme = 'bold' | 'pastel' | 'paired' | 'dark' | 'earth';
export type TContinuousScheme = 'viridis' | 'magma' | 'inferno' | 'plasma' | 'cividis' | 'blues' | 'yellow-red' | 'spectral' | 'red-blue' | 'hue-wheel' | 'dusk';
export type TColorScheme = TCategoricalScheme | TContinuousScheme;

/**
 * layers that come with the app, they can be styled and hidden but not removed, their features are loaded from the app's assets (not stored)
 */
export type TBuiltInLayer = 'countries' | 'cities' | 'circles' | 'graticule';

/**
 * the kind of geometry a layer holds, layers are listed (and drawn) points first, then lines, then polygons
 */
export type TGeoJsonLayerKind = 'point' | 'line' | 'polygon';

/**
 * a geojson file uploaded through the layers panel (or a built-in layer), drawn on the terrain
 * symbology: a single color, or a unique value renderer (every distinct value of a field gets its own color from a scheme, single colors can be overridden)
 *
 * @author deprojected
 * @since 07.12.2026
 */
export interface IGeoJsonLayer {
    id: string;
    /**
     * the uploaded file's name, for a built-in layer its label
     */
    fileName: string;
    /**
     * set for a layer that comes with the app (see TBuiltInLayer), its id is the same
     */
    builtIn?: TBuiltInLayer;
    features: IGeoJsonLayerFeature[];
    visible: boolean;
    /**
     * color when no field is chosen
     */
    color: number;
    /**
     * field of the unique value renderer, undefined for a single color
     */
    field?: string;
    /**
     * field whose value names a feature when a label is placed on it ("add label"), undefined to leave the layer out of the search
     */
    labelField?: string;
    scheme: TColorScheme;
    /**
     * run a continuous ramp from its end to its start
     */
    reversed: boolean;
    /**
     * with a cyclic ramp and a numeric field: the values one full turn of the ramp covers (i.e. 24 for time zones in hours), values this far apart get the same color
     * undefined for the field's range (minimum and maximum then get the same color)
     */
    period?: number;
    /**
     * colors set for single values of the field, by value key (see GeoJsonLayerUtil.toValueKey)
     */
    overrides: Record<string, number>;
    /**
     * opacity of polygon fills 0..1
     */
    fillOpacity: number;
    /**
     * opacity 0..1 at the border of a band along the inside of polygon borders, fading into the fill (as on a political globe), see GroundFillUtil.drawBands
     */
    bandOpacity: number;
    /**
     * width of that band in kilometers on the ground, 0 for none
     */
    bandWidth: number;
    /**
     * opacity of lines and polygon outlines 0..1
     */
    lineOpacity: number;
    /**
     * opacity of points (markers) 0..1
     */
    pointOpacity: number;
    /**
     * line width in pixels
     */
    lineWidth: number;
    /**
     * lines and polygon outlines drawn dashed, the dashes have a fixed length on the ground (see GeoJsonLayerComponent)
     */
    dashed: boolean;
    /**
     * point diameter in pixels
     */
    pointSize: number;
    /**
     * darken on the night side, like the graticule
     */
    nightDim: boolean;
}

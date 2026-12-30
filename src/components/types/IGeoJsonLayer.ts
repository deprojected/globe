import { TFontStyle, TTextFont } from "../../utils/FontUtil";
import { LineString, MultiLineString, MultiPoint, MultiPolygon, Point, Polygon, Position } from "geojson";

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
    /**
     * where the name of a line goes, a copy of it centered at each of these positions on the line (or the nearest point of it), in place of the search along the line
     * only set by built-in layers (the graticule, the date line, the contours and the depth lines, in their files), not by uploads, not stored
     */
    labelAt?: Position[];
    /**
     * the vertices to snap to while drawing (see SnapUtil), where the geometry has more positions, steps along a great circle or a ring
     * only set by drawn elements and other content of the globe, not by uploads, not stored
     */
    vertices?: Position[];
    /**
     * its name is a stand-in, the letter of a corner or coordinates, which something else placed there does not take over
     * only set by other content of the globe while snapping (see SnapContentUtil)
     */
    unnamed?: boolean;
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
export type TBuiltInLayer = 'mgrs' | 'countries' | 'oceans' | 'cities' | 'circles' | 'graticule' | 'rivers' | 'contours' | 'depths' | 'dateline';

/**
 * the kind of geometry a layer holds, layers are listed (and drawn) points first, then lines, then polygons, polygons are drawn with a fill symbol
 */
export type TGeoJsonLayerKind = 'point' | 'line' | 'polygon';

/**
 * the stroke of a line, or of a polygon's outline
 */
export interface ILineStroke {
    color: number;
    /**
     * 0..1
     */
    opacity: number;
    /**
     * in pixels
     */
    width: number;
    /**
     * the dashes have a fixed length on the ground (see GeoJsonLayerComponent)
     */
    dashed: boolean;
}

/**
 * a band on the ground along a symbol, in its color, fading from its full opacity at the geometry to nothing at its width (see GroundFillUtil)
 * along the inside of a polygon's border, on both sides of a line, around a point
 */
export interface IBand {
    /**
     * opacity 0..1 at the geometry (at a polygon's border, at a line, at a point)
     */
    bandOpacity: number;
    /**
     * width in kilometers on the ground, from the geometry to the band's edge (on each side of a line, the radius around a point), 0 for none
     */
    bandWidth: number;
}

/**
 * a round marker
 */
export interface IPointSymbol extends IBand {
    type: 'point';
    color: number;
    /**
     * 0..1
     */
    opacity: number;
    /**
     * diameter in pixels
     */
    size: number;
}

export interface ILineSymbol extends ILineStroke, IBand {
    type: 'line';
}

/**
 * a polygon's fill (drawn onto the ground, see GroundFillUtil), the band along the inside of its border (fading into the fill, as on a political globe), and its outline
 */
export interface IFillSymbol extends IBand {
    type: 'fill';
    color: number;
    /**
     * opacity of the fill 0..1
     */
    opacity: number;
    outline: ILineStroke;
    /**
     * true: the outline takes the fill's color, lightened (so it shows on an opaque fill), outline.color is not used then
     * with a field, every value's outline then follows that value's color, unless the value sets an outline color of its own
     */
    outlineFromFill: boolean;
}

export type TSymbol = IPointSymbol | ILineSymbol | IFillSymbol;

/**
 * the names of a layer's features lying on the ground, like printed on a globe, from the layer's label field (see GroundNameUtil)
 * points: beside the point, lines: along the line (in italics by default), polygons: in capitals along the parallel through a point deep inside the feature's largest polygon, its letters sized by that polygon's area (see AreaLabelUtil)
 * the names of all layers are placed together, names that would overlap one placed before are left out
 */
export interface IAreaLabelSymbol {
    type: 'areaText';
    shown: boolean;
    /**
     * the serif by default, like on a printed globe
     */
    font: TTextFont;
    /**
     * italic for lines by default, plain for points and polygons (see toDefaultNameStyle)
     */
    fontStyle: TFontStyle;
    color: number;
    /**
     * 0..1
     */
    opacity: number;
    /**
     * height of the letters on the ground, in km, for polygons of the largest names, smaller polygons get smaller letters (down to AreaLabelUtil.MIN_SIZE_SHARE of it)
     */
    size: number;
    /**
     * for lines: how far the middle of a name is from its line, in letter heights, to the left of the line as the name is read (above it, going east), negative to the right, 0 on the line
     */
    offset: number;
}
export type TSymbolType = TSymbol['type'];

/**
 * the order of the names of a layer by a numeric field, features without a number in it come last
 */
export interface ILabelRank {
    field: string;
    /**
     * true: the highest value first (i.e. population), false: the lowest first (i.e. a scale rank)
     */
    descending: boolean;
}

/**
 * what a single value of the field changes on the layer's base symbol, everything left out comes from the base symbol (the color from the scheme)
 * only the properties of the layer's symbol type are used
 */
export interface ISymbolOverride {
    color?: number;
    opacity?: number;
    size?: number;
    width?: number;
    dashed?: boolean;
    bandOpacity?: number;
    bandWidth?: number;
    outline?: Partial<ILineStroke>;
}

/**
 * a geojson file uploaded through the layers panel (or a built-in layer), drawn on the terrain
 * a layer holds one kind of geometry only (uploads are split by kind, see GeoJsonLayerUtil.parse), its symbol type follows that kind
 * symbology: a base symbol, used as it is for all features, or with a field, a unique value renderer (every distinct value of the field gets its color from a scheme, and can override any property of the base symbol)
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
    /**
     * true for the layer of a group of elements drawn on the globe, its file name is the group's, its features come from the elements (see DrawingUtil.toLayers)
     */
    drawn?: boolean;
    features: IGeoJsonLayerFeature[];
    visible: boolean;
    /**
     * the base symbol, its type follows the layer's kind (point, line, fill for polygons), see GeoJsonLayerUtil.kindOf
     * with a field its color is not used (the scheme gives the colors)
     */
    symbol: TSymbol;
    /**
     * field of the unique value renderer, undefined for the base symbol alone
     */
    field?: string;
    /**
     * field whose value names a feature when a label is placed on it ("add label"), undefined to leave the layer out of the search
     * also the names on the ground (see areaLabels)
     */
    labelField?: string;
    /**
     * the order in which the names of points and lines are placed on the ground, by a numeric field (i.e. the population of cities), undefined for the order of the features (points) or their length (lines)
     * like the label field, it belongs to the layer's data, not to its look
     */
    labelRank?: ILabelRank;
    /**
     * the names of the features on the ground (see IAreaLabelSymbol), part of the layer's look
     */
    areaLabels: IAreaLabelSymbol;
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
     * what single values of the field change on the base symbol, by value key (see GeoJsonLayerUtil.toValueKey)
     */
    overrides: Record<string, ISymbolOverride>;
    /**
     * opacity of the whole layer 0..1, multiplies the opacities of its symbols
     */
    opacity: number;
    /**
     * darken on the night side, like the graticule
     */
    nightDim: boolean;
}

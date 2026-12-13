import { Position } from "geojson";
import { IUniform, Texture, WebGLProgramParametersWithUniforms } from "three";
import { IFillSymbol, IGeoJsonLayer } from "../components/types/IGeoJsonLayer";
import { GeoJsonLayerGeometryUtil } from "./GeoJsonLayerGeometryUtil";
import { GeoJsonLayerUtil } from "./GeoJsonLayerUtil";
import { GeoUtil } from "./GeoUtil";
import { TerrainUtil } from "./TerrainUtil";
import { TwilightShaderUtil } from "./TwilightShaderUtil";
import { DISPLACEMENT_FRAGMENT_PARS } from "./BaseStyleShaderUtil";

/**
 * a 2d canvas context, or the subset of it used here (so the drawing can be tested without a browser)
 */
export type TGroundFillContext = Pick<CanvasRenderingContext2D, 'beginPath' | 'moveTo' | 'lineTo' | 'closePath' | 'fill' | 'clearRect' | 'drawImage' | 'save' | 'restore' | 'clip' | 'stroke' | 'setTransform'> & {
    fillStyle: string | CanvasGradient | CanvasPattern;
    strokeStyle: string | CanvasGradient | CanvasPattern;
    globalAlpha: number;
    globalCompositeOperation: GlobalCompositeOperation;
    lineWidth: number;
    lineJoin: CanvasLineJoin;
    lineCap: CanvasLineCap;
};

/**
 * kilometers per degree of latitude (and of longitude at the equator)
 */
const KM_PER_DEG = 111.32;

/**
 * strokes a band is built from, each a little narrower than the one before
 */
const BAND_STEPS = 10;

/**
 * the band's opacity at a share t of its width in from the border (1 at the border, 0 at its inner edge), easing out into the fill
 */
const toBandProfile = (t: number): number => (1 - t) ** 2;

/**
 * the widest a band is stretched in longitude near the poles (see drawBands)
 */
const BAND_STRETCH_MAX = 5;

/**
 * true for an edge that is not a border on the ground: along the antimeridian (where datasets cut polygons) or along a pole (where rings around it are closed, see GeoJsonLayerGeometryUtil.toRing)
 */
const isSeam = ([lonA, latA]: [number, number], [lonB, latB]: [number, number]): boolean => {
    const onAntimeridian = (lon: number) => Math.abs(((lon % 360) + 360) % 360 - 180) < 1e-9;
    return (onAntimeridian(lonA) && onAntimeridian(lonB) && lonA === lonB) || (Math.abs(latA) >= 90 - 1e-9 && Math.abs(latB) >= 90 - 1e-9);
};

const isPolygon = (layer: IGeoJsonLayer, feature: number): boolean => {
    const type = layer.features[feature].geometry.type;
    return type === 'Polygon' || type === 'MultiPolygon';
};

/**
 * the fill symbol of every feature (with the layer's opacity), undefined for a layer that is not a polygon layer
 */
const fillSymbolsOf = (layer: IGeoJsonLayer): IFillSymbol[] | undefined =>
    layer.symbol.type === 'fill' ? GeoJsonLayerUtil.featureSymbols(layer) as IFillSymbol[] : undefined;

/**
 * a number per features array, by identity
 */
const featuresIds = new WeakMap<IGeoJsonLayer['features'], number>();
let nextFeaturesId = 1;
const featuresIdOf = (features: IGeoJsonLayer['features']): number => {
    let id = featuresIds.get(features);
    if (id === undefined) {
        id = nextFeaturesId++;
        featuresIds.set(features, id);
    }
    return id;
};

const isBandedSymbol = (symbol: IFillSymbol): boolean => symbol.bandOpacity > 0 && symbol.bandWidth > 0;

/**
 * the distinct values of the given features' symbols, in order of first appearance
 */
const distinctOf = (symbols: IFillSymbol[], features: number[], value: (symbol: IFillSymbol) => number): number[] =>
    Array.from(new Set(features.map(feature => value(symbols[feature]))));

/**
 * polygon fills of the geojson layers, drawn into an equirectangular texture that the globe's land material blends over its own colors
 * so the fills are lit, shaded and shadowed exactly like the ground they cover, and fade into the night with it
 *
 * the texture spans lon -180..180 left to right and lat 90..-90 top to bottom, as the land's color map (see SphereCapUtil.createUvs)
 * the features of a layer that share a fill opacity are drawn opaque into a scratch canvas first, then composited with that opacity, so overlapping polygons of one layer do not add up
 * layers higher in the list are drawn over those below them (see GeoJsonLayerUtil.sortByKind)
 *
 * @author deprojected
 * @since 08.12.2026
 */
export class GroundFillUtil {

    /**
     * texture widths (twice the height): about 10 km per pixel at the equator, about 20 km where the browser refuses a canvas that large
     * the larger one takes 32 MB on the GPU (plus mipmaps) and a canvas of 32 MB in the browser, plus a scratch canvas of 32 MB while drawing
     * (8192 took four times as much, together with the other textures that was enough to lose the graphics context on smaller GPUs)
     */
    static readonly WIDTH_LARGE = 4096;
    static readonly WIDTH_SMALL = 2048;

    /**
     * the texture widths to try, largest first, those the GPU supports (see WIDTH_LARGE)
     */
    static toWidths(maxTextureSize: number): number[] {
        return [GroundFillUtil.WIDTH_LARGE, GroundFillUtil.WIDTH_SMALL].filter(width => width <= maxTextureSize || width === GroundFillUtil.WIDTH_SMALL);
    }

    static toX(lon: number, width: number): number {
        return (lon + 180) / 360 * width;
    }

    static toY(lat: number, height: number): number {
        return (90 - lat) / 180 * height;
    }

    /**
     * the layers whose fills are drawn: visible, with polygons of which any has a fill or a band
     */
    static isFilled(layer: IGeoJsonLayer): boolean {
        if (!layer.visible || layer.symbol.type !== 'fill') {
            return false;
        }
        const symbols = fillSymbolsOf(layer)!;
        return symbols.some((symbol, feature) => (symbol.opacity > 0 || isBandedSymbol(symbol)) && isPolygon(layer, feature));
    }

    /**
     * text that changes whenever the drawn fills would, i.e. not for a change of a line or point layer, or of a polygon layer's outline, so the texture is only drawn again when needed
     * the features are told apart by identity (a new upload, built-in features loaded), not by content
     */
    static toDrawKey(layers: IGeoJsonLayer[]): string {
        return JSON.stringify(layers.filter(GroundFillUtil.isFilled).map(layer => {
            const symbols = fillSymbolsOf(layer)!;
            return [layer.id, featuresIdOf(layer.features), symbols.map(s => [s.color, s.opacity, s.bandOpacity, s.bandWidth])];
        }));
    }

    /**
     * add the rings of one polygon to the current path, at the given horizontal offset (in pixels)
     * the rings are unwrapped across the antimeridian, so a polygon crossing it reaches past the canvas edge, it is drawn once more a full width further to cover the other side
     */
    static addPolygonPath(context: TGroundFillContext, rings: Position[][], width: number, height: number, offsetX: number): void {
        for (const coordinates of rings) {
            const { ring } = GeoJsonLayerGeometryUtil.toRing(coordinates);
            if (ring.length < 3) {
                continue;
            }
            ring.forEach(([lon, lat], i) => {
                const x = GroundFillUtil.toX(lon, width) + offsetX;
                const y = GroundFillUtil.toY(lat, height);
                if (i === 0) {
                    context.moveTo(x, y);
                } else {
                    context.lineTo(x, y);
                }
            });
            context.closePath();
        }
    }

    /**
     * draw the fills of one layer, opaque, in the colors of its symbology
     * @param features indices of the features to draw, all if not given
     */
    static drawLayer(context: TGroundFillContext, layer: IGeoJsonLayer, width: number, height: number, features?: number[]): void {
        const colors = GeoJsonLayerUtil.featureColors(layer);
        const included = features ? new Set(features) : undefined;
        layer.features.forEach(({ geometry }, feature) => {
            if (included && !included.has(feature)) {
                return;
            }
            const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.type === 'MultiPolygon' ? geometry.coordinates : [];
            if (polygons.length === 0) {
                return;
            }
            context.fillStyle = `#${colors[feature].toString(16).padStart(6, '0')}`;
            // three copies, so polygons unwrapped past either edge also cover the other side
            for (const offsetX of [-width, 0, width]) {
                context.beginPath();
                polygons.forEach(rings => GroundFillUtil.addPolygonPath(context, rings, width, height, offsetX));
                // holes cut out, also where a hole shares the path with its outer ring only
                context.fill('evenodd');
            }
        });
    }

    /**
     * draw the bands along the inside of the polygons' borders, fading from the border into the polygon, in the colors of the symbology
     * each band is clipped to its polygon and built from strokes along the border, narrowing step by step, added up ('lighter'), so the opacity falls off by toBandProfile
     * the texture is equirectangular, a kilometer spans more pixels in longitude than in latitude away from the equator: the pen is stretched in longitude by 1 / cos(latitude) of the polygon's middle (up to BAND_STRETCH_MAX)
     * edges along the antimeridian and the poles are not borders, they get no band (see isSeam)
     * every feature with the band width of its symbol, drawn opaque at the border, the band opacity is applied when compositing (see draw)
     * @param features indices of the features to draw, all if not given
     */
    static drawBands(context: TGroundFillContext, layer: IGeoJsonLayer, width: number, height: number, features?: number[]): void {
        const symbols = fillSymbolsOf(layer);
        if (!symbols) {
            return;
        }
        const included = features ? new Set(features) : undefined;
        context.lineJoin = 'round';
        context.lineCap = 'round';
        layer.features.forEach(({ geometry }, feature) => {
            const symbol = symbols[feature];
            if ((included && !included.has(feature)) || symbol.bandWidth <= 0) {
                return;
            }
            const bandPx = symbol.bandWidth / KM_PER_DEG * width / 360;
            const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.type === 'MultiPolygon' ? geometry.coordinates : [];
            const color = `#${symbol.color.toString(16).padStart(6, '0')}`;
            for (const rings of polygons) {
                const unwrapped = rings.map(coordinates => GeoJsonLayerGeometryUtil.toRing(coordinates).ring).filter(ring => ring.length >= 3);
                if (unwrapped.length === 0) {
                    continue;
                }
                const lons = unwrapped[0].map(([lon]) => lon);
                const lats = unwrapped[0].map(([, lat]) => lat);
                const midLat = (Math.min(...lats) + Math.max(...lats)) / 2;
                const stretch = Math.min(BAND_STRETCH_MAX, 1 / Math.max(Math.cos(midLat * Math.PI / 180), 1e-6));
                const minX = GroundFillUtil.toX(Math.min(...lons), width) - bandPx * stretch;
                const maxX = GroundFillUtil.toX(Math.max(...lons), width) + bandPx * stretch;
                // the copies that reach into the texture
                for (const offsetX of [-width, 0, width].filter(offsetX => maxX + offsetX > 0 && minX + offsetX < width)) {
                    const toPx = ([lon, lat]: [number, number]): [number, number] => [GroundFillUtil.toX(lon, width) + offsetX, GroundFillUtil.toY(lat, height)];
                    context.save();
                    context.beginPath();
                    unwrapped.forEach(ring => {
                        ring.forEach((position, i) => i === 0 ? context.moveTo(...toPx(position)) : context.lineTo(...toPx(position)));
                        context.closePath();
                    });
                    context.clip('evenodd');
                    // the border only, seams left out
                    context.beginPath();
                    unwrapped.forEach(ring => {
                        let drawing = false;
                        ring.forEach((position, i) => {
                            const next = ring[(i + 1) % ring.length];
                            if (isSeam(position, next)) {
                                drawing = false;
                                return;
                            }
                            if (!drawing) {
                                context.moveTo(...toPx(position));
                                drawing = true;
                            }
                            context.lineTo(...toPx(next));
                        });
                    });
                    // the path is fixed in pixels already, the transform shapes the pen only
                    context.setTransform(stretch, 0, 0, 1, 0, 0);
                    context.globalCompositeOperation = 'lighter';
                    context.strokeStyle = color;
                    for (let step = 1; step <= BAND_STEPS; step++) {
                        // this stroke reaches step / BAND_STEPS of the band's width into the polygon (half of it lies outside, clipped)
                        context.globalAlpha = toBandProfile((step - 1) / BAND_STEPS) - toBandProfile(step / BAND_STEPS);
                        context.lineWidth = 2 * bandPx * step / BAND_STEPS;
                        context.stroke();
                    }
                    context.restore();
                }
            }
        });
    }

    /**
     * draw the fills of all given layers, from the bottom of the list up, each layer's fills by their opacity, then its bands by their opacity
     * @param scratch a canvas of the same size for one layer at a time
     * @returns true if anything was drawn
     */
    static draw(context: TGroundFillContext, scratch: { context: TGroundFillContext, canvas: CanvasImageSource }, layers: IGeoJsonLayer[], width: number, height: number): boolean {
        context.clearRect(0, 0, width, height);
        const filled = layers.filter(GroundFillUtil.isFilled).reverse();
        for (const layer of filled) {
            const symbols = fillSymbolsOf(layer)!;
            const polygons = layer.features.map((_, feature) => feature).filter(feature => isPolygon(layer, feature));
            const filledFeatures = polygons.filter(feature => symbols[feature].opacity > 0);
            for (const opacity of distinctOf(symbols, filledFeatures, s => s.opacity)) {
                scratch.context.clearRect(0, 0, width, height);
                scratch.context.globalAlpha = 1;
                GroundFillUtil.drawLayer(scratch.context, layer, width, height, filledFeatures.filter(feature => symbols[feature].opacity === opacity));
                context.globalAlpha = opacity;
                context.drawImage(scratch.canvas, 0, 0);
            }
            const bandedFeatures = polygons.filter(feature => isBandedSymbol(symbols[feature]));
            for (const opacity of distinctOf(symbols, bandedFeatures, s => s.bandOpacity)) {
                scratch.context.clearRect(0, 0, width, height);
                GroundFillUtil.drawBands(scratch.context, layer, width, height, bandedFeatures.filter(feature => symbols[feature].bandOpacity === opacity));
                context.globalAlpha = opacity;
                context.drawImage(scratch.canvas, 0, 0);
            }
        }
        context.globalAlpha = 1;
        return filled.length > 0;
    }

    /**
     * blend the fill texture over the land's color, before the lighting and the twilight term, so the fills are shaded like the ground
     * fills under water are dimmed by its depth, as lines on the seafloor are (see TerrainUtil.toWaterDimWeight), read from the land's displacement map
     * the texture holds premultiplied colors (see GlobeComponent), so the edges of the fills do not darken in the mipmaps
     * to be applied after the twilight term, which also inserts its code after the color map
     */
    static patchTerrainShader(shader: WebGLProgramParametersWithUniforms, fillMap: IUniform<Texture>): void {
        shader.uniforms.uGroundFill = fillMap;
        shader.fragmentShader = TwilightShaderUtil.replaceOnce(shader.fragmentShader, '#include <map_fragment>', `#include <map_fragment>
${FRAGMENT_MAIN}`);
        shader.fragmentShader = TwilightShaderUtil.replaceOnce(shader.fragmentShader, '#include <common>', `#include <common>
${FRAGMENT_PARS}`);
    }

}

const FRAGMENT_PARS = /* glsl */`
uniform sampler2D uGroundFill;
${DISPLACEMENT_FRAGMENT_PARS}
`;

const FRAGMENT_MAIN = /* glsl */`
#ifdef USE_MAP
    vec4 groundFill = texture2D( uGroundFill, vMapUv );
    float groundFillDim = 1.0;
    #ifdef USE_DISPLACEMENTMAP
        float groundFillDepth = max( 0.0, ${GeoUtil.TERRAIN_SEA_LEVEL_VALUE.toFixed(6)} - texture2D( displacementMap, vMapUv ).x ) * ${GeoUtil.TERRAIN_DISPLACEMENT_SCALE.toFixed(6)};
        groundFillDim = ${TerrainUtil.WATER_DIM_MIN.toFixed(4)} + ${(1 - TerrainUtil.WATER_DIM_MIN).toFixed(4)} * exp( - groundFillDepth / ${TerrainUtil.WATER_DIM_DEPTH.toFixed(6)} );
    #endif
    diffuseColor.rgb = diffuseColor.rgb * ( 1.0 - groundFill.a ) + groundFill.rgb * groundFillDim;
#endif
`;

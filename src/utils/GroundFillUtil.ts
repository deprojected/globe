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
export type TGroundFillContext = Pick<CanvasRenderingContext2D, 'beginPath' | 'moveTo' | 'lineTo' | 'closePath' | 'fill' | 'clearRect' | 'drawImage'> & {
    fillStyle: string | CanvasGradient | CanvasPattern;
    globalAlpha: number;
    /**
     * the pixels of the whole canvas, unpremultiplied rgba, see drawBands
     */
    getImageData(sx: number, sy: number, sw: number, sh: number): { data: Uint8ClampedArray };
    putImageData(imageData: ImageData, dx: number, dy: number): void;
};

/**
 * kilometers per degree of latitude (and of longitude at the equator)
 */
const KM_PER_DEG = 111.32;

/**
 * the band's opacity at a share t of its width in from the border (1 at the border, 0 at its inner edge), easing out into the fill
 */
const toBandProfile = (t: number): number => (1 - t) ** 2;

/**
 * the narrowest a pixel is in longitude, as a share of its height, near the poles (where the texture's pixels shrink to nothing on the ground)
 */
const MIN_PIXEL_ASPECT = 1e-3;

/**
 * a distance larger than any on the ground, in km squared
 */
const FAR = 1e20;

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
 * the bands along the borders are computed per pixel from the distance to the border (see drawBands), so they fade out smoothly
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
     * the polygons of a layer as pixels: the index of the feature plus one, 0 where there is none
     * polygons are filled even-odd per feature (as drawLayer does), later features over earlier ones, at the pixels' centers (without antialiasing), wrapped across the antimeridian
     */
    static rasterize(layer: IGeoJsonLayer, width: number, height: number): Uint32Array {
        const ids = new Uint32Array(width * height);
        layer.features.forEach(({ geometry }, feature) => {
            const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.type === 'MultiPolygon' ? geometry.coordinates : [];
            // the edges of all rings, in pixels, ordered top to bottom
            const edges: [number, number, number, number][] = [];
            for (const rings of polygons) {
                for (const coordinates of rings) {
                    const { ring } = GeoJsonLayerGeometryUtil.toRing(coordinates);
                    if (ring.length < 3) {
                        continue;
                    }
                    ring.forEach(([lonA, latA], i) => {
                        const [lonB, latB] = ring[(i + 1) % ring.length];
                        const [xA, yA, xB, yB] = [GroundFillUtil.toX(lonA, width), GroundFillUtil.toY(latA, height), GroundFillUtil.toX(lonB, width), GroundFillUtil.toY(latB, height)];
                        if (yA !== yB) {
                            edges.push(yA < yB ? [xA, yA, xB, yB] : [xB, yB, xA, yA]);
                        }
                    });
                }
            }
            if (edges.length === 0) {
                return;
            }
            const rowMin = Math.max(0, Math.ceil(Math.min(...edges.map(e => e[1])) - 0.5));
            const rowMax = Math.min(height - 1, Math.ceil(Math.max(...edges.map(e => e[3])) - 0.5) - 1);
            if (rowMax < rowMin) {
                return;
            }
            // where the edges cross the center line of each row
            const crossings: number[][] = Array.from({ length: rowMax - rowMin + 1 }, () => []);
            for (const [xA, yA, xB, yB] of edges) {
                const first = Math.max(rowMin, Math.ceil(yA - 0.5));
                const last = Math.min(rowMax, Math.ceil(yB - 0.5) - 1);
                for (let row = first; row <= last; row++) {
                    crossings[row - rowMin].push(xA + (row + 0.5 - yA) * (xB - xA) / (yB - yA));
                }
            }
            crossings.forEach((xs, index) => {
                const offset = (rowMin + index) * width;
                xs.sort((a, b) => a - b);
                for (let k = 0; k + 1 < xs.length; k += 2) {
                    const end = Math.ceil(xs[k + 1] - 0.5);
                    for (let x = Math.ceil(xs[k] - 0.5); x < end; x++) {
                        ids[offset + ((x % width) + width) % width] = feature + 1;
                    }
                }
            });
        });
        return ids;
    }

    /**
     * the distance of every pixel to the nearest border in kilometers on the ground, a border being where the feature changes between neighbouring pixels (into another feature, a hole or the outside)
     * the antimeridian and the poles are no borders (a feature continues across them), so bands do not run along the seams where datasets cut polygons
     * an exact euclidean distance transform (Felzenszwalb and Huttenlocher), a pixel spans less in longitude than in latitude away from the equator (cos of its latitude), rows wrap across the antimeridian
     * @param maxKm distances up to this are exact, larger ones are at least this (or FAR), rows are wrapped by this distance at most
     */
    static toBorderDistances(ids: Uint32Array, width: number, height: number, maxKm: number): Float32Array {

        const kmY = KM_PER_DEG * 180 / height;
        // squared distances, first vertical (to the nearest border in the column), then overall
        // farther than maxKm is not needed: such a column can not give a distance up to maxKm, it is left out of the rows' envelopes (which makes them much faster)
        const squared = new Float32Array(width * height);
        const maxRows = maxKm / kmY;

        // borders: pixels with a neighbour of another feature, across the antimeridian, not across the poles
        const borders = new Uint8Array(width * height);
        for (let y = 0; y < height; y++) {
            const offset = y * width;
            for (let x = 0; x < width; x++) {
                const i = offset + x;
                const id = ids[i];
                borders[i] = (ids[x + 1 < width ? i + 1 : offset] !== id
                    || ids[x > 0 ? i - 1 : offset + width - 1] !== id
                    || (y > 0 && ids[i - width] !== id)
                    || (y < height - 1 && ids[i + width] !== id)) ? 1 : 0;
            }
        }

        // columns: the rows to the nearest border above, then below, row by row (all columns at once, in memory order)
        const nearest = new Int32Array(width).fill(-1);
        for (let y = 0; y < height; y++) {
            const offset = y * width;
            for (let x = 0; x < width; x++) {
                if (borders[offset + x]) {
                    nearest[x] = y;
                }
                squared[offset + x] = nearest[x] >= 0 ? y - nearest[x] : Infinity;
            }
        }
        nearest.fill(-1);
        for (let y = height - 1; y >= 0; y--) {
            const offset = y * width;
            for (let x = 0; x < width; x++) {
                if (borders[offset + x]) {
                    nearest[x] = y;
                }
                const rows = Math.min(squared[offset + x], nearest[x] >= 0 ? nearest[x] - y : Infinity);
                squared[offset + x] = rows <= maxRows ? rows * rows * kmY * kmY : FAR;
            }
        }

        // rows: the lower envelope of the parabolas over the columns' distances, wrapped across the antimeridian
        const values = new Float64Array(width * 3);
        // per site of the envelope: its index, its value plus its position squared, where it starts
        const sites = new Int32Array(width * 3);
        const heights = new Float64Array(width * 3);
        const bounds = new Float64Array(width * 3 + 1);
        for (let y = 0; y < height; y++) {
            const offset = y * width;
            const row = squared.subarray(offset, offset + width);
            const lat = 90 - (y + 0.5) * 180 / height;
            const kmX = kmY * Math.max(Math.cos(lat * Math.PI / 180), MIN_PIXEL_ASPECT);
            const k2 = kmX * kmX;
            const wrap = Math.min(width, Math.ceil(maxKm / kmX) + 1);
            const n = width + 2 * wrap;
            values.set(row.subarray(width - wrap), 0);
            values.set(row, wrap);
            values.set(row.subarray(0, wrap), wrap + width);
            let k = -1;
            for (let q = 0; q < n; q++) {
                const fq = values[q];
                if (fq >= FAR) {
                    continue;
                }
                const hq = fq + q * q * k2;
                while (k >= 0) {
                    // where the parabolas of q and the last site meet, in pixels
                    const s = (hq - heights[k]) / (2 * k2 * (q - sites[k]));
                    if (s <= bounds[k]) {
                        k--;
                    } else {
                        k++;
                        sites[k] = q;
                        heights[k] = hq;
                        bounds[k] = s;
                        bounds[k + 1] = Infinity;
                        break;
                    }
                }
                if (k < 0) {
                    k = 0;
                    sites[0] = q;
                    heights[0] = hq;
                    bounds[0] = -Infinity;
                    bounds[1] = Infinity;
                }
            }
            if (k < 0) {
                // no border within maxKm
                row.fill(FAR);
                continue;
            }
            let j = 0;
            for (let x = 0; x < width; x++) {
                const q = x + wrap;
                while (bounds[j + 1] < q) {
                    j++;
                }
                const d = q - sites[j];
                row[x] = d * d * k2 + values[sites[j]];
            }
        }

        for (let i = 0; i < squared.length; i++) {
            squared[i] = Math.sqrt(squared[i]);
        }
        return squared;

    }

    /**
     * the bands along the inside of the polygons' borders, fading from the border into the polygon (see toBandProfile), in the colors and with the widths and opacities of the features' symbols
     * computed per pixel from the distance to the border, so they fade smoothly, and are as wide on the ground at any latitude
     * @param rgba on entry the layer's polygons drawn opaque (see drawLayer), their alpha the coverage of each pixel (antialiased along the borders), on return the bands (unpremultiplied)
     */
    static drawBands(layer: IGeoJsonLayer, width: number, height: number, rgba: Uint8ClampedArray): void {

        const symbols = fillSymbolsOf(layer);
        const banded = symbols?.map(isBandedSymbol) ?? [];
        if (!symbols || !banded.some(b => b)) {
            rgba.fill(0);
            return;
        }
        const maxKm = Math.max(...symbols.filter(isBandedSymbol).map(s => s.bandWidth));
        const ids = GroundFillUtil.rasterize(layer, width, height);
        const distances = GroundFillUtil.toBorderDistances(ids, width, height, maxKm);

        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                const i = y * width + x;
                const coverage = rgba[i * 4 + 3] / 255;
                let id = ids[i];
                // a pixel partly covered along the border, its center outside: the feature of a neighbour
                if (id === 0 && coverage > 0) {
                    id = ids[y * width + (x + 1) % width] || ids[y * width + (x + width - 1) % width] || (y > 0 ? ids[i - width] : 0) || (y < height - 1 ? ids[i + width] : 0);
                }
                const symbol = id > 0 && banded[id - 1] ? symbols[id - 1] : undefined;
                const t = symbol ? distances[i] / symbol.bandWidth : 1;
                if (!symbol || t >= 1 || coverage === 0) {
                    rgba[i * 4 + 3] = 0;
                    continue;
                }
                rgba[i * 4] = (symbol.color >> 16) & 0xff;
                rgba[i * 4 + 1] = (symbol.color >> 8) & 0xff;
                rgba[i * 4 + 2] = symbol.color & 0xff;
                rgba[i * 4 + 3] = Math.round(toBandProfile(t) * symbol.bandOpacity * coverage * 255);
            }
        }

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
            if (polygons.some(feature => isBandedSymbol(symbols[feature]))) {
                // all polygons opaque, for the coverage of the pixels along the borders, then the bands with their opacities in place of them
                scratch.context.clearRect(0, 0, width, height);
                scratch.context.globalAlpha = 1;
                GroundFillUtil.drawLayer(scratch.context, layer, width, height);
                const image = scratch.context.getImageData(0, 0, width, height);
                GroundFillUtil.drawBands(layer, width, height, image.data);
                scratch.context.putImageData(image as ImageData, 0, 0);
                context.globalAlpha = 1;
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

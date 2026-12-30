import { Position } from "geojson";
import { IUniform, Texture, WebGLProgramParametersWithUniforms } from "three";
import { IBand, IFillSymbol, IGeoJsonLayer } from "../components/types/IGeoJsonLayer";
import { GeoJsonLayerGeometryUtil } from "./GeoJsonLayerGeometryUtil";
import { GeoJsonLayerUtil } from "./GeoJsonLayerUtil";
import { GeoUtil } from "./GeoUtil";
import { TerrainUtil } from "./TerrainUtil";
import { TwilightShaderUtil } from "./TwilightShaderUtil";
import { DISPLACEMENT_FRAGMENT_PARS } from "./BaseStyleShaderUtil";

/**
 * a 2d canvas context, or the subset of it used here (so the drawing can be tested without a browser)
 */
export type TGroundFillContext = Pick<CanvasRenderingContext2D, 'beginPath' | 'moveTo' | 'lineTo' | 'closePath' | 'fill' | 'clearRect'> & {
    fillStyle: string | CanvasGradient | CanvasPattern;
    globalAlpha: number;
    globalCompositeOperation: GlobalCompositeOperation;
    /**
     * the pixels of the whole canvas, unpremultiplied rgba, see drawBands
     */
    getImageData(sx: number, sy: number, sw: number, sh: number): { data: Uint8ClampedArray };
    putImageData(imageData: ImageData, dx: number, dy: number): void;
};

/**
 * kilometers per degree of latitude (and of longitude at the equator), on the sphere of 6371 km all ground measures use (see GreatCircleUtil.EARTH_RADIUS_KM)
 */
const KM_PER_DEG = 111.195;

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

/**
 * the coverage (0..255) from which a pixel counts as fully covered: the browser rounds the part of every polygon, so parts that fill a pixel can add up to a little less
 */
const FULL_COVERAGE = 244;

/**
 * the coverage (0..255) from which a pixel with covered pixels all around counts as fully covered too: the browser leaves out the thinnest parts of polygons, i.e. along borders that run nearly east to west (see closePixels)
 */
const GAP_COVERAGE = 200;

/**
 * put a color over (or next to) a pixel, in place, unpremultiplied
 * @param keep the share of the pixel's opacity that stays visible
 * @param alpha the opacity added (0..1)
 */
const mixPixel = (target: Uint8ClampedArray | number[], offset: number, keep: number, red: number, green: number, blue: number, alpha: number): void => {
    const below = target[offset + 3] / 255 * keep;
    const sum = below + alpha;
    if (sum <= 0) {
        target[offset + 3] = 0;
        return;
    }
    target[offset] = (target[offset] * below + red * alpha) / sum;
    target[offset + 1] = (target[offset + 1] * below + green * alpha) / sum;
    target[offset + 2] = (target[offset + 2] * below + blue * alpha) / sum;
    target[offset + 3] = sum * 255;
};

/**
 * the pixels that the layers stacked so far cover in part only, not yet put onto the layers below (see GroundFillUtil.stackLayer)
 */
export interface IOpenPixels {
    /**
     * how much of each pixel is covered (0..255), 0 if it is not open
     */
    coverage: Uint8Array;
    /**
     * 1 for the pixels that were covered fully, by one layer or by several joined
     */
    closed: Uint8Array;
    /**
     * the color (unpremultiplied rgba, 0..255) of the open pixels by their index
     */
    colors: Map<number, number[]>;
}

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
 * true for the features of point and line layers, whose bands are drawn around them (see drawStrokeBands)
 */
const isPointOrLine = (layer: IGeoJsonLayer, feature: number): boolean => !isPolygon(layer, feature);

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

const isBandedSymbol = (symbol: IBand): boolean => symbol.bandOpacity > 0 && symbol.bandWidth > 0;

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
 * the features of a layer that share a fill opacity are drawn opaque into a scratch canvas first, then joined with that opacity, so overlapping polygons of one layer do not add up
 * along a border two polygons share each covers a part of the pixels, drawn over each other these parts leave the ground shining through (a half over a half covers three quarters), so the parts are added up instead (see toCoverage, joinFills)
 * the bands along the borders are computed per pixel from the distance to the border (see drawBands), so they fade out smoothly
 * layers higher in the list are drawn over those below them (see GeoJsonLayerUtil.sortByKind), polygons of two layers that share a border (countries and oceans) join without a seam too (see stackLayer)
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
     * the layers drawn into the texture: visible polygon layers of which any polygon has a fill or a band, visible point and line layers of which any feature has a band
     */
    static isFilled(layer: IGeoJsonLayer): boolean {
        if (!layer.visible) {
            return false;
        }
        const symbols = GeoJsonLayerUtil.featureSymbols(layer);
        return layer.symbol.type === 'fill'
            ? symbols.some((symbol, feature) => ((symbol as IFillSymbol).opacity > 0 || isBandedSymbol(symbol)) && isPolygon(layer, feature))
            : symbols.some((symbol, feature) => isBandedSymbol(symbol) && isPointOrLine(layer, feature));
    }

    /**
     * text that changes whenever the texture would, i.e. not for a change of a point's size, a line's width or a polygon's outline, so the texture is only drawn again when needed
     * the features are told apart by identity (a new upload, built-in features loaded), not by content
     */
    static toDrawKey(layers: IGeoJsonLayer[]): string {
        return JSON.stringify(layers.filter(GroundFillUtil.isFilled).map(layer => {
            const symbols = GeoJsonLayerUtil.featureSymbols(layer);
            // the opacity of a point or a line is that of its geometry, not drawn here
            return [layer.id, featuresIdOf(layer.features), symbols.map(s => [s.color, s.type === 'fill' ? s.opacity : 0, s.bandOpacity, s.bandWidth])];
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
     * how much of each pixel the given polygons cover together (0..255), the parts added up, so pixels along a border two polygons share are fully covered
     * clears the context, and leaves it cleared
     */
    static toCoverage(context: TGroundFillContext, layer: IGeoJsonLayer, width: number, height: number, features?: number[]): Uint8Array {
        context.clearRect(0, 0, width, height);
        context.globalAlpha = 1;
        context.globalCompositeOperation = 'lighter';
        GroundFillUtil.drawLayer(context, layer, width, height, features);
        context.globalCompositeOperation = 'source-over';
        const { data } = context.getImageData(0, 0, width, height);
        const coverage = new Uint8Array(width * height);
        for (let i = 0; i < coverage.length; i++) {
            const alpha = data[i * 4 + 3];
            coverage[i] = alpha >= FULL_COVERAGE ? 255 : alpha;
        }
        context.clearRect(0, 0, width, height);
        return coverage;
    }

    /**
     * join the fills of further features of a layer to those already there: side by side in a pixel as far as both have room in it, over them where they do not (overlapping polygons)
     * @param target the fills of the layer so far (unpremultiplied rgba), changed in place
     * @param targetCoverage how much of each pixel they cover (0..255), changed in place
     * @param colors the further features drawn opaque (unpremultiplied rgba, only the colors are used)
     * @param coverage how much of each pixel the further features cover (see toCoverage)
     */
    static joinFills(target: Uint8ClampedArray, targetCoverage: Uint8Array, colors: Uint8ClampedArray, coverage: Uint8Array, opacity: number): void {
        for (let i = 0; i < coverage.length; i++) {
            const added = coverage[i];
            if (added === 0) {
                continue;
            }
            const present = targetCoverage[i];
            const overlap = Math.max(0, present + added - 255);
            mixPixel(target, i * 4, present > 0 ? 1 - overlap / present * opacity : 0, colors[i * 4], colors[i * 4 + 1], colors[i * 4 + 2], added / 255 * opacity);
            targetCoverage[i] = Math.min(255, present + added);
        }
    }

    /**
     * put a layer onto those below it, over them where it covers a pixel fully
     * a pixel it covers in part stays open: a further layer that covers the rest (the oceans along the coasts of the countries) is joined to it side by side, and both go onto the layers below as one, so these do not shine through in between
     * call closePixels after the last layer
     * @param target the layers so far (unpremultiplied rgba), changed in place
     * @param open the open pixels, changed in place
     * @param image the layer (unpremultiplied rgba, the coverage is in its alpha)
     * @param coverage how much of each pixel the layer covers (0..255)
     */
    static stackLayer(target: Uint8ClampedArray, open: IOpenPixels, image: Uint8ClampedArray, coverage: Uint8Array): void {
        for (let i = 0; i < coverage.length; i++) {
            const added = coverage[i];
            if (added === 0) {
                continue;
            }
            const c = i * 4;
            const alpha = image[c + 3] / 255;
            if (added === 255) {
                open.closed[i] = 1;
                if (open.coverage[i] > 0) {
                    GroundFillUtil.closePixel(target, open, i);
                }
                if (alpha > 0) {
                    mixPixel(target, c, 1 - alpha, image[c], image[c + 1], image[c + 2], alpha);
                }
                continue;
            }
            const present = open.coverage[i];
            if (present === 0) {
                open.coverage[i] = added;
                open.colors.set(i, [image[c], image[c + 1], image[c + 2], image[c + 3]]);
                continue;
            }
            const overlap = Math.max(0, present + added - 255);
            mixPixel(open.colors.get(i)!, 0, 1 - overlap / present * alpha * 255 / added, image[c], image[c + 1], image[c + 2], alpha);
            open.coverage[i] = Math.min(255, present + added);
            if (open.coverage[i] >= FULL_COVERAGE) {
                open.closed[i] = 1;
                GroundFillUtil.closePixel(target, open, i);
            }
        }
    }

    /**
     * put an open pixel onto the layers below, one that is covered but for rounding as fully covered
     * @param fullCoverage the coverage from which it counts as that
     */
    private static closePixel(target: Uint8ClampedArray, open: IOpenPixels, i: number, fullCoverage = FULL_COVERAGE): void {
        const [red, green, blue, opacity] = open.colors.get(i)!;
        const covered = open.coverage[i];
        const alpha = Math.min(1, opacity / (covered >= fullCoverage ? covered : 255));
        mixPixel(target, i * 4, 1 - alpha, red, green, blue, alpha);
        open.coverage[i] = 0;
        open.colors.delete(i);
    }

    /**
     * put all pixels still open onto the layers below (see stackLayer)
     * those nearly covered, with neighbours that are too on all sides, are gaps the browser left between polygons and are filled, those along an outer border (a coast without an ocean) stay antialiased
     */
    static closePixels(target: Uint8ClampedArray, open: IOpenPixels, width: number, height: number): void {
        const isCovered = (x: number, y: number): boolean => {
            const i = y * width + (x + width) % width;
            return y < 0 || y >= height || open.closed[i] === 1 || open.coverage[i] >= GAP_COVERAGE;
        };
        const pixels = Array.from(open.colors.keys());
        // all found before the first is closed, which resets its coverage
        const gaps = pixels.map(i => {
            const [x, y] = [i % width, Math.floor(i / width)];
            return [-1, 0, 1].every(dy => [-1, 0, 1].every(dx => isCovered(x + dx, y + dy)));
        });
        pixels.forEach((i, k) => GroundFillUtil.closePixel(target, open, i, gaps[k] ? GAP_COVERAGE : FULL_COVERAGE));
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
     * @param maxKm distances up to this are exact, larger ones are at least this (or FAR)
     */
    static toBorderDistances(ids: Uint32Array, width: number, height: number, maxKm: number): Float32Array {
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
        return GroundFillUtil.toDistances(borders, width, height, maxKm);
    }

    /**
     * the distance of every pixel to the nearest of the given pixels (sites) in kilometers on the ground
     * an exact euclidean distance transform (Felzenszwalb and Huttenlocher), a pixel spans less in longitude than in latitude away from the equator (cos of its latitude), rows wrap across the antimeridian
     * @param sites 1 for the pixels distances are measured to
     * @param maxKm distances up to this are exact, larger ones are at least this (or FAR), rows are wrapped by this distance at most
     * @param nearest if given, set to the index of the nearest site of every pixel (-1 if there is none within maxKm)
     */
    static toDistances(sites: Uint8Array, width: number, height: number, maxKm: number, nearest?: Int32Array): Float32Array {

        const kmY = KM_PER_DEG * 180 / height;
        // squared distances, first vertical (to the nearest site in the column), then overall
        // farther than maxKm is not needed: such a column can not give a distance up to maxKm, it is left out of the rows' envelopes (which makes them much faster)
        const squared = new Float32Array(width * height);
        const maxRows = maxKm / kmY;
        // the nearest site of every pixel, first in its column
        const nearestSite = nearest ?? new Int32Array(0);
        const track = !!nearest;

        // columns: the rows to the nearest site above, then below, row by row (all columns at once, in memory order)
        const columnSite = new Int32Array(width).fill(-1);
        for (let y = 0; y < height; y++) {
            const offset = y * width;
            for (let x = 0; x < width; x++) {
                if (sites[offset + x]) {
                    columnSite[x] = y;
                }
                squared[offset + x] = columnSite[x] >= 0 ? y - columnSite[x] : Infinity;
                if (track) {
                    nearestSite[offset + x] = columnSite[x] >= 0 ? columnSite[x] * width + x : -1;
                }
            }
        }
        columnSite.fill(-1);
        for (let y = height - 1; y >= 0; y--) {
            const offset = y * width;
            for (let x = 0; x < width; x++) {
                if (sites[offset + x]) {
                    columnSite[x] = y;
                }
                const below = columnSite[x] >= 0 ? columnSite[x] - y : Infinity;
                let rows = squared[offset + x];
                if (below < rows) {
                    rows = below;
                    if (track) {
                        nearestSite[offset + x] = columnSite[x] * width + x;
                    }
                }
                squared[offset + x] = rows <= maxRows ? rows * rows * kmY * kmY : FAR;
            }
        }

        // rows: the lower envelope of the parabolas over the columns' distances, wrapped across the antimeridian
        const values = new Float64Array(width * 3);
        // per parabola of the envelope: its index, its value plus its position squared, where it starts
        const parabolas = new Int32Array(width * 3);
        const heights = new Float64Array(width * 3);
        const bounds = new Float64Array(width * 3 + 1);
        // the nearest site in the column of each value
        const valueSites = new Int32Array(track ? width * 3 : 0);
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
            const rowSites = nearestSite.subarray(offset, offset + width);
            if (track) {
                valueSites.set(rowSites.subarray(width - wrap), 0);
                valueSites.set(rowSites, wrap);
                valueSites.set(rowSites.subarray(0, wrap), wrap + width);
            }
            let k = -1;
            for (let q = 0; q < n; q++) {
                const fq = values[q];
                if (fq >= FAR) {
                    continue;
                }
                const hq = fq + q * q * k2;
                while (k >= 0) {
                    // where the parabolas of q and the last site meet, in pixels
                    const s = (hq - heights[k]) / (2 * k2 * (q - parabolas[k]));
                    if (s <= bounds[k]) {
                        k--;
                    } else {
                        k++;
                        parabolas[k] = q;
                        heights[k] = hq;
                        bounds[k] = s;
                        bounds[k + 1] = Infinity;
                        break;
                    }
                }
                if (k < 0) {
                    k = 0;
                    parabolas[0] = q;
                    heights[0] = hq;
                    bounds[0] = -Infinity;
                    bounds[1] = Infinity;
                }
            }
            if (k < 0) {
                // no site within maxKm
                row.fill(FAR);
                if (track) {
                    rowSites.fill(-1);
                }
                continue;
            }
            let j = 0;
            for (let x = 0; x < width; x++) {
                const q = x + wrap;
                while (bounds[j + 1] < q) {
                    j++;
                }
                const d = q - parabolas[j];
                row[x] = d * d * k2 + values[parabolas[j]];
                if (track) {
                    rowSites[x] = valueSites[parabolas[j]];
                }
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
     * @param pixelCoverage how much of each pixel the layer's polygons cover (see toCoverage)
     * @param rgba the fills of the layer (unpremultiplied), the bands are drawn over them
     */
    static drawBands(layer: IGeoJsonLayer, width: number, height: number, pixelCoverage: Uint8Array, rgba: Uint8ClampedArray): void {

        const symbols = fillSymbolsOf(layer);
        const banded = symbols?.map(isBandedSymbol) ?? [];
        if (!symbols || !banded.some(b => b)) {
            return;
        }
        const maxKm = Math.max(...symbols.filter(isBandedSymbol).map(s => s.bandWidth));
        const ids = GroundFillUtil.rasterize(layer, width, height);
        const distances = GroundFillUtil.toBorderDistances(ids, width, height, maxKm);

        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                const i = y * width + x;
                const coverage = pixelCoverage[i] / 255;
                let id = ids[i];
                // a pixel partly covered along the border, its center outside: the feature of a neighbour
                if (id === 0 && coverage > 0) {
                    id = ids[y * width + (x + 1) % width] || ids[y * width + (x + width - 1) % width] || (y > 0 ? ids[i - width] : 0) || (y < height - 1 ? ids[i + width] : 0);
                }
                const symbol = id > 0 && banded[id - 1] ? symbols[id - 1] : undefined;
                const t = symbol ? distances[i] / symbol.bandWidth : 1;
                if (!symbol || t >= 1 || coverage === 0) {
                    continue;
                }
                const opacity = toBandProfile(t) * symbol.bandOpacity;
                mixPixel(rgba, i * 4, 1 - opacity, (symbol.color >> 16) & 0xff, (symbol.color >> 8) & 0xff, symbol.color & 0xff, opacity * coverage);
            }
        }

    }

    /**
     * the pixels the points and lines of the given features pass through: the index of the feature plus one, 0 elsewhere
     * lines are walked in steps of half a pixel, wrapped across the antimeridian
     */
    static rasterizeStrokes(layer: IGeoJsonLayer, width: number, height: number, include: (feature: number) => boolean): Uint32Array {
        const ids = new Uint32Array(width * height);
        const mark = (x: number, y: number, id: number) => {
            const row = Math.min(height - 1, Math.max(0, Math.floor(y)));
            ids[row * width + ((Math.floor(x) % width) + width) % width] = id;
        };
        const markLine = (coordinates: Position[], id: number) => {
            const points = TerrainUtil.unwrapLons(coordinates).map(([lon, lat]) => [GroundFillUtil.toX(lon, width), GroundFillUtil.toY(lat, height)]);
            for (let i = 1; i < points.length; i++) {
                const [xA, yA] = points[i - 1];
                const [xB, yB] = points[i];
                const steps = Math.max(1, Math.ceil(Math.max(Math.abs(xB - xA), Math.abs(yB - yA)) * 2));
                for (let step = 0; step <= steps; step++) {
                    mark(xA + (xB - xA) * step / steps, yA + (yB - yA) * step / steps, id);
                }
            }
            if (points.length === 1) {
                mark(points[0][0], points[0][1], id);
            }
        };
        layer.features.forEach(({ geometry }, feature) => {
            if (!include(feature)) {
                return;
            }
            const id = feature + 1;
            switch (geometry.type) {
                case 'Point':
                    mark(GroundFillUtil.toX(geometry.coordinates[0], width), GroundFillUtil.toY(geometry.coordinates[1], height), id);
                    break;
                case 'MultiPoint':
                    geometry.coordinates.forEach(([lon, lat]) => mark(GroundFillUtil.toX(lon, width), GroundFillUtil.toY(lat, height), id));
                    break;
                case 'LineString':
                    markLine(geometry.coordinates, id);
                    break;
                case 'MultiLineString':
                    geometry.coordinates.forEach(line => markLine(line, id));
                    break;
            }
        });
        return ids;
    }

    /**
     * the bands around points and on both sides of lines, fading from the geometry outwards (see toBandProfile), in the colors and with the widths and opacities of the features' symbols
     * every pixel takes the band of the nearest point or line (with a band), so bands of neighbouring features meet without adding up
     * @param rgba cleared on entry, on return the bands (unpremultiplied)
     */
    static drawStrokeBands(layer: IGeoJsonLayer, width: number, height: number, rgba: Uint8ClampedArray): void {

        const symbols = GeoJsonLayerUtil.featureSymbols(layer);
        const banded = symbols.map((symbol, feature) => isBandedSymbol(symbol) && isPointOrLine(layer, feature));
        if (!banded.some(b => b)) {
            return;
        }
        const maxKm = Math.max(...symbols.filter((_, feature) => banded[feature]).map(s => s.bandWidth));
        const ids = GroundFillUtil.rasterizeStrokes(layer, width, height, feature => banded[feature]);
        const sites = new Uint8Array(ids.length);
        for (let i = 0; i < ids.length; i++) {
            sites[i] = ids[i] > 0 ? 1 : 0;
        }
        const nearest = new Int32Array(ids.length);
        const distances = GroundFillUtil.toDistances(sites, width, height, maxKm, nearest);

        for (let i = 0; i < ids.length; i++) {
            if (nearest[i] < 0) {
                continue;
            }
            const symbol = symbols[ids[nearest[i]] - 1];
            const t = distances[i] / symbol.bandWidth;
            if (t >= 1) {
                continue;
            }
            rgba[i * 4] = (symbol.color >> 16) & 0xff;
            rgba[i * 4 + 1] = (symbol.color >> 8) & 0xff;
            rgba[i * 4 + 2] = symbol.color & 0xff;
            rgba[i * 4 + 3] = Math.round(toBandProfile(t) * symbol.bandOpacity * 255);
        }

    }

    /**
     * draw the fills of all given layers, from the bottom of the list up, each layer's fills by their opacity, then its bands, the bands of point and line layers
     * @param scratch the context of a canvas of the same size, for the polygons of one layer at a time
     * @returns true if anything was drawn
     */
    static draw(context: TGroundFillContext, scratch: TGroundFillContext, layers: IGeoJsonLayer[], width: number, height: number): boolean {
        context.clearRect(0, 0, width, height);
        const filled = layers.filter(GroundFillUtil.isFilled).reverse();
        if (filled.length === 0) {
            return false;
        }
        const target = context.getImageData(0, 0, width, height);
        const open: IOpenPixels = { coverage: new Uint8Array(width * height), closed: new Uint8Array(width * height), colors: new Map() };
        for (const layer of filled) {
            scratch.clearRect(0, 0, width, height);
            const { data } = scratch.getImageData(0, 0, width, height);
            const coverage = new Uint8Array(width * height);
            if (layer.symbol.type === 'fill') {
                GroundFillUtil.drawPolygons(scratch, layer, width, height, data, coverage);
            } else {
                GroundFillUtil.drawStrokeBands(layer, width, height, data);
                for (let i = 0; i < coverage.length; i++) {
                    coverage[i] = data[i * 4 + 3] > 0 ? 255 : 0;
                }
            }
            GroundFillUtil.stackLayer(target.data, open, data, coverage);
        }
        GroundFillUtil.closePixels(target.data, open, width, height);
        context.putImageData(target as ImageData, 0, 0);
        return true;
    }

    /**
     * the fills of a polygon layer by their opacity, then its bands over them
     * @param rgba cleared on entry, on return the layer (unpremultiplied)
     * @param coverage zero on entry, on return how much of each pixel the layer covers (0..255)
     */
    private static drawPolygons(scratch: TGroundFillContext, layer: IGeoJsonLayer, width: number, height: number, rgba: Uint8ClampedArray, coverage: Uint8Array): void {
        const symbols = fillSymbolsOf(layer)!;
        const polygons = layer.features.map((_, feature) => feature).filter(feature => isPolygon(layer, feature));
        const filledFeatures = polygons.filter(feature => symbols[feature].opacity > 0);
        for (const opacity of distinctOf(symbols, filledFeatures, s => s.opacity)) {
            const features = filledFeatures.filter(feature => symbols[feature].opacity === opacity);
            const added = GroundFillUtil.toCoverage(scratch, layer, width, height, features);
            GroundFillUtil.drawLayer(scratch, layer, width, height, features);
            GroundFillUtil.joinFills(rgba, coverage, scratch.getImageData(0, 0, width, height).data, added, opacity);
        }
        if (polygons.some(feature => isBandedSymbol(symbols[feature]))) {
            const all = GroundFillUtil.toCoverage(scratch, layer, width, height);
            GroundFillUtil.drawBands(layer, width, height, all, rgba);
            for (let i = 0; i < coverage.length; i++) {
                coverage[i] = Math.max(coverage[i], all[i]);
            }
        }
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

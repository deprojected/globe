import { IFillSymbol, IGeoJsonLayer, IGeoJsonLayerFeature } from '../components/types/IGeoJsonLayer';
import { GeoJsonLayerUtil } from './GeoJsonLayerUtil';
import { GroundFillUtil, TGroundFillContext } from './GroundFillUtil';

const W = 360;
const H = 180;

/**
 * a context that records the calls, paths as lists of points per subpath
 */
const recordingContext = () => {
    const calls: string[] = [];
    const fills: { style: string, alpha: number, operation: string, subpaths: [number, number][][] }[] = [];
    const puts: number[] = [];
    let subpaths: [number, number][][] = [];
    // rounded, the pixel positions carry float noise (369.99999999999994)
    const round = (value: number) => Math.round(value * 1e6) / 1e6;
    const context: TGroundFillContext = {
        fillStyle: '',
        globalAlpha: 1,
        globalCompositeOperation: 'source-over',
        // nothing is rasterized here, no pixel is covered
        getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
        putImageData: () => { puts.push(context.globalAlpha); },
        beginPath: () => { subpaths = []; },
        moveTo: (x: number, y: number) => { subpaths.push([[round(x), round(y)]]); },
        lineTo: (x: number, y: number) => { subpaths[subpaths.length - 1].push([round(x), round(y)]); },
        closePath: () => { },
        fill: ((rule?: CanvasFillRule) => { calls.push(`fill ${rule}`); fills.push({ style: context.fillStyle as string, alpha: context.globalAlpha, operation: context.globalCompositeOperation, subpaths }); }) as TGroundFillContext['fill'],
        clearRect: () => { calls.push('clear'); },
    };
    return { context, calls, fills, puts };
};

const polygon = (rings: number[][][], properties = {}): IGeoJsonLayerFeature => ({ geometry: { type: 'Polygon', coordinates: rings }, properties });

const layerOf = (features: IGeoJsonLayerFeature[], symbol: Partial<IFillSymbol> = {}, style: Partial<IGeoJsonLayer> = {}): IGeoJsonLayer => {
    const layer = GeoJsonLayerUtil.createBuiltIn('countries', true);
    return {
        ...layer,
        builtIn: undefined,
        id: 'test',
        fileName: 'test.geojson',
        features,
        ...style,
        symbol: { ...layer.symbol as IFillSymbol, opacity: 0.5, ...symbol },
    };
};

describe('GroundFillUtil', () => {

    it('maps lon/lat to the equirectangular texture, west to east and north to south', () => {
        expect(GroundFillUtil.toX(-180, W)).toBe(0);
        expect(GroundFillUtil.toX(0, W)).toBe(180);
        expect(GroundFillUtil.toX(180, W)).toBe(360);
        expect(GroundFillUtil.toY(90, H)).toBe(0);
        expect(GroundFillUtil.toY(-90, H)).toBe(180);
    });

    it('uses the larger texture only where the GPU supports it', () => {
        expect(GroundFillUtil.toWidths(16384)).toEqual([4096, 2048]);
        expect(GroundFillUtil.toWidths(4096)).toEqual([4096, 2048]);
        expect(GroundFillUtil.toWidths(2048)).toEqual([2048]);
    });

    it('fills only visible layers with a fill opacity and polygons', () => {
        const square = polygon([[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]]);
        const line: IGeoJsonLayerFeature = { geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] }, properties: {} };
        expect(GroundFillUtil.isFilled(layerOf([square]))).toBe(true);
        expect(GroundFillUtil.isFilled(layerOf([square], {}, { visible: false }))).toBe(false);
        expect(GroundFillUtil.isFilled(layerOf([square], { opacity: 0 }))).toBe(false);
        expect(GroundFillUtil.isFilled(layerOf([line]))).toBe(false);
    });

    it('draws a polygon with its hole in one even-odd path, in the feature color', () => {
        const { context, fills } = recordingContext();
        const feature = polygon([
            [[0, 0], [20, 0], [20, 20], [0, 20], [0, 0]],
            [[5, 5], [10, 5], [10, 10], [5, 5]],
        ]);
        GroundFillUtil.drawLayer(context, layerOf([feature], { color: 0x00ff80 }), W, H);
        // three copies, shifted by a full width
        expect(fills).toHaveLength(3);
        const middle = fills[1];
        expect(middle.style).toBe('#00ff80');
        expect(middle.subpaths).toHaveLength(2);
        expect(middle.subpaths[0]).toEqual([[180, 90], [200, 90], [200, 70], [180, 70]]);
        expect(middle.subpaths[1]).toEqual([[185, 85], [190, 85], [190, 80]]);
        expect(fills[0].subpaths[0][0]).toEqual([180 - W, 90]);
        expect(fills[2].subpaths[0][0]).toEqual([180 + W, 90]);
    });

    it('keeps a polygon crossing the antimeridian in one piece, reaching past the edge', () => {
        const { context, fills } = recordingContext();
        GroundFillUtil.drawLayer(context, layerOf([polygon([[[170, 0], [-170, 0], [-170, 10], [170, 10], [170, 0]]])]), W, H);
        // unwrapped to 170..190, the copy a width to the left covers -190..-170 on the other side
        expect(fills[1].subpaths[0].map(([x]) => x)).toEqual([350, 370, 370, 350]);
        expect(fills[0].subpaths[0].map(([x]) => x)).toEqual([-10, 10, 10, -10]);
    });

    it('closes a ring around the pole along the pole', () => {
        const { context, fills } = recordingContext();
        // around the south pole, west to east
        GroundFillUtil.drawLayer(context, layerOf([polygon([[[-180, -80], [-90, -80], [0, -80], [90, -80], [180, -80]]])]), W, H);
        const ring = fills[1].subpaths[0];
        expect(ring.slice(-2)).toEqual([[360, 180], [0, 180]]);
    });

    it('composites the layers from the bottom of the list up, skipping unfilled ones', () => {
        const main = recordingContext();
        const scratch = recordingContext();
        const square = polygon([[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]]);
        const drawn = GroundFillUtil.draw(main.context, scratch.context, [
            layerOf([square], { opacity: 0.25 }),
            layerOf([square], { opacity: 0 }),
            layerOf([square], { opacity: 1 }),
        ], W, H);
        expect(drawn).toBe(true);
        // the layers are put together in pixels, onto the canvas once
        expect(main.puts).toHaveLength(1);
        expect(main.context.globalAlpha).toBe(1);
        // the scratch canvas is drawn opaque, the opacity is applied once per layer, each layer once for its coverage (added up) and once for its colors, three copies each
        expect(scratch.fills.every(f => f.alpha === 1)).toBe(true);
        expect(scratch.fills.map(f => f.operation)).toEqual([0, 1].flatMap(() => [...Array(3).fill('lighter'), ...Array(3).fill('source-over')]));
        expect(scratch.context.globalCompositeOperation).toBe('source-over');
        expect(scratch.calls.filter(c => c.startsWith('fill')).every(c => c === 'fill evenodd')).toBe(true);
    });

    /**
     * the bands of a layer, every pixel inside a polygon fully covered
     */
    const bandsOf = (layer: IGeoJsonLayer) => {
        const ids = GroundFillUtil.rasterize(layer, W, H);
        const rgba = new Uint8ClampedArray(W * H * 4);
        GroundFillUtil.drawBands(layer, W, H, Uint8Array.from(ids, id => id > 0 ? 255 : 0), rgba);
        return { ids, alpha: (lon: number, lat: number) => rgba[(Math.floor(GroundFillUtil.toY(lat, H)) * W + Math.floor(GroundFillUtil.toX(lon, W))) * 4 + 3], rgba };
    };

    it('rasterizes polygons even-odd at the pixel centers, holes left out, wrapped across the antimeridian', () => {
        const ids = GroundFillUtil.rasterize(layerOf([
            polygon([[[0, 0], [20, 0], [20, 20], [0, 20], [0, 0]], [[5, 5], [10, 5], [10, 10], [5, 10], [5, 5]]]),
            polygon([[[175, 30], [185, 30], [185, 40], [175, 40], [175, 30]]]),
        ]), W, H);
        const at = (lon: number, lat: number) => ids[Math.floor(GroundFillUtil.toY(lat, H)) * W + Math.floor(GroundFillUtil.toX(lon, W))];
        expect([at(1, 1), at(19.5, 19.5), at(7, 7), at(21, 1)]).toEqual([1, 1, 0, 0]);
        expect(ids.filter(id => id === 1)).toHaveLength(400 - 25);
        // past the antimeridian on the other side
        expect([at(179, 35), at(-179, 35), at(-174, 35)]).toEqual([2, 2, 0]);
    });

    it('measures distances to the border in km, narrower pixels away from the equator', () => {
        const layer = layerOf([polygon([[[-50, -10], [50, -10], [50, 70], [-50, 70], [-50, -10]]])]);
        const ids = GroundFillUtil.rasterize(layer, W, H);
        const distances = GroundFillUtil.toBorderDistances(ids, W, H, 2000);
        const at = (lon: number, lat: number) => distances[Math.floor(GroundFillUtil.toY(lat, H)) * W + Math.floor(GroundFillUtil.toX(lon, W))];
        // pixel centers at 0.5°, the border pixels themselves at 0
        expect(at(-49.5, 0.5)).toBe(0);
        expect(at(-46.5, 0.5)).toBeCloseTo(3 * 111.195 * Math.cos(0.5 * Math.PI / 180), 3);
        // at 60° a degree of longitude is half as long
        expect(at(-45.5, 60.5)).toBeCloseTo(4 * 111.195 * Math.cos(60.5 * Math.PI / 180), 3);
        // the nearest border above or below
        expect(at(0.5, -7.5)).toBeCloseTo(2 * 111.195, 3);
        // near a corner, the nearer of the two sides
        expect(at(-48.5, -8.5)).toBeCloseTo(111.195 * Math.cos(8.5 * Math.PI / 180), 3);
        // outside, beyond the corner: diagonally to the nearest border pixel (the pixel diagonal to the corner is none, it touches the polygon at a point only), two columns and one row away (a column is narrower than a row here)
        expect(at(-51.5, -11.5)).toBeCloseTo(Math.hypot(2 * 111.195 * Math.cos(11.5 * Math.PI / 180), 111.195), 3);
    });

    it('fades a band smoothly from the border into the polygon, in the color and with the opacity of the symbol', () => {
        const { alpha, rgba } = bandsOf(layerOf([polygon([[[0, 0], [20, 0], [20, 20], [0, 20], [0, 0]]])], { color: 0x112233, bandOpacity: 0.8, bandWidth: 6 * 111.195 }));
        const row = [0.5, 1.5, 2.5, 3.5, 4.5, 5.5, 6.5, 10.5].map(lon => alpha(lon, 10.5));
        expect(row[0]).toBe(Math.round(0.8 * 255));
        // one value per pixel, falling without steps until the band's width
        for (let i = 1; i < 6; i++) {
            expect(row[i]).toBeLessThan(row[i - 1]);
        }
        expect(row.slice(6)).toEqual([0, 0]);
        const i = (Math.floor(GroundFillUtil.toY(10.5, H)) * W + Math.floor(GroundFillUtil.toX(0.5, W))) * 4;
        expect(Array.from(rgba.slice(i, i + 3))).toEqual([0x11, 0x22, 0x33]);
        // outside: nothing
        expect(alpha(-1, 10.5)).toBe(0);
    });

    it('gives neighbouring polygons each their band along the border they share, none along the antimeridian and the poles', () => {
        const { alpha } = bandsOf(layerOf([
            polygon([[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]]),
            polygon([[[10, 0], [20, 0], [20, 10], [10, 10], [10, 0]]]),
            // cut at the antimeridian, one feature
            { geometry: { type: 'MultiPolygon', coordinates: [[[[170, 30], [180, 30], [180, 40], [170, 40], [170, 30]]], [[[-180, 30], [-170, 30], [-170, 40], [-180, 40], [-180, 30]]]] }, properties: {} },
            // around the south pole
            polygon([[[-180, -70], [-90, -70], [0, -70], [90, -70], [180, -70]]]),
        ], { bandOpacity: 1, bandWidth: 2 * 111.195 }));
        expect(alpha(9.5, 5.5)).toBe(255);
        expect(alpha(10.5, 5.5)).toBe(255);
        expect(alpha(179.5, 35.5)).toBe(0);
        expect(alpha(-179.5, 35.5)).toBe(0);
        expect(alpha(0.5, -89.5)).toBe(0);
        expect(alpha(0.5, -70.5)).toBe(255);
    });

    it('composites the bands of a layer, also without a fill', () => {
        const main = recordingContext();
        const scratch = recordingContext();
        const square = polygon([[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]]);
        const layer = layerOf([square], { opacity: 0, bandOpacity: 0.6, bandWidth: 200 });
        expect(GroundFillUtil.isFilled(layer)).toBe(true);
        GroundFillUtil.draw(main.context, scratch.context, [layer], W, H);
        expect(main.puts).toHaveLength(1);
    });

    /**
     * a point or line layer with a band, every feature in its own color by field k
     */
    const strokeLayerOf = (kind: 'point' | 'line', features: IGeoJsonLayerFeature[], band: { bandOpacity: number, bandWidth: number }, overrides = {}): IGeoJsonLayer => {
        const layer = GeoJsonLayerUtil.create('strokes', features, 0x112233, kind);
        return { ...layer, symbol: { ...layer.symbol, ...band } as IGeoJsonLayer['symbol'], field: 'k', overrides };
    };
    const strokeBandsOf = (layer: IGeoJsonLayer) => {
        const rgba = new Uint8ClampedArray(W * H * 4);
        GroundFillUtil.drawStrokeBands(layer, W, H, rgba);
        const index = (lon: number, lat: number) => (Math.floor(GroundFillUtil.toY(lat, H)) * W + Math.floor(GroundFillUtil.toX(lon, W))) * 4;
        return { alpha: (lon: number, lat: number) => rgba[index(lon, lat) + 3], color: (lon: number, lat: number) => (rgba[index(lon, lat)] << 16) | (rgba[index(lon, lat) + 1] << 8) | rgba[index(lon, lat) + 2] };
    };
    const lineFeature = (coordinates: number[][], k: string): IGeoJsonLayerFeature => ({ geometry: { type: 'LineString', coordinates }, properties: { k } });

    it('draws a band on both sides of a line, fading outwards over its width on each side, across the antimeridian', () => {
        const layer = strokeLayerOf('line', [lineFeature([[170, 0.5], [190, 0.5]], 'a')], { bandOpacity: 0.8, bandWidth: 4 * 111.195 });
        expect(GroundFillUtil.isFilled(layer)).toBe(true);
        const { alpha } = strokeBandsOf(layer);
        expect(alpha(175.5, 0.5)).toBe(Math.round(0.8 * 255));
        // the same above and below, falling without steps
        const above = [1.5, 2.5, 3.5].map(lat => alpha(175.5, lat));
        expect(above).toEqual([-0.5, -1.5, -2.5].map(lat => alpha(175.5, lat)));
        expect(above[0]).toBeGreaterThan(above[1]);
        expect(above[1]).toBeGreaterThan(above[2]);
        expect(alpha(175.5, 4.5)).toBe(0);
        // past the antimeridian
        expect(alpha(-175.5, 0.5)).toBe(Math.round(0.8 * 255));
        // around its end too (round), not farther than the band's width
        expect(alpha(-169.5, 0.5)).toBeGreaterThan(0);
        expect(alpha(-164.5, 0.5)).toBe(0);
    });

    it('gives a pixel the band of the nearest line, and bands around points', () => {
        const scheme = GeoJsonLayerUtil.SCHEMES.bold;
        const lines = strokeLayerOf('line', [lineFeature([[0, 0.5], [20, 0.5]], 'a'), lineFeature([[0, 6.5], [20, 6.5]], 'b')], { bandOpacity: 1, bandWidth: 5 * 111.195 }, { b: { bandWidth: 2 * 111.195 } });
        const { alpha, color } = strokeBandsOf(lines);
        expect(color(10.5, 2.5)).toBe(scheme[0]);
        expect(color(10.5, 4.5)).toBe(scheme[1]);
        // nearer to b, whose band is narrower: cut off there
        expect(alpha(10.5, 4.5)).toBe(0);
        expect(alpha(10.5, 5.5)).toBeGreaterThan(0);

        const points = strokeLayerOf('point', [{ geometry: { type: 'Point', coordinates: [30.5, 30.5] }, properties: { k: 'a' } }], { bandOpacity: 1, bandWidth: 3 * 111.195 });
        const around = strokeBandsOf(points).alpha;
        expect(around(30.5, 30.5)).toBe(255);
        expect(around(30.5, 32.5)).toBeGreaterThan(0);
        expect(around(30.5, 34.5)).toBe(0);
        // without a band nothing is drawn into the texture
        expect(GroundFillUtil.isFilled({ ...points, symbol: { ...points.symbol, bandWidth: 0 } })).toBe(false);
    });

    it('composites the bands of a line layer, and draws again when they change', () => {
        const main = recordingContext();
        const scratch = recordingContext();
        const layer = strokeLayerOf('line', [lineFeature([[0, 0.5], [20, 0.5]], 'a')], { bandOpacity: 1, bandWidth: 200 });
        GroundFillUtil.draw(main.context, scratch.context, [layer], W, H);
        expect(main.puts).toHaveLength(1);
        const key = GroundFillUtil.toDrawKey([layer]);
        expect(GroundFillUtil.toDrawKey([{ ...layer, symbol: { ...layer.symbol, width: 4 } as IGeoJsonLayer['symbol'] }])).toBe(key);
        expect(GroundFillUtil.toDrawKey([{ ...layer, symbol: { ...layer.symbol, bandWidth: 300 } }])).not.toBe(key);
    });

    it('draws the features of a layer by the opacities of their symbols, and composites them as one', () => {
        const main = recordingContext();
        const scratch = recordingContext();
        const square = (x: number, k: string) => polygon([[[x, 0], [x + 10, 0], [x + 10, 10], [x, 10], [x, 0]]], { k });
        const layer = layerOf([square(0, 'a'), square(20, 'b'), square(40, 'c')], { opacity: 0.5 }, { field: 'k', overrides: { b: { opacity: 1 }, c: { opacity: 0 } }, opacity: 0.5 });
        GroundFillUtil.draw(main.context, scratch.context, [layer], W, H);
        expect(main.puts).toHaveLength(1);
        // a and b, coverage and colors, three copies, c not at all
        expect(scratch.fills).toHaveLength(12);
    });

    it('adds up the coverage of the polygons that share a pixel, full where rounding leaves a little out', () => {
        const { context } = recordingContext();
        const alphas = [0, 100, 243, 246, 255];
        context.getImageData = () => ({ data: Uint8ClampedArray.from(alphas.flatMap(alpha => [0, 0, 0, alpha])) });
        expect(Array.from(GroundFillUtil.toCoverage(context, layerOf([]), 5, 1))).toEqual([0, 100, 243, 255, 255]);
    });

    /**
     * one pixel with the given fills joined in order
     */
    const joined = (...fills: { color: number[], coverage: number, opacity: number }[]) => {
        const target = new Uint8ClampedArray(4);
        const covered = new Uint8Array(1);
        fills.forEach(({ color, coverage, opacity }) => GroundFillUtil.joinFills(target, covered, Uint8ClampedArray.from([...color, 255]), Uint8Array.from([coverage]), opacity));
        return Array.from(target);
    };

    it('joins fills along a shared border without a seam, also with different opacities', () => {
        const [red, blue] = [[200, 0, 0], [0, 0, 200]];
        expect(joined({ color: red, coverage: 255, opacity: 0.4 })).toEqual([200, 0, 0, 102]);
        // each a part of the pixel, together all of it
        expect(joined({ color: red, coverage: 153, opacity: 1 }, { color: blue, coverage: 102, opacity: 1 })).toEqual([120, 0, 80, 255]);
        expect(joined({ color: red, coverage: 153, opacity: 1 }, { color: red, coverage: 102, opacity: 0.5 })).toEqual([200, 0, 0, 204]);
        // the edge of a fill stays antialiased
        expect(joined({ color: red, coverage: 102, opacity: 0.5 })).toEqual([200, 0, 0, 51]);
    });

    it('lays overlapping fills of different opacities over each other', () => {
        const [red, blue] = [[200, 0, 0], [0, 0, 200]];
        expect(joined({ color: red, coverage: 255, opacity: 0.4 }, { color: blue, coverage: 255, opacity: 1 })).toEqual([0, 0, 200, 255]);
        // 0.4 * 0.5 + 0.5
        const [, , , alpha] = joined({ color: red, coverage: 255, opacity: 0.4 }, { color: blue, coverage: 255, opacity: 0.5 });
        expect(Math.abs(alpha - 0.7 * 255)).toBeLessThanOrEqual(1);
    });

    /**
     * one pixel with the given layers stacked from the bottom up
     */
    const stacked = (...layers: { color: number[], coverage: number, opacity: number }[]) => {
        // the pixel in the middle of three by three, nothing around it
        const target = new Uint8ClampedArray(9 * 4);
        const open = { coverage: new Uint8Array(9), closed: new Uint8Array(9), colors: new Map<number, number[]>() };
        layers.forEach(({ color, coverage, opacity }) => GroundFillUtil.stackLayer(target, open, Uint8ClampedArray.from([...Array(16).fill(0), ...color, coverage * opacity, ...Array(16).fill(0)]), Uint8Array.from([0, 0, 0, 0, coverage, 0, 0, 0, 0])));
        GroundFillUtil.closePixels(target, open, 3, 3);
        expect(open.colors.size).toBe(0);
        return Array.from(target.slice(16, 20));
    };

    it('joins the polygons of two layers along the border they share, also over and under a third layer', () => {
        const [red, green, blue] = [[200, 0, 0], [0, 200, 0], [0, 0, 200]];
        const ocean = { color: blue, coverage: 102, opacity: 1 };
        const country = { color: red, coverage: 153, opacity: 1 };
        expect(stacked(ocean, country)).toEqual([120, 0, 80, 255]);
        // nothing of the layer below shines through
        expect(stacked({ color: green, coverage: 255, opacity: 1 }, ocean, country)).toEqual([120, 0, 80, 255]);
        // joined under a layer above
        const over = stacked(ocean, country, { color: green, coverage: 255, opacity: 0.4 });
        expect(over[3]).toBe(255);
        // rounded parts fill the pixel too
        expect(stacked({ ...ocean, coverage: 100 }, { ...country, coverage: 150 })[3]).toBe(255);
        // a coast without an ocean stays antialiased
        expect(stacked(country)).toEqual([200, 0, 0, 153]);
        // overlapping layers lie over each other
        expect(stacked({ ...ocean, coverage: 255 }, { ...country, coverage: 255 })).toEqual([200, 0, 0, 255]);
    });

    it('fills a nearly covered pixel between covered ones, not along an outer border', () => {
        const middleOf = (coverage: number[]) => {
            const target = new Uint8ClampedArray(5 * 5 * 4);
            const open = { coverage: new Uint8Array(25), closed: new Uint8Array(25), colors: new Map<number, number[]>() };
            GroundFillUtil.stackLayer(target, open, Uint8ClampedArray.from(coverage.flatMap(c => [200, 0, 0, c])), Uint8Array.from(coverage));
            GroundFillUtil.closePixels(target, open, 5, 5);
            return target[12 * 4 + 3];
        };
        const rows = (...values: number[]) => values.flatMap(value => Array(5).fill(value));
        expect(middleOf(rows(255, 255, 215, 255, 255))).toBe(255);
        // a gap that is really there
        expect(middleOf(rows(255, 255, 150, 255, 255))).toBe(150);
        // the edge of the polygon
        expect(middleOf(rows(255, 255, 215, 0, 0))).toBe(215);
    });

    it('draws a band over the fill of its own polygon, not next to it, along an edge', () => {
        const layer = layerOf([polygon([[[0, 0], [20, 0], [20, 20], [0, 20], [0, 0]]])], { color: 0x112233, bandOpacity: 1, bandWidth: 1000 });
        const rgba = new Uint8ClampedArray(W * H * 4);
        const i = Math.floor(GroundFillUtil.toY(10.5, H)) * W + Math.floor(GroundFillUtil.toX(0.5, W));
        // half covered, its fill half transparent
        rgba.set([200, 0, 0, 64], i * 4);
        GroundFillUtil.drawBands(layer, W, H, new Uint8Array(W * H).fill(128), rgba);
        expect(Array.from(rgba.slice(i * 4, i * 4 + 4))).toEqual([0x11, 0x22, 0x33, 128]);
    });

    it('changes its draw key only with what the fills depend on', () => {
        const square = polygon([[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]]);
        const layer = layerOf([square]);
        const key = GroundFillUtil.toDrawKey([layer]);
        // the outline is drawn as lines, not into the texture
        expect(GroundFillUtil.toDrawKey([{ ...layer, symbol: { ...layer.symbol, outline: { ...(layer.symbol as IFillSymbol).outline, width: 5 } } as IFillSymbol }])).toBe(key);
        expect(GroundFillUtil.toDrawKey([layerOf([square], { bandWidth: 300 })])).not.toBe(key);
        expect(GroundFillUtil.toDrawKey([layer, layerOf([square], {}, { visible: false })])).toBe(key);
        // other features, even of equal content
        expect(GroundFillUtil.toDrawKey([{ ...layer, features: [...layer.features] }])).not.toBe(key);
    });

    it('clears the texture when nothing is filled', () => {
        const main = recordingContext();
        const drawn = GroundFillUtil.draw(main.context, recordingContext().context, [], W, H);
        expect(drawn).toBe(false);
        expect(main.calls).toEqual(['clear']);
    });

});

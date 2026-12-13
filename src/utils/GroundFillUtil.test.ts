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
    const fills: { style: string, alpha: number, subpaths: [number, number][][] }[] = [];
    const strokes: { style: string, alpha: number, width: number, operation: string, transform: number[], subpaths: [number, number][][] }[] = [];
    let transform = [1, 0, 0, 1, 0, 0];
    const images: number[] = [];
    let subpaths: [number, number][][] = [];
    // rounded, the pixel positions carry float noise (369.99999999999994)
    const round = (value: number) => Math.round(value * 1e6) / 1e6;
    const context: TGroundFillContext = {
        fillStyle: '',
        strokeStyle: '',
        globalAlpha: 1,
        globalCompositeOperation: 'source-over',
        lineWidth: 1,
        lineJoin: 'miter',
        lineCap: 'butt',
        save: () => { calls.push('save'); },
        restore: () => { calls.push('restore'); transform = [1, 0, 0, 1, 0, 0]; context.globalAlpha = 1; context.globalCompositeOperation = 'source-over'; },
        clip: ((rule?: CanvasFillRule) => { calls.push(`clip ${rule}`); }) as TGroundFillContext['clip'],
        setTransform: ((...args: number[]) => { transform = args; }) as TGroundFillContext['setTransform'],
        stroke: (() => { strokes.push({ style: context.strokeStyle as string, alpha: context.globalAlpha, width: context.lineWidth, operation: context.globalCompositeOperation, transform, subpaths }); }) as TGroundFillContext['stroke'],
        beginPath: () => { subpaths = []; },
        moveTo: (x: number, y: number) => { subpaths.push([[round(x), round(y)]]); },
        lineTo: (x: number, y: number) => { subpaths[subpaths.length - 1].push([round(x), round(y)]); },
        closePath: () => { },
        fill: ((rule?: CanvasFillRule) => { calls.push(`fill ${rule}`); fills.push({ style: context.fillStyle as string, alpha: context.globalAlpha, subpaths }); }) as TGroundFillContext['fill'],
        clearRect: () => { calls.push('clear'); },
        drawImage: (() => { images.push(context.globalAlpha); }) as TGroundFillContext['drawImage'],
    };
    return { context, calls, fills, strokes, images };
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

    it('composites the layers from the bottom of the list up, each with its fill opacity, skipping unfilled ones', () => {
        const main = recordingContext();
        const scratch = recordingContext();
        const square = polygon([[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]]);
        const drawn = GroundFillUtil.draw(main.context, { context: scratch.context, canvas: {} as CanvasImageSource }, [
            layerOf([square], { opacity: 0.25 }),
            layerOf([square], { opacity: 0 }),
            layerOf([square], { opacity: 1 }),
        ], W, H);
        expect(drawn).toBe(true);
        expect(main.images).toEqual([1, 0.25]);
        expect(main.context.globalAlpha).toBe(1);
        // the scratch canvas is drawn opaque, the opacity is applied once per layer
        expect(scratch.fills.every(f => f.alpha === 1)).toBe(true);
        expect(scratch.calls.filter(c => c === 'clear')).toHaveLength(2);
        expect(scratch.calls.filter(c => c.startsWith('fill')).every(c => c === 'fill evenodd')).toBe(true);
    });

    it('draws a band inside the border, clipped to the polygon, its strokes adding up to full opacity at the border', () => {
        const { context, calls, strokes } = recordingContext();
        const square = polygon([[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]], {});
        // 111.32 km is one degree, one pixel at W 360
        GroundFillUtil.drawBands(context, layerOf([square], { color: 0x112233, bandWidth: 3 * 111.32 }), W, H);
        // only the copy in the texture
        expect(calls.filter(c => c === 'clip evenodd')).toHaveLength(1);
        expect(strokes).toHaveLength(10);
        expect(strokes.every(s => s.style === '#112233' && s.operation === 'lighter')).toBe(true);
        expect(strokes.reduce((sum, s) => sum + s.alpha, 0)).toBeCloseTo(1, 6);
        // the widest stroke reaches the band's width into the polygon
        expect(Math.max(...strokes.map(s => s.width))).toBeCloseTo(6, 6);
        // near the equator the pen is hardly stretched
        expect(strokes[0].transform[0]).toBeCloseTo(1 / Math.cos(5 * Math.PI / 180), 6);
        expect(calls[calls.length - 1]).toBe('restore');
    });

    it('leaves the band out along the antimeridian and the poles', () => {
        const { context, strokes } = recordingContext();
        // a polygon cut at the antimeridian, and one closed around the south pole
        GroundFillUtil.drawBands(context, layerOf([
            polygon([[[170, 0], [180, 0], [180, 10], [170, 10], [170, 0]]]),
            polygon([[[-180, -80], [-90, -80], [0, -80], [90, -80], [180, -80]]]),
        ], { bandWidth: 100 }), W, H);
        const middle = (strokes.find(s => s.subpaths.some(p => p.some(([x]) => x === 350))))!;
        // one open path around three sides, the side along x 360 left out
        expect(middle.subpaths).toEqual([[[350, 90], [360, 90]], [[360, 80], [350, 80], [350, 90]]]);
        const polar = strokes.find(s => s.subpaths.some(p => p.some(([, y]) => y === 170)))!;
        // along latitude -80 only, not down to the pole and along it
        expect(polar.subpaths.flat().every(([, y]) => y === 170)).toBe(true);
    });

    it('composites the bands of a layer with their opacity, also without a fill', () => {
        const main = recordingContext();
        const square = polygon([[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]]);
        const layer = layerOf([square], { opacity: 0, bandOpacity: 0.6, bandWidth: 200 });
        expect(GroundFillUtil.isFilled(layer)).toBe(true);
        GroundFillUtil.draw(main.context, { context: recordingContext().context, canvas: {} as CanvasImageSource }, [layer], W, H);
        expect(main.images).toEqual([0.6]);
    });

    it('composites the features of a layer by the opacities of their symbols, faded by the layer opacity', () => {
        const main = recordingContext();
        const scratch = recordingContext();
        const square = (x: number, k: string) => polygon([[[x, 0], [x + 10, 0], [x + 10, 10], [x, 10], [x, 0]]], { k });
        const layer = layerOf([square(0, 'a'), square(20, 'b'), square(40, 'c')], { opacity: 0.5 }, { field: 'k', overrides: { b: { opacity: 1 }, c: { opacity: 0 } }, opacity: 0.5 });
        GroundFillUtil.draw(main.context, { context: scratch.context, canvas: {} as CanvasImageSource }, [layer], W, H);
        expect(main.images).toEqual([0.25, 0.5]);
        // a and b once each, three copies, c not at all
        expect(scratch.fills).toHaveLength(6);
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
        const drawn = GroundFillUtil.draw(main.context, { context: recordingContext().context, canvas: {} as CanvasImageSource }, [], W, H);
        expect(drawn).toBe(false);
        expect(main.calls).toEqual(['clear']);
    });

});

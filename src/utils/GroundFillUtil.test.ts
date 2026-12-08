import { IGeoJsonLayer, IGeoJsonLayerFeature } from '../components/types/IGeoJsonLayer';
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
    const images: number[] = [];
    let subpaths: [number, number][][] = [];
    // rounded, the pixel positions carry float noise (369.99999999999994)
    const round = (value: number) => Math.round(value * 1e6) / 1e6;
    const context: TGroundFillContext = {
        fillStyle: '',
        globalAlpha: 1,
        beginPath: () => { subpaths = []; },
        moveTo: (x: number, y: number) => { subpaths.push([[round(x), round(y)]]); },
        lineTo: (x: number, y: number) => { subpaths[subpaths.length - 1].push([round(x), round(y)]); },
        closePath: () => { },
        fill: ((rule?: CanvasFillRule) => { calls.push(`fill ${rule}`); fills.push({ style: context.fillStyle as string, alpha: context.globalAlpha, subpaths }); }) as TGroundFillContext['fill'],
        clearRect: () => { calls.push('clear'); },
        drawImage: (() => { images.push(context.globalAlpha); }) as TGroundFillContext['drawImage'],
    };
    return { context, calls, fills, images };
};

const polygon = (rings: number[][][], properties = {}): IGeoJsonLayerFeature => ({ geometry: { type: 'Polygon', coordinates: rings }, properties });

const layerOf = (features: IGeoJsonLayerFeature[], style: Partial<IGeoJsonLayer> = {}): IGeoJsonLayer => ({
    ...GeoJsonLayerUtil.createBuiltIn('countries', true),
    builtIn: undefined,
    id: 'test',
    fileName: 'test.geojson',
    features,
    fillOpacity: 0.5,
    ...style,
});

describe('GroundFillUtil', () => {

    it('maps lon/lat to the equirectangular texture, west to east and north to south', () => {
        expect(GroundFillUtil.toX(-180, W)).toBe(0);
        expect(GroundFillUtil.toX(0, W)).toBe(180);
        expect(GroundFillUtil.toX(180, W)).toBe(360);
        expect(GroundFillUtil.toY(90, H)).toBe(0);
        expect(GroundFillUtil.toY(-90, H)).toBe(180);
    });

    it('uses the larger texture only where the GPU supports it', () => {
        expect(GroundFillUtil.toWidths(16384)).toEqual([8192, 4096]);
        expect(GroundFillUtil.toWidths(8192)).toEqual([8192, 4096]);
        expect(GroundFillUtil.toWidths(4096)).toEqual([4096]);
    });

    it('fills only visible layers with a fill opacity and polygons', () => {
        const square = polygon([[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]]);
        const line: IGeoJsonLayerFeature = { geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] }, properties: {} };
        expect(GroundFillUtil.isFilled(layerOf([square]))).toBe(true);
        expect(GroundFillUtil.isFilled(layerOf([square], { visible: false }))).toBe(false);
        expect(GroundFillUtil.isFilled(layerOf([square], { fillOpacity: 0 }))).toBe(false);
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
            layerOf([square], { fillOpacity: 0.25 }),
            layerOf([square], { fillOpacity: 0 }),
            layerOf([square], { fillOpacity: 1 }),
        ], W, H);
        expect(drawn).toBe(true);
        expect(main.images).toEqual([1, 0.25]);
        expect(main.context.globalAlpha).toBe(1);
        // the scratch canvas is drawn opaque, the opacity is applied once per layer
        expect(scratch.fills.every(f => f.alpha === 1)).toBe(true);
        expect(scratch.calls.filter(c => c === 'clear')).toHaveLength(2);
        expect(scratch.calls.filter(c => c.startsWith('fill')).every(c => c === 'fill evenodd')).toBe(true);
    });

    it('clears the texture when nothing is filled', () => {
        const main = recordingContext();
        const drawn = GroundFillUtil.draw(main.context, { context: recordingContext().context, canvas: {} as CanvasImageSource }, [], W, H);
        expect(drawn).toBe(false);
        expect(main.calls).toEqual(['clear']);
    });

});

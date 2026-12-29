import { Position } from 'geojson';
import { IGeoJsonLayer, IGeoJsonLayerFeature, TBuiltInLayer } from '../components/types/IGeoJsonLayer';
import { DrawingUtil } from './DrawingUtil';
import { GeoJsonLayerUtil } from './GeoJsonLayerUtil';
import { TLabelProjector } from './LabelPickUtil';
import { ISnap, SnapUtil, TSnapKind } from './SnapUtil';

const ALL = { point: true, vertex: true, crossing: true, edge: true };
const only = (...kinds: TSnapKind[]) => ({ point: false, vertex: false, crossing: false, edge: false, ...Object.fromEntries(kinds.map(k => [k, true])) });
/**
 * a flat map around a place, 10 pixels per degree
 */
const flat = (lon0 = 0): TLabelProjector => (lon, lat) => ({ x: (((lon - lon0) % 360 + 540) % 360 - 180) * 10, y: -lat * 10 });
const layer = (features: IGeoJsonLayerFeature[], change: Partial<IGeoJsonLayer> = {}): IGeoJsonLayer => ({ ...GeoJsonLayerUtil.create('file', features, 0xffffff), ...change });
const point = (name: string, at: Position): IGeoJsonLayerFeature => ({ geometry: { type: 'Point', coordinates: at }, properties: { name } });
const line = (name: string, coordinates: Position[]): IGeoJsonLayerFeature => ({ geometry: { type: 'LineString', coordinates }, properties: { name } });
const area = (name: string, ring: Position[]): IGeoJsonLayerFeature => ({ geometry: { type: 'Polygon', coordinates: [ring] }, properties: { name } });
const builtIn = async (id: TBuiltInLayer): Promise<IGeoJsonLayer> => ({ ...GeoJsonLayerUtil.createBuiltIn(id, true), features: await GeoJsonLayerUtil.loadBuiltInFeatures(id) });
const snap = (layers: IGeoJsonLayer[], lon: number, lat: number, settings = ALL, lon0 = 0): ISnap | undefined => {
    const project = flat(lon0);
    const { x, y } = project(lon, lat)!;
    return SnapUtil.find(layers, x, y, { lon, lat }, project, settings, 8);
};

describe('SnapUtil', () => {

    const a = layer([line('a', [[-20, 0], [0, 0], [20, 0]])]);
    const b = layer([line('b', [[5, -10], [5, 10]])]);

    it('takes a vertex or a crossing before the line they are on, and the line elsewhere', () => {
        expect(snap([a, b], 0.3, 0.3)).toMatchObject({ kind: 'vertex', lon: 0, lat: 0, text: 'vertex · a' });
        expect(snap([a, b], 5.4, 0.4)).toMatchObject({ kind: 'crossing', lon: 5, lat: 0, text: 'a × b' });
        const edge = snap([a, b], 10, 0.5)!;
        expect(edge).toMatchObject({ kind: 'edge', text: 'on a' });
        expect(edge.lon).toBeCloseTo(10, 6);
        expect(edge.lat).toBeCloseTo(0, 6);
        expect(snap([a, b], 10, 2)).toBeUndefined();
    });

    it('takes the closest of points, vertices and crossings', () => {
        const points = layer([point('p', [0.5, 0]), point('q', [0, 0])]);
        expect(snap([a, points], 0.4, 0)).toMatchObject({ kind: 'point', text: 'p' });
        // at the same place the point
        expect(snap([a, points], 0.1, 0)).toMatchObject({ kind: 'point', text: 'q' });
    });

    it('takes only the kinds switched on', () => {
        expect(snap([a, b], 0.3, 0.3, only('point'))).toBeUndefined();
        expect(snap([a, b], 0.3, 0.3, only('crossing'))).toBeUndefined();
        expect(snap([a, b], 0.3, 0.3, only('edge'))).toMatchObject({ kind: 'edge' });
        expect(snap([a, b], 5.4, 0.4, only('vertex', 'edge'))).toMatchObject({ kind: 'edge' });
        expect(snap([a, b], 0, 0, only())).toBeUndefined();
    });

    it('takes only what is shown', () => {
        expect(snap([{ ...a, visible: false }], 0, 0)).toBeUndefined();
        expect(snap([{ ...a, opacity: 0 }], 0, 0)).toBeUndefined();
    });

    it('finds the crossings of the graticule, also where its lines are put together, but none of their steps', async () => {
        const graticule = await builtIn('graticule');
        for (const [lon, lat] of [[10, 45], [0, 75], [90, 30], [-180, 0], [175, -85], [-90, -75]]) {
            const found = snap([graticule], lon + 0.2, lat + 0.2, ALL, lon)!;
            expect(found.kind).toBe('crossing');
            expect(Math.abs(found.lon)).toBeCloseTo(Math.abs(lon), 9);
            expect(found.lat).toBeCloseTo(lat, 9);
        }
        expect(snap([graticule], 12.5, 45.1)).toMatchObject({ kind: 'edge' });
    });

    it('snaps across the antimeridian', () => {
        const across = layer([line('c', [[170, 10], [-170, 10]])]);
        const other = layer([line('d', [[-179, 0], [-179, 20]])]);
        expect(snap([across], 179.9, 10.3, ALL, 180)).toMatchObject({ kind: 'edge' });
        const found = snap([across, other], -179.4, 10.2, ALL, 180);
        expect(found).toMatchObject({ kind: 'crossing' });
        expect(found!.lon).toBeCloseTo(-179, 9);
    });

    it('does not take the shared vertices of neighbors for crossings, nor the edges where a dataset cut a polygon', () => {
        const neighbors = layer([area('w', [[-5, 0], [0, 0], [0, 5], [-5, 5], [-5, 0]]), area('e', [[0, 0], [5, 0], [5, 5], [0, 5], [0, 0]])]);
        expect(snap([neighbors], 0.1, 0.1, only('crossing'))).toBeUndefined();
        expect(snap([neighbors], 0.1, 0.1)).toMatchObject({ kind: 'vertex', lon: 0, lat: 0 });
        const cut = layer([area('r', [[170, 50], [180, 50], [180, 60], [170, 60], [170, 50]])]);
        expect(snap([cut], 179.9, 55, ALL, 180)).toBeUndefined();
        expect(snap([cut], 175, 50.1, ALL, 180)).toMatchObject({ kind: 'edge' });
    });

    it('takes the places clicked of a drawn line, not the steps along its great circle, and its crossings on it', () => {
        const drawing = DrawingUtil.create('line', [[-30, 40], [30, 40]], '', 'shortest', []);
        const drawn = layer([DrawingUtil.toFeature(drawing)], { drawn: true });
        expect(snap([drawn], 30.2, 40.2)).toMatchObject({ kind: 'vertex', lon: 30, lat: 40 });
        const top = DrawingUtil.toPath(drawing.positions, 'shortest').reduce((m, p) => Math.max(m, p[1]), 0);
        expect(snap([drawn], 0, top)).toMatchObject({ kind: 'edge' });
        expect(snap([drawn, layer([line('m', [[0, 0], [0, 80]])])], 0.2, top)).toMatchObject({ kind: 'crossing' });
    });

    it('is found quickly among as many vertices as the built-in layers have', () => {
        const ring = Array.from({ length: 70001 }, (_, i): Position => [170 * Math.cos(i / 70000 * 2 * Math.PI), 80 * Math.sin(i / 70000 * 2 * Math.PI)]);
        const big = layer([area('big', ring)]);
        snap([big], 0, 80);
        const start = performance.now();
        for (let i = 0; i < 20; i++) {
            snap([big], 0, 80);
        }
        expect((performance.now() - start) / 20).toBeLessThan(50);
    });

    it('remembers what is switched on', () => {
        const map = new Map<string, string>();
        (globalThis as { window?: unknown }).window = { localStorage: { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k, v); } } };
        expect(SnapUtil.load()).toEqual(ALL);
        SnapUtil.save(only('vertex'));
        expect(SnapUtil.load()).toEqual(only('vertex'));
        map.set('globe.snap.v1', '{"edge": 3, "point": false}');
        expect(SnapUtil.load()).toEqual({ ...ALL, point: false });
        map.set('globe.snap.v1', 'x');
        expect(SnapUtil.load()).toEqual(ALL);
        delete (globalThis as { window?: unknown }).window;
    });

});

describe('SnapUtil.toNamedPlace', () => {

    const ground = { lon: 1, lat: 1 };
    const toNamed = (type: string): any => ({ text: 'river', lon: 2, lat: 2, layerId: 'l', feature: { geometry: { type }, properties: {} } });
    const toFound = (kind: string, name?: string, feature = {}): any => ({ kind, lon: 3, lat: 3, x: 0, y: 0, text: '', name, feature });

    it('takes the place and name of a point, whatever else is there', () => {
        expect(SnapUtil.toNamedPlace(ground, toNamed('Polygon'), toFound('point', 'Bern'), false)).toMatchObject({ lon: 3, name: 'Bern' });
        expect(SnapUtil.toNamedPlace(ground, toNamed('Point'), toFound('crossing'), false)).toEqual({ lon: 2, lat: 2, name: 'river' });
    });

    it('takes the name of the feature under the pointer at a place without one', () => {
        expect(SnapUtil.toNamedPlace(ground, toNamed('Polygon'), toFound('edge'), false)).toMatchObject({ lon: 3, name: 'river' });
        expect(SnapUtil.toNamedPlace(ground, toNamed('LineString'), toFound('crossing'), false)).toMatchObject({ lon: 3, name: 'river' });
        expect(SnapUtil.toNamedPlace(ground, undefined, toFound('vertex'), false)).toMatchObject({ lon: 3, name: undefined });
        // a named line before another one closer by, so the name fits the place
        expect(SnapUtil.toNamedPlace(ground, toNamed('LineString'), toFound('edge'), false)).toEqual({ lon: 2, lat: 2, name: 'river' });
    });

    it('places freely, with nothing to snap to, and nowhere off the globe', () => {
        expect(SnapUtil.toNamedPlace(ground, toNamed('Point'), undefined, true)).toEqual({ lon: 1, lat: 1, name: 'river' });
        expect(SnapUtil.toNamedPlace(ground, undefined, undefined, false)).toEqual({ lon: 1, lat: 1, name: undefined });
        expect(SnapUtil.toNamedPlace(undefined, undefined, undefined, false)).toBeUndefined();
    });

});

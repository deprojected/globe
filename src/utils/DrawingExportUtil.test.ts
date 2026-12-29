import { MultiPolygon, Polygon, Position } from 'geojson';
import { IDrawing } from '../components/types/IDrawing';
import { DrawingExportUtil } from './DrawingExportUtil';
import { DrawingUtil } from './DrawingUtil';
import { GeoJsonLayerUtil } from './GeoJsonLayerUtil';

const toDrawing = (kind: IDrawing['kind'], positions: Position[], edges: IDrawing['edges'] = 'grid'): IDrawing => DrawingUtil.create(kind, positions, '', edges, []);
const toGeometry = (kind: IDrawing['kind'], positions: Position[], edges?: IDrawing['edges']) => DrawingExportUtil.toCollection('g', [toDrawing(kind, positions, edges)]).features[0].geometry as any;

const toArea = (ring: Position[]) => ring.slice(1).reduce((sum, b, i) => sum + (ring[i][0] * b[1] - b[0] * ring[i][1]) / 2, 0);
const toRings = (geometry: Polygon | MultiPolygon): Position[][] => geometry.type === 'Polygon' ? geometry.coordinates : geometry.coordinates.flat();
const expectValid = (geometry: Polygon | MultiPolygon) => toRings(geometry).forEach(ring => {
    expect(ring[0]).toEqual(ring[ring.length - 1]);
    expect(ring.every(([lon, lat]) => Math.abs(lon) <= 180 && Math.abs(lat) <= 90)).toBe(true);
    expect(toArea(ring)).toBeGreaterThan(0);
});

describe('DrawingExportUtil', () => {

    it('names the collection and its elements', () => {
        const point = { ...toDrawing('point', [[7.4474468, 46.9]]), name: 'Bern' };
        expect(DrawingExportUtil.toCollection('places', [point])).toEqual({
            type: 'FeatureCollection', name: 'places',
            features: [{ type: 'Feature', properties: { name: 'Bern' }, geometry: { type: 'Point', coordinates: [7.447447, 46.9] } }],
        });
        expect(DrawingExportUtil.toFileName(' Flüge / Nord ')).toBe('Flüge-Nord.geojson');
        expect(DrawingExportUtil.toFileName('??')).toBe('drawings.geojson');
    });

    it('writes the steps of great circles, and splits lines at the antimeridian', () => {
        expect(toGeometry('line', [[0, 50], [60, 50]]).coordinates).toEqual([[0, 50], [60, 50]]);
        const arc = toGeometry('line', [[0, 50], [60, 50]], 'shortest');
        expect(arc.type).toBe('LineString');
        expect(Math.max(...arc.coordinates.map((p: Position) => p[1]))).toBeCloseTo(54, 0);
        expect(toGeometry('line', [[170, 0], [-170, 10]])).toEqual({ type: 'MultiLineString', coordinates: [[[170, 0], [180, 5]], [[-180, 5], [-170, 10]]] });
    });

    it('writes polygons counterclockwise', () => {
        const counterclockwise = toGeometry('polygon', [[0, 0], [10, 0], [10, 10]]);
        expect(counterclockwise).toEqual({ type: 'Polygon', coordinates: [[[0, 0], [10, 0], [10, 10], [0, 0]]] });
        expectValid(toGeometry('polygon', [[10, 10], [10, 0], [0, 0]]));
    });

    it('cuts polygons along the antimeridian, each part on its own', () => {
        const square = toGeometry('polygon', [[170, 0], [-170, 0], [-170, 10], [170, 10]]);
        expect(square.type).toBe('MultiPolygon');
        expectValid(square);
        expect(toRings(square).map(toArea)).toEqual([100, 100]);
        // a U open to the west, its two legs are parts of their own
        const legs = toGeometry('polygon', [[170, 0], [-170, 0], [-170, 30], [170, 30], [170, 20], [-175, 20], [-175, 10], [170, 10]]);
        expectValid(legs);
        expect(toRings(legs).map(toArea).sort((a, b) => a - b)).toEqual([100, 100, 250]);
    });

    it('leaves no sliver of a polygon that ends at the antimeridian', () => {
        const geometry = toGeometry('polygon', [[180, 0], [-170, 0], [-170, 10], [180, 10]]);
        expect(geometry.type).toBe('Polygon');
        expectValid(geometry);
        expect(toArea(geometry.coordinates[0])).toBeCloseTo(100, 3);
    });

    it('closes polygons around a pole along it', () => {
        const geometry = toGeometry('polygon', [[0, 60], [90, 60], [180, 60], [-90, 60]]);
        expectValid(geometry);
        expect(toRings(geometry).reduce((sum, ring) => sum + toArea(ring), 0)).toBeCloseTo(360 * 30, 2);
    });

    it('is read back as a layer of the same places', () => {
        const drawings = [toDrawing('polygon', [[170, 50], [-170, 50], [-170, 70]], 'shortest'), toDrawing('polygon', [[0, -70], [120, -70], [-120, -70]], 'shortest')];
        const { layers, skipped } = GeoJsonLayerUtil.parse(JSON.stringify(DrawingExportUtil.toCollection('areas', drawings)), 'areas');
        expect(skipped).toBe(0);
        expect(layers).toHaveLength(1);
        expect(layers[0].features).toHaveLength(2);
    });

});

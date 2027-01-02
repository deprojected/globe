import { Position } from 'geojson';
import { IDrawing } from '../components/types/IDrawing';
import { IGeoJsonLayer } from '../components/types/IGeoJsonLayer';
import { BufferUtil } from './BufferUtil';
import { DrawingUtil } from './DrawingUtil';
import { GeoJsonLayerGeometryUtil } from './GeoJsonLayerGeometryUtil';
import { GeoJsonLayerUtil, TGeoJsonLayerStyle } from './GeoJsonLayerUtil';
import { GreatCircleUtil } from './GreatCircleUtil';
import { LabelPickUtil } from './LabelPickUtil';
import { StyleUtil } from './StyleUtil';
import { SymbologyUtil } from './SymbologyUtil';
import { DEFAULT_LAYER_SETTINGS } from '../components/types/ILayerSettings';

const line = (group: string, name = 'a'): IDrawing => ({ ...DrawingUtil.create('line', [[0, 0], [10, 10]], group, 'shortest', []), name });
const polygon = (positions: Position[], edges: IDrawing['edges'] = 'shortest'): IDrawing => DrawingUtil.create('polygon', positions, '', edges, []);
const ringsOf = (drawing: IDrawing): Position[][] => {
    const { geometry } = DrawingUtil.toFeature(drawing);
    return geometry.type === 'Polygon' ? geometry.coordinates : [];
};
const contains = (drawing: IDrawing, lon: number, lat: number): boolean => LabelPickUtil.isInside(ringsOf(drawing), lon, lat);

const useMemoryStorage = () => {
    const map = new Map<string, string>();
    (globalThis as { window?: unknown }).window = {
        localStorage: {
            get length() { return map.size; },
            key: (i: number) => Array.from(map.keys())[i] ?? null,
            getItem: (key: string) => map.get(key) ?? null,
            setItem: (key: string, value: string) => { map.set(key, value); },
            removeItem: (key: string) => { map.delete(key); },
        },
    };
    return map;
};

describe('DrawingUtil edges', () => {

    it('follows the great circle, or stays straight in lon/lat', () => {
        const path = DrawingUtil.toPath([[0, 50], [90, 50]], 'shortest');
        expect(path[0]).toEqual([0, 50]);
        expect(path[path.length - 1]).toEqual([90, 50]);
        // the highest latitude of the circle, halfway
        expect(Math.max(...path.map(p => p[1]))).toBeCloseTo(59.32, 1);
        const at = (p: Position) => ({ lon: p[0], lat: p[1] });
        const length = path.slice(1).reduce((sum, p, i) => sum + GreatCircleUtil.toDistanceKm(at(path[i]), at(p)), 0);
        expect(length).toBeCloseTo(GreatCircleUtil.toDistanceKm({ lon: 0, lat: 50 }, { lon: 90, lat: 50 }), 3);
        expect(DrawingUtil.toPath([[0, 50], [90, 50]], 'grid')).toEqual([[0, 50], [90, 50]]);
    });

    it('takes the short way over the antimeridian and over a pole', () => {
        const across = DrawingUtil.toPath([[170, 10], [-170, 10]], 'shortest');
        expect(across.every(([lon]) => Math.abs(lon) >= 170 - 1e-9)).toBe(true);
        const over = DrawingUtil.toPath([[0, 80], [180, 80]], 'shortest');
        expect(Math.max(...over.map(p => p[1]))).toBeCloseTo(90, 3);
        expect(over.every(p => p.every(Number.isFinite))).toBe(true);
    });

    it('has no edge between the same places, nor the short way between opposite ones, which is drawn straight if it comes to it', () => {
        expect(DrawingUtil.isEdge([5, 5], [5, 5], 'grid')).toBe(false);
        expect(DrawingUtil.isEdge([0, 0], [180, 0], 'shortest')).toBe(false);
        expect(DrawingUtil.isEdge([0, 0], [180, 0], 'grid')).toBe(true);
        expect(DrawingUtil.toPath([[0, 0], [180, 0]], 'shortest')).toEqual([[0, 0], [180, 0]]);
    });

});

describe('DrawingUtil polygons', () => {

    it('contains what is inside across the antimeridian and around a pole', () => {
        for (const edges of ['shortest', 'grid'] as const) {
            const across = polygon([[170, -10], [-170, -10], [-170, 10], [170, 10]], edges);
            expect(contains(across, 179, 0)).toBe(true);
            expect(contains(across, -179, 0)).toBe(true);
            expect(contains(across, 0, 0)).toBe(false);
            const polar = polygon([[0, 60], [120, 60], [-120, 60]], edges);
            expect(contains(polar, 45, 89)).toBe(true);
            expect(contains(polar, -170, 85)).toBe(true);
            expect(contains(polar, 45, 20)).toBe(false);
            const south = polygon([[0, -60], [120, -60], [-120, -60]], edges);
            expect(contains(south, 45, -89)).toBe(true);
            expect(contains(south, 45, 89)).toBe(false);
        }
    });

    it('keeps an edge along the antimeridian as a real one', () => {
        for (const edges of ['shortest', 'grid'] as const) {
            for (const box of [polygon([[180, 0], [180, 10], [-170, 10], [-170, 0]], edges), polygon([[-180, 0], [-180, 10], [-170, 10], [-170, 0]], edges), polygon([[-170, 0], [180, 0], [-180, 10], [-170, 10]], edges)]) {
                expect(contains(box, -175, 5)).toBe(true);
                expect(contains(box, 175, 5)).toBe(false);
                expect(contains(box, 0, 5)).toBe(false);
                const { ring } = GeoJsonLayerGeometryUtil.toRing(ringsOf(box)[0]);
                expect(ring.some((p, i) => GeoJsonLayerGeometryUtil.isCutEdge(p, ring[(i + 1) % ring.length]))).toBe(false);
            }
        }
    });

    it('can get a buffer', () => {
        const { geometry } = DrawingUtil.toFeature(polygon([[170, -10], [-170, -10], [-170, 10], [170, 10]]));
        expect(BufferUtil.toDistanceKm(geometry, 160, 0)).toBeCloseTo(1112, -1);
        expect(BufferUtil.toRing(geometry, 500, true).length).toBe(1);
    });

});

describe('DrawingUtil groups', () => {

    const sync = (layers: IGeoJsonLayer[], previous: IDrawing[], next: IDrawing[], looks = new Map<string, TGeoJsonLayerStyle>()) => DrawingUtil.toLayers(layers, previous, next, looks);
    const recolor = (layers: IGeoJsonLayer[], fileName: string, color: number) => layers.map(l => l.fileName === fileName ? { ...l, symbol: { ...l.symbol, color } } : l);
    const colorOf = (layers: IGeoJsonLayer[], fileName: string) => layers.find(l => l.fileName === fileName)?.symbol.color;

    it('names elements and their default groups', () => {
        const first = DrawingUtil.create('line', [[0, 0], [1, 1]], ' ', 'shortest', []);
        expect(first).toMatchObject({ name: 'line 1', group: 'lines' });
        expect(DrawingUtil.create('line', [[0, 0], [1, 1]], ' roads ', 'grid', [first])).toMatchObject({ name: 'line 2', group: 'roads', edges: 'grid' });
    });

    it('makes one layer per name and kind, on top of its kind, with the names of the elements', () => {
        const countries = GeoJsonLayerUtil.createBuiltIn('countries', true);
        const area = { ...polygon([[0, 0], [10, 0], [0, 10]]), group: 'trip' };
        const layers = sync([countries], [], [area, line('trip')]);
        expect(layers.map(l => [l.fileName, GeoJsonLayerUtil.kindOf(l), !!l.drawn])).toEqual([['trip', 'line', true], ['trip', 'polygon', true], ['countries', 'polygon', false]]);
        expect(layers[0].labelField).toBe('name');
        expect(layers[2]).toBe(countries);
    });

    it('changes only the layers of groups that changed', () => {
        const a = line('a');
        const b = line('b');
        const layers = sync([], [], [a, b]);
        expect(sync(layers, [a, b], [a, b])).toBe(layers);
        const next = sync(layers, [a, b], [a, { ...b, name: 'new' }]);
        expect(next[0]).toBe(layers[0]);
        expect(next[1].features[0].properties.name).toBe('new');
    });

    it('keeps the layer of a renamed group', () => {
        const drawings = [line('a'), line('a')];
        const layers = recolor(sync([], [], drawings), 'a', 0x112233);
        const renamed = DrawingUtil.renameGroup(drawings, 'line', 'a', 'b ');
        const next = sync(layers, drawings, renamed);
        expect(next).toHaveLength(1);
        expect(next[0]).toMatchObject({ id: layers[0].id, fileName: 'b' });
        expect(colorOf(next, 'b')).toBe(0x112233);
    });

    it('joins a group of the same name, which keeps its look', () => {
        const drawings = [line('a'), line('b')];
        const layers = recolor(recolor(sync([], [], drawings), 'a', 1), 'b', 2);
        const next = sync(layers, drawings, DrawingUtil.renameGroup(drawings, 'line', 'a', 'b'));
        expect(next).toHaveLength(1);
        expect(next[0].features).toHaveLength(2);
        expect(colorOf(next, 'b')).toBe(2);
    });

    it('gives a new group the look of the one its element comes from, and a group that was gone its own again', () => {
        const looks = new Map<string, TGeoJsonLayerStyle>();
        const [x, y] = [line('a'), line('a')];
        const layers = recolor(sync([], [], [x, y], looks), 'a', 1);
        const moved = { ...y, group: 'b' };
        const split = recolor(sync(layers, [x, y], [x, moved], looks), 'b', 2);
        expect(colorOf(sync(layers, [x, y], [x, moved], looks), 'b')).toBe(1);
        const without = sync(split, [x, moved], [x], looks);
        expect(without.map(l => l.fileName)).toEqual(['a']);
        expect(colorOf(sync(without, [x], [x, line('b')], looks), 'b')).toBe(2);
    });

});

describe('DrawingUtil storage', () => {

    afterEach(() => {
        delete (globalThis as { window?: unknown }).window;
    });

    it('drops damaged elements and fills in what is missing', () => {
        const map = useMemoryStorage();
        map.set('globe.drawings.v1', JSON.stringify([
            line('a'), null, { id: 'x', kind: 'circle', positions: [[0, 0]] }, { id: 'y', kind: 'line', positions: [[0, 0]] }, { id: 'z', kind: 'point', positions: [[0, 'a']] },
            { id: 'q', kind: 'toString', positions: [[0, 0]] }, { id: 'w', kind: 'point', positions: [[200, 0]] }, { id: 'p', kind: 'point', positions: [[1, 2]] },
        ]));
        const loaded = DrawingUtil.load();
        expect(loaded.map(d => d.kind)).toEqual(['line', 'point']);
        expect(loaded[1]).toEqual({ id: 'p', kind: 'point', name: '', group: 'points', edges: 'shortest', positions: [[1, 2]] });
        map.set('globe.drawings.v1', '{');
        expect(DrawingUtil.load()).toEqual([]);
    });

    it('stores the look of the groups without their features, which come back with the elements', () => {
        const map = useMemoryStorage();
        const drawings = [line('a')];
        const [layer] = DrawingUtil.toLayers([], [], drawings, new Map());
        expect(GeoJsonLayerUtil.save([{ ...layer, visible: false }])).toBe(true);
        expect(DrawingUtil.save(drawings)).toBe(true);
        expect(Array.from(map.keys()).sort()).toEqual(['globe.drawings.v1', 'globe.geojsonLayers.v1']);
        const loaded = GeoJsonLayerUtil.load();
        expect(loaded.find(l => l.drawn)).toMatchObject({ id: layer.id, drawn: true, visible: false, features: [], labelField: 'name' });
        const restored = DrawingUtil.toLayers(loaded, [], DrawingUtil.load(), new Map());
        expect(restored.find(l => l.drawn)?.features).toHaveLength(1);
        expect(restored.find(l => l.drawn)?.id).toBe(layer.id);
    });

    it('is told apart from a file of the same name in a style', () => {
        const [drawn] = DrawingUtil.toLayers([], [], [line('a')], new Map());
        const file = GeoJsonLayerUtil.create('a', [DrawingUtil.toFeature(line('a'))], 0x222222);
        const state = { layers: DEFAULT_LAYER_SETTINGS, geoJsonLayers: [{ ...drawn, visible: false }, file], symbology: SymbologyUtil.defaults(), flights: [], labels: [], circles: [], triangles: [], buffers: [], sunPaths: [], eclipses: [] };
        const style = StyleUtil.fromFileText(StyleUtil.toFileText(StyleUtil.capture('mine', state)));
        expect(StyleUtil.applyGeoJsonLayers(style, [file, drawn]).map(l => [!!l.drawn, l.visible, l.symbol.color])).toEqual([[false, true, 0x222222], [true, false, drawn.symbol.color]]);
        expect(StyleUtil.isApplied(style, state)).toBe(true);
    });

});

describe('DrawingUtil moving', () => {

    const move = (kind: IDrawing['kind'], positions: Position[], index: number, place: Position) => DrawingUtil.moveVertex(DrawingUtil.create(kind, positions, '', 'shortest', []), index, place)?.positions;

    it('moves a vertex, and those at the same place with it', () => {
        expect(move('point', [[0, 0]], 0, [5, 5])).toEqual([[5, 5]]);
        expect(move('line', [[0, 0], [10, 0], [10, 10]], 1, [20, 0])).toEqual([[0, 0], [20, 0], [10, 10]]);
        expect(move('line', [[0, 0], [10, 0], [10, 10], [0, 0]], 3, [1, 1])).toEqual([[1, 1], [10, 0], [10, 10], [1, 1]]);
    });

    it('refuses a place where an edge can not be drawn', () => {
        expect(move('line', [[0, 0], [10, 0], [10, 10]], 0, [10, 0])).toBeUndefined();
        expect(move('line', [[0, 0], [10, 0]], 0, [-170, 0])).toBeUndefined();
        // the closing edge, which a line has not
        expect(move('polygon', [[0, 0], [10, 0], [10, 10]], 2, [0, 0])).toBeUndefined();
        expect(move('line', [[0, 0], [10, 0], [10, 10]], 2, [0, 0])).toEqual([[0, 0], [10, 0], [0, 0]]);
    });

});

describe('DrawingUtil clicks', () => {

    const A = [0, 0], B = [10, 0], C = [10, 10];
    const click = (kind: 'point' | 'line' | 'polygon', positions: Position[], place: Position, near?: 'first' | 'last') => DrawingUtil.toClicked(kind, positions, place, near, 'shortest');

    it('adds vertices, a point is done at once', () => {
        expect(click('point', [], A)).toEqual({ positions: [A], done: true });
        expect(click('line', [], A)).toEqual({ positions: [A] });
        expect(click('line', [A], B)).toEqual({ positions: [A, B] });
    });

    it('is done at the last vertex, a polygon at its first too, once there are enough', () => {
        expect(click('line', [A, B], B, 'last')).toEqual({ positions: [A, B], done: true });
        expect(click('polygon', [A, B, C], A, 'first')).toEqual({ positions: [A, B, C], done: true });
        expect(click('line', [A], A, 'last').refusal).toContain('2 places');
        expect(click('polygon', [A, B], A, 'first').refusal).toContain('3 places');
        expect(click('line', [A, B, C], A, 'first')).toEqual({ positions: [A, B, C, A] });
    });

    it('refuses a place opposite to the last one, unless the edges follow the grid', () => {
        expect(click('line', [A], [180, 0]).refusal).toContain('opposite');
        expect(DrawingUtil.toClicked('line', [A], [180, 0], undefined, 'grid').positions).toHaveLength(2);
    });

});

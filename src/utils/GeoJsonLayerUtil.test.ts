import { IFillSymbol, IGeoJsonLayer, IGeoJsonLayerFeature, TBuiltInLayer } from '../components/types/IGeoJsonLayer';
import { GeoJsonLayerUtil } from './GeoJsonLayerUtil';
import { LandUtil } from './LandUtil';
import { StyleUtil } from './StyleUtil';
import { HypsometricUtil } from './HypsometricUtil';

const collection = (features: unknown[]) => JSON.stringify({ type: 'FeatureCollection', features });
/**
 * the first layer parsed from a file, in the given color
 */
const parseOne = (text: string, fileName: string, color: number): { layer: IGeoJsonLayer, skipped: number } => {
    const { layers, skipped } = GeoJsonLayerUtil.parse(text, fileName);
    return { layer: { ...layers[0], symbol: { ...layers[0].symbol, color } }, skipped };
};
const pointFeature = (lon: number, lat: number, properties: Record<string, unknown>) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties });

/**
 * a local storage in memory, the tests run without a browser
 */
const useMemoryStorage = (entries: Record<string, string> = {}) => {
    const map = new Map(Object.entries(entries));
    const storage = {
        get length() { return map.size; },
        key: (i: number) => Array.from(map.keys())[i] ?? null,
        getItem: (key: string) => map.get(key) ?? null,
        setItem: (key: string, value: string) => { map.set(key, value); },
        removeItem: (key: string) => { map.delete(key); },
    };
    (globalThis as { window?: unknown }).window = { localStorage: storage };
    return map;
};

describe('GeoJsonLayerUtil', () => {

    afterEach(() => {
        delete (globalThis as { window?: unknown }).window;
    });

    it('lists the built-in layers by kind (points, lines, polygons), hidden if their earlier view panel toggle was off', () => {
        useMemoryStorage({ 'globe.layers.v1': JSON.stringify({ borders: false, graticule: true }) });
        const layers = GeoJsonLayerUtil.load();
        expect(layers.map(l => l.id)).toEqual(['cities', 'dateline', 'circles', 'graticule', 'rivers', 'contours', 'depths', 'mgrs', 'oceans', 'countries']);
        // there was no toggle for the cities
        expect(layers[0]).toMatchObject({ builtIn: 'cities', visible: true, symbol: { type: 'point', color: 0xffff00, size: 4 }, features: [] });
        expect(layers[2]).toMatchObject({ builtIn: 'circles', visible: true, field: 'type', labelField: 'name', symbol: { type: 'line', dashed: true } });
        expect(layers[3]).toMatchObject({ builtIn: 'graticule', visible: true, field: 'type', symbol: { type: 'line', opacity: 0.15 } });
        expect(layers[4]).toMatchObject({ builtIn: 'rivers', visible: true, labelField: 'name', symbol: { type: 'line', color: 0x204865 }, features: [] });
        // the mgrs grid starts hidden, its cells are made for the view
        expect(layers[7]).toMatchObject({ builtIn: 'mgrs', visible: false, labelField: 'id', symbol: { type: 'fill', opacity: 0 }, features: [] });
        expect(layers[9]).toMatchObject({ builtIn: 'countries', visible: false, symbol: { type: 'fill', opacity: 0, color: 0xaaaaaa }, opacity: 1, features: [] });
        // there was no toggle for the oceans, coarse, so without fill and outline, named
        expect(layers[8]).toMatchObject({ builtIn: 'oceans', visible: true, labelField: 'name', symbol: { type: 'fill', opacity: 0, outline: { opacity: 0 } }, features: [] });
    });

    it('names features by a field called name by default, keeps none when chosen, also for built-in layers (the countries by their short names)', () => {
        const storage = useMemoryStorage();
        const { layer: upload } = parseOne(collection([pointFeature(1, 2, { id: 1, Name: 'x' })]), 'a.geojson', 0x123456);
        expect(upload.labelField).toBe('Name');
        expect(parseOne(collection([pointFeature(1, 2, { id: 1 })]), 'b.geojson', 0x123456).layer.labelField).toBeUndefined();

        const layers = GeoJsonLayerUtil.load();
        expect(layers.find(l => l.id === 'countries')?.labelField).toBe('short');
        expect(layers.find(l => l.id === 'graticule')).toMatchObject({ labelField: 'name', labelRank: { field: 'step', descending: true }, areaLabels: { offset: 0 } });
        expect(layers.find(l => l.id === 'rivers')?.areaLabels.offset).toBe(0.75);
        // none chosen for the countries is kept, not replaced by their default
        GeoJsonLayerUtil.save(layers.map(l => l.id === 'countries' ? { ...l, labelField: undefined } : l).concat(upload));
        expect(JSON.parse(storage.get('globe.geojsonLayers.v1')!).find((l: { id: string }) => l.id === 'countries').labelField).toBeNull();
        const restored = GeoJsonLayerUtil.load();
        expect(restored.find(l => l.id === 'countries')?.labelField).toBeUndefined();
        expect(restored.find(l => l.id === 'cities')?.labelField).toBe('name');
        expect(restored.find(l => l.id === upload.id)?.labelField).toBe('Name');
    });

    it('ranks the names of cities by population and of rivers by scale rank, keeps none when chosen, none for uploads', () => {
        const storage = useMemoryStorage();
        const { layer: upload } = parseOne(collection([pointFeature(1, 2, { Name: 'x', pop: 3 })]), 'a.geojson', 0x123456);
        expect(upload.labelRank).toBeUndefined();
        const layers = GeoJsonLayerUtil.load();
        expect(layers.find(l => l.id === 'cities')?.labelRank).toEqual({ field: 'pop', descending: true });
        expect(layers.find(l => l.id === 'rivers')?.labelRank).toEqual({ field: 'scalerank', descending: false });
        GeoJsonLayerUtil.save(layers.map(l => l.id === 'cities' ? { ...l, labelRank: undefined } : l.id === 'rivers' ? { ...l, labelRank: { field: 'scalerank', descending: true } } : l).concat(upload));
        expect(JSON.parse(storage.get('globe.geojsonLayers.v1')!).find((l: { id: string }) => l.id === 'cities').labelRank).toBeNull();
        const restored = GeoJsonLayerUtil.load();
        expect(restored.find(l => l.id === 'cities')?.labelRank).toBeUndefined();
        expect(restored.find(l => l.id === 'rivers')?.labelRank).toEqual({ field: 'scalerank', descending: true });
        expect(restored.find(l => l.id === upload.id)?.labelRank).toBeUndefined();
    });

    it('sorts layers points first, then lines, then polygons, keeping their order within a kind', () => {
        const feature = (type: string) => ({
            type: 'Feature',
            geometry: type === 'Point' ? { type, coordinates: [1, 2] } : type === 'LineString' ? { type, coordinates: [[1, 2], [3, 4]] } : { type, coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] },
            properties: {},
        });
        const layer = (name: string, type: string) => parseOne(collection([feature(type)]), name, 0x123456).layer;
        const polygonsA = layer('a', 'Polygon');
        const lines = layer('b', 'LineString');
        const linesB = layer('c', 'LineString');
        const points = layer('d', 'Point');
        const polygonsB = layer('e', 'Polygon');
        // a layer's kind is its symbol's
        expect([points, lines, polygonsA].map(GeoJsonLayerUtil.kindOf)).toEqual(['point', 'line', 'polygon']);
        expect(GeoJsonLayerUtil.sortByKind([polygonsA, lines, linesB, points, polygonsB]).map(l => l.fileName)).toEqual(['d', 'b', 'c', 'a', 'e']);
        // built-in layers know their kind before their features are loaded
        expect(GeoJsonLayerUtil.kindOf(GeoJsonLayerUtil.createBuiltIn('countries', true))).toBe('polygon');
    });

    it('names the graticule stored before its lines had names, unless its names are shown', () => {
        const stored = (shown: boolean) => ({ id: 'graticule', builtIn: 'graticule', visible: true, labelField: null, labelRank: null, areaLabels: { shown, size: 60 } });
        useMemoryStorage({ 'globe.geojsonLayers.v1': JSON.stringify([stored(false)]) });
        expect(GeoJsonLayerUtil.load().find(l => l.id === 'graticule')).toMatchObject({ labelField: 'name', labelRank: { field: 'step' } });
        useMemoryStorage({ 'globe.geojsonLayers.v1': JSON.stringify([stored(true)]) });
        expect(GeoJsonLayerUtil.load().find(l => l.id === 'graticule')).toMatchObject({ labelField: undefined, labelRank: undefined });
        // names stored before they had an offset take the layer's default, a stored one is kept within its limits
        expect(GeoJsonLayerUtil.load().find(l => l.id === 'graticule')?.areaLabels.offset).toBe(0);
        useMemoryStorage({ 'globe.geojsonLayers.v1': JSON.stringify([{ ...stored(true), areaLabels: { shown: true, size: 60, offset: -9 } }]) });
        expect(GeoJsonLayerUtil.load().find(l => l.id === 'graticule')?.areaLabels.offset).toBe(-3);
        // names stored before the font could be chosen take the serif, a stored font is kept, an unknown one dropped
        expect(GeoJsonLayerUtil.load().find(l => l.id === 'graticule')?.areaLabels.font).toBe('serif');
        useMemoryStorage({ 'globe.geojsonLayers.v1': JSON.stringify([{ ...stored(true), areaLabels: { shown: true, size: 60, font: 'hud' } }]) });
        expect(GeoJsonLayerUtil.load().find(l => l.id === 'graticule')?.areaLabels.font).toBe('hud');
        useMemoryStorage({ 'globe.geojsonLayers.v1': JSON.stringify([{ ...stored(true), areaLabels: { shown: true, size: 60, font: 'comic' } }]) });
        expect(GeoJsonLayerUtil.load().find(l => l.id === 'graticule')?.areaLabels.font).toBe('serif');
        // names stored before the style could be chosen keep the style of their kind (italic for lines, plain else), a stored style is kept, an unknown one dropped
        expect(GeoJsonLayerUtil.load().find(l => l.id === 'graticule')?.areaLabels.fontStyle).toBe('italic');
        useMemoryStorage({ 'globe.geojsonLayers.v1': JSON.stringify([{ ...stored(true), areaLabels: { shown: true, size: 60, fontStyle: 'bold' } }]) });
        expect(GeoJsonLayerUtil.load().find(l => l.id === 'graticule')?.areaLabels.fontStyle).toBe('bold');
        useMemoryStorage({ 'globe.geojsonLayers.v1': JSON.stringify([{ ...stored(true), areaLabels: { shown: true, size: 60, fontStyle: 'oblique' } }]) });
        expect(GeoJsonLayerUtil.load().find(l => l.id === 'graticule')?.areaLabels.fontStyle).toBe('italic');
        expect(GeoJsonLayerUtil.create('cities.geojson', [], 0xffffff, 'point').areaLabels.fontStyle).toBe('plain');
        expect(GeoJsonLayerUtil.create('rivers.geojson', [], 0xffffff, 'line').areaLabels.fontStyle).toBe('italic');
    });

    it('has no country in the caspian sea and the large lakes, which are among the oceans', async () => {
        const fs = 'node:fs';
        const { readFileSync } = await import(/* @vite-ignore */ fs);
        const areas = LandUtil.toAreas(JSON.parse(readFileSync('public/images/custom.geo6.json', 'utf8')));
        // the last one is the box LandUtil adds for the sea itself
        const isCountry = (lon: number, lat: number) => LandUtil.isLand(areas.slice(0, -1), lon, lat);
        [[51, 38], [50.5, 42], [51, 45.5], [-87, 47.7], [-87, 43.5], [33, -1], [108, 53.3]].forEach(([lon, lat]) => expect(isCountry(lon, lat)).toBe(false));
        // aktau's hinterland, baku, rasht, manitoulin island, chicago
        [[-82.2, 45.75], [-87.9, 41.8], [53, 43.7], [49.5, 40.4], [49.4, 36.9]].forEach(([lon, lat]) => expect(isCountry(lon, lat)).toBe(true));
    });

    it('names the southern land alone in latin, the other countries still by their own names when picked', async () => {
        const fs = 'node:fs';
        const { readFileSync } = await import(/* @vite-ignore */ fs);
        const { features } = JSON.parse(readFileSync('public/images/custom.geo6.json', 'utf8'));
        expect(features.flatMap(({ properties }: any) => properties.latin ? [[properties.name, properties.latin]] : [])).toEqual([['Antarctica', 'Terra Australis Incognita']]);
        const look = StyleUtil.BUILT_IN.find(({ id }) => id === 'vintage')!.layers.find(l => l.builtIn === 'countries')!.look;
        expect(look).toMatchObject({ labelField: 'latin', areaLabels: { shown: true } });
        const nameOf = (name: string, labelField: string | undefined) => GeoJsonLayerUtil.toFeatureName({ builtIn: 'countries', labelField }, features.find(({ properties }: any) => properties.name === name));
        expect(nameOf('Antarctica', 'latin')).toBe('Terra Australis Incognita');
        expect(nameOf('Germany', 'latin')).toBe('Germany');
        expect(nameOf('Germany', undefined)).toBeUndefined();
        // an uploaded layer has no other field to go by
        expect(GeoJsonLayerUtil.toFeatureName({ labelField: 'latin' }, { geometry: { type: 'Point', coordinates: [0, 0] }, properties: { name: 'x', latin: ' ' } })).toBeUndefined();
    });

    it('has latin names for all oceans, seas and lakes, those of the style vintage', async () => {
        const fs = 'node:fs';
        const { readFileSync } = await import(/* @vite-ignore */ fs);
        const all: { name: string, latin?: string }[] = JSON.parse(readFileSync('public/images/oceans.json', 'utf8')).features.map(({ properties }: any) => properties);
        expect(all.filter(({ latin }) => !latin)).toEqual([]);
        expect(all.find(({ name }) => name === 'Black Sea')!.latin).toBe('Pontus Euxinus');
        const latin = all.flatMap(({ latin }) => latin ?? []);
        expect(new Set(latin).size).toBe(latin.length);
        expect(StyleUtil.BUILT_IN.filter(({ layers }) => layers.find(l => l.builtIn === 'oceans')!.look.labelField === 'latin').map(({ id }) => id)).toEqual(['vintage']);
    });

    it('takes the lakes for land where only the sea counts', async () => {
        const fs = 'node:fs';
        const { readFileSync } = await import(/* @vite-ignore */ fs);
        const [countries, oceans] = ['custom.geo6', 'oceans'].map(file => JSON.parse(readFileSync(`public/images/${file}.json`, 'utf8')));
        const areas = LandUtil.toAreas(countries, oceans);
        [[-87, 47.7], [33, -1], [108, 53.3], [51, 42]].forEach(([lon, lat]) => expect(LandUtil.isLand(areas, lon, lat)).toBe(true));
        expect(LandUtil.isLand(areas, -30, 0)).toBe(false);
    });

    it('places the names of the countries before those of the oceans, which lie above them, the numbers of the contours last', () => {
        const layers = (['cities', 'contours', 'mgrs', 'oceans', 'countries'] as const).map(id => GeoJsonLayerUtil.createBuiltIn(id, true));
        expect(GeoJsonLayerUtil.sortByNames(layers).map(l => l.id)).toEqual(['cities', 'mgrs', 'countries', 'oceans', 'contours']);
        expect(GeoJsonLayerUtil.sortByNames(layers.slice(0, 4)).map(l => l.id)).toEqual(['cities', 'mgrs', 'oceans', 'contours']);
    });

    it('has contours and depth lines at the bounds of the tints, hidden at first, with the places of their numbers', async () => {
        const fs = 'node:fs';
        const { readFileSync } = await import(/* @vite-ignore */ fs);
        const bounds = HypsometricUtil.CLASSES.slice(1).map(c => c.from).filter(from => from !== 0);
        for (const [builtIn, levels] of [['contours', bounds.filter(b => b > 0)], ['depths', bounds.filter(b => b < 0)]] as [TBuiltInLayer, number[]][]) {
            const { features } = JSON.parse(readFileSync(`public/${GeoJsonLayerUtil.BUILT_IN[builtIn].path}`, 'utf8')) as { features: IGeoJsonLayerFeature[] };
            expect([...new Set(features.map(f => f.properties.elevation as number))].sort((a, b) => a - b)).toEqual(levels);
            expect(features.every(f => f.properties.name === `${Math.abs(f.properties.elevation as number)}`)).toBe(true);
            expect(features.filter(f => f.labelAt!.length > 0).length).toBeGreaterThan(100);
            expect(GeoJsonLayerUtil.createBuiltIn(builtIn, false)).toMatchObject({ labelField: 'name', symbol: { type: 'line' } });
        }
    });

    it('generates the graticule, colored by line type, at sea level over the clouds', async () => {
        const features = await GeoJsonLayerUtil.loadBuiltInFeatures('graticule');
        const graticule = { ...GeoJsonLayerUtil.createBuiltIn('graticule', true), features };
        expect(GeoJsonLayerUtil.distinctValues(graticule).map(v => [v.label, v.color])).toEqual([['5°', 0x6c6c6c], ['15°', 0xffffff]]);
        expect(GeoJsonLayerUtil.renderingOf({ builtIn: 'graticule' })).toEqual({ followTerrain: false, onWater: false, waterDim: false, lineRenderOrder: 5 });
        expect(GeoJsonLayerUtil.renderingOf({})).toMatchObject({ followTerrain: true, onWater: false, waterDim: true });
        // drawn elements lie where they were clicked, on the water
        expect(GeoJsonLayerUtil.renderingOf({ drawn: true })).toMatchObject({ followTerrain: true, onWater: true });
    });

    it('stores the style of built-in layers, not their features, and restores it', () => {
        const storage = useMemoryStorage();
        const countries = GeoJsonLayerUtil.load().find(l => l.id === 'countries')!;
        const { layer: upload } = parseOne(collection([pointFeature(1, 2, {})]), 'a.geojson', 0x123456);
        const styled = { ...countries, features: upload.features, symbol: { ...countries.symbol, opacity: 0.5 }, field: 'iso3cd' };
        expect(GeoJsonLayerUtil.save([styled, upload])).toBe(true);
        expect(storage.has('globe.geojsonLayers.v1.data.countries')).toBe(false);
        expect(storage.has(`globe.geojsonLayers.v1.data.${upload.id}`)).toBe(true);

        const restored = GeoJsonLayerUtil.load();
        // the upload holds a point, it is listed with the points, after the built-in cities
        expect(restored.map(l => l.id)).toEqual(['cities', upload.id, 'dateline', 'circles', 'graticule', 'rivers', 'contours', 'depths', 'mgrs', 'oceans', 'countries']);
        expect(restored.find(l => l.id === 'countries')).toMatchObject({ symbol: { type: 'fill', opacity: 0.5 }, field: 'iso3cd', features: [] });
        expect(restored.find(l => l.id === upload.id)?.symbol).toEqual({ type: 'point', color: 0x123456, opacity: 0.85, size: 8, bandOpacity: 0.5, bandWidth: 0 });
        expect(restored.find(l => l.id === upload.id)!.features).toHaveLength(1);

        // reset gives the defaults again
        expect(GeoJsonLayerUtil.builtInStyle('countries')).toMatchObject({ symbol: { opacity: 0, outline: { opacity: 0.33 } }, field: undefined });
    });

    it('parses feature collections, single features and bare geometries', () => {
        expect(parseOne(collection([pointFeature(1, 2, { a: 1 })]), 'a.geojson', 0xffffff).layer.features).toHaveLength(1);
        expect(parseOne(JSON.stringify(pointFeature(1, 2, {})), 'a.geojson', 0xffffff).layer.features).toHaveLength(1);
        expect(parseOne(JSON.stringify({ type: 'LineString', coordinates: [[0, 0], [1, 1]] }), 'a.geojson', 0xffffff).layer.features).toHaveLength(1);
    });

    it('splits geometry collections, and files into a layer per kind, drops elevation and non primitive properties', () => {
        const { layers } = GeoJsonLayerUtil.parse(collection([{
            type: 'Feature',
            properties: { name: 'x', nested: { a: 1 }, list: [1] },
            geometry: { type: 'GeometryCollection', geometries: [{ type: 'LineString', coordinates: [[0, 0], [1, 1]] }, { type: 'Point', coordinates: [1, 2, 300] }] },
        }]), 'a.geojson');
        expect(layers.map(l => [l.fileName, GeoJsonLayerUtil.kindOf(l), l.features.map(f => f.geometry.type)])).toEqual([
            ['a.geojson (points)', 'point', ['Point']],
            ['a.geojson (lines)', 'line', ['LineString']],
        ]);
        // each in a color of its own
        expect(layers[0].symbol.color).not.toBe(layers[1].symbol.color);
        expect(layers[0].features[0].geometry.coordinates).toEqual([1, 2]);
        expect(layers[0].features[0].properties).toEqual({ name: 'x' });
    });

    it('splits a stored layer holding several kinds, and converts styles stored before symbols', () => {
        const storage = useMemoryStorage();
        const features = [pointFeature(1, 2, { k: 'a' }), { type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] }, properties: { k: 'b' } }];
        storage.set('globe.geojsonLayers.v1', JSON.stringify([
            { id: 'old', fileName: 'old.geojson', visible: true, color: 0x112233, field: 'k', overrides: { b: 0xff0000 }, fillOpacity: 0.4, bandOpacity: 0.7, bandWidth: 100, lineOpacity: 0.6, pointOpacity: 0.5, lineWidth: 2, dashed: true, pointSize: 6, nightDim: false },
            { id: 'graticule', builtIn: 'graticule', visible: true, color: 0xffffff, field: 'type', overrides: { '5': 0x101010 }, lineOpacity: 0.2, lineWidth: 1.5 },
        ]));
        storage.set('globe.geojsonLayers.v1.data.old', collection(features));
        const layers = GeoJsonLayerUtil.load();
        const points = layers.find(l => l.fileName === 'old.geojson (points)')!;
        const polygons = layers.find(l => l.fileName === 'old.geojson (polygons)')!;
        expect(points).toMatchObject({ field: 'k', nightDim: false, opacity: 1, overrides: { b: { color: 0xff0000 } }, symbol: { type: 'point', color: 0x112233, opacity: 0.5, size: 6 } });
        expect(polygons.symbol).toEqual({
            type: 'fill', color: 0x112233, opacity: 0.4, bandOpacity: 0.7, bandWidth: 100,
            outline: { color: GeoJsonLayerUtil.toOutlineColor(0x112233), opacity: 0.6, width: 2, dashed: true },
            outlineFromFill: true,
        });
        expect([points.id, polygons.id]).not.toContain('old');
        expect(layers.find(l => l.id === 'graticule')).toMatchObject({ overrides: { '5': { color: 0x101010 } }, symbol: { type: 'line', opacity: 0.2, width: 1.5, dashed: false } });
        // stored apart, the mixed data removed
        GeoJsonLayerUtil.save(layers);
        expect(storage.has('globe.geojsonLayers.v1.data.old')).toBe(false);
        expect(storage.has(`globe.geojsonLayers.v1.data.${points.id}`)).toBe(true);
        expect(GeoJsonLayerUtil.load().filter(l => l.fileName.startsWith('old.geojson')).map(l => l.id).sort()).toEqual([points.id, polygons.id].sort());
    });

    it('skips invalid features, rejects files without usable geometry', () => {
        const { layer, skipped } = parseOne(collection([pointFeature(1, 2, {}), { type: 'Feature', geometry: { type: 'Point', coordinates: ['a'] }, properties: {} }]), 'a.geojson', 0xffffff);
        expect(layer.features).toHaveLength(1);
        expect(skipped).toBe(1);
        expect(() => GeoJsonLayerUtil.parse('{', 'a.geojson')).toThrow('not valid json');
        expect(() => GeoJsonLayerUtil.parse(collection([]), 'a.geojson')).toThrow('no points, lines or polygons');
    });

    it('rejects projected coordinates', () => {
        expect(() => GeoJsonLayerUtil.parse(collection([pointFeature(1822000, 6141000, {})]), 'a.geojson')).toThrow('WGS84');
    });

    it('colors distinct values from the scheme in sorted order, with overrides', () => {
        const { layer } = parseOne(collection([
            pointFeature(0, 0, { kind: 'b', n: 10 }),
            pointFeature(0, 0, { kind: 'a', n: 2 }),
            pointFeature(0, 0, { kind: 'b', n: 2 }),
            pointFeature(0, 0, { n: null }),
        ]), 'a.geojson', 0x123456);

        expect(GeoJsonLayerUtil.featureColors(layer)).toEqual([0x123456, 0x123456, 0x123456, 0x123456]);

        const byKind = { ...layer, field: 'kind' };
        const scheme = GeoJsonLayerUtil.SCHEMES[byKind.scheme];
        expect(GeoJsonLayerUtil.distinctValues(byKind).map(v => [v.label, v.count, v.color])).toEqual([
            ['a', 1, scheme[0]],
            ['b', 2, scheme[1]],
            ['(no value)', 1, scheme[2]],
        ]);
        expect(GeoJsonLayerUtil.featureColors(byKind)).toEqual([scheme[1], scheme[0], scheme[1], scheme[2]]);

        // numbers in numeric order (10 after 2)
        expect(GeoJsonLayerUtil.distinctValues({ ...layer, field: 'n' }).map(v => v.key)).toEqual(['2', '10', '']);

        const overridden = { ...byKind, overrides: { b: { color: 0xff0000 } } };
        expect(GeoJsonLayerUtil.featureColors(overridden)).toEqual([0xff0000, scheme[0], 0xff0000, scheme[2]]);
    });

    it('draws every value with the base symbol, its color from the scheme, and what it overrides, all faded by the layer opacity', () => {
        const { layer } = parseOne(collection([pointFeature(0, 0, { k: 'a' }), pointFeature(0, 0, { k: 'b' })]), 'a.geojson', 0x123456);
        const scheme = GeoJsonLayerUtil.SCHEMES.bold;
        const byK: IGeoJsonLayer = { ...layer, field: 'k', symbol: { type: 'point', color: 0x123456, opacity: 0.8, size: 5, bandOpacity: 0.6, bandWidth: 50 }, overrides: { b: { size: 9, bandWidth: 80 } }, opacity: 0.5 };
        expect(GeoJsonLayerUtil.featureSymbols(byK)).toEqual([
            { type: 'point', color: scheme[0], opacity: 0.4, size: 5, bandOpacity: 0.3, bandWidth: 50 },
            { type: 'point', color: scheme[1], opacity: 0.4, size: 9, bandOpacity: 0.3, bandWidth: 80 },
        ]);
        // without a field the overrides do not count
        expect(GeoJsonLayerUtil.featureSymbols({ ...byK, field: undefined })[1]).toEqual({ type: 'point', color: 0x123456, opacity: 0.4, size: 5, bandOpacity: 0.3, bandWidth: 50 });

        // a fill's outline follows each value's fill color, unless set for the value, or the base symbol has an outline color of its own
        const fill = GeoJsonLayerUtil.defaultSymbol('polygon', 0x123456) as IFillSymbol;
        const outlineOf = (symbol: IFillSymbol, override = {}) => (GeoJsonLayerUtil.resolveSymbol(symbol, override, 0x204060) as IFillSymbol).outline.color;
        expect(outlineOf(fill)).toBe(GeoJsonLayerUtil.toOutlineColor(0x204060));
        expect(outlineOf(fill, { color: 0x000000 })).toBe(0x404040);
        expect(outlineOf(fill, { outline: { color: 0x0000ff } })).toBe(0x0000ff);
        expect(outlineOf({ ...fill, outlineFromFill: false })).toBe(fill.outline.color);
    });

    it('interpolates continuous ramps', () => {
        const viridis = GeoJsonLayerUtil.RAMPS.viridis;
        expect(GeoJsonLayerUtil.rampColor('viridis', 0)).toBe(viridis[0]);
        expect(GeoJsonLayerUtil.rampColor('viridis', 1)).toBe(viridis[viridis.length - 1]);
        expect(GeoJsonLayerUtil.rampColor('viridis', 0.5)).toBe(viridis[5]);
        expect(GeoJsonLayerUtil.rampColor('viridis', 0, true)).toBe(viridis[viridis.length - 1]);
        // halfway between two stops
        expect(GeoJsonLayerUtil.rampColor('blues', 0.0625)).toBe(0xebf3fb);
    });

    it('wraps cyclic ramps, numeric values modulo the period', () => {
        const wheel = GeoJsonLayerUtil.RAMPS['hue-wheel'];
        expect(GeoJsonLayerUtil.rampColor('hue-wheel', 0)).toBe(wheel[0]);
        expect(GeoJsonLayerUtil.rampColor('hue-wheel', 1)).toBe(wheel[0]);
        expect(GeoJsonLayerUtil.rampColor('hue-wheel', 1.25)).toBe(GeoJsonLayerUtil.rampColor('hue-wheel', 0.25));

        // time zones: -12 and +12 are neighbours at the date line, +14 is the clock time of -10
        const zones = [-12, -10, 0, 5.5, 12, 14];
        const { layer } = parseOne(collection(zones.map(zone => pointFeature(0, 0, { zone }))), 'tz.geojson', 0);
        const byZone = { ...layer, field: 'zone', scheme: 'dusk' as const, period: 24 };
        const colors = GeoJsonLayerUtil.featureColors(byZone);
        expect(colors[4]).toBe(colors[0]);
        expect(colors[5]).toBe(colors[1]);
        expect(colors[2]).toBe(GeoJsonLayerUtil.rampColor('dusk', 0.5));

        // without a period one turn spans the range, its ends meet
        expect(GeoJsonLayerUtil.cyclePeriodOf({ ...byZone, period: undefined })).toBe(26);

        // text values spread over the full turn, the last does not get the color of the first
        const { layer: textLayer } = parseOne(collection(['a', 'b', 'c', 'd'].map(k => pointFeature(0, 0, { k }))), 'a.geojson', 0);
        expect(GeoJsonLayerUtil.featureColors({ ...textLayer, field: 'k', scheme: 'hue-wheel' })).toEqual([0, 0.25, 0.5, 0.75].map(t => GeoJsonLayerUtil.rampColor('hue-wheel', t)));
    });

    it('colors numeric fields by value and text fields by order along a continuous ramp', () => {
        const { layer } = parseOne(collection([
            pointFeature(0, 0, { n: 0, kind: 'c' }),
            pointFeature(0, 0, { n: 10, kind: 'a' }),
            pointFeature(0, 0, { n: 2.5, kind: 'b' }),
            pointFeature(0, 0, { n: null }),
        ]), 'a.geojson', 0);

        const byNumber = { ...layer, field: 'n', scheme: 'viridis' as const };
        expect(GeoJsonLayerUtil.valueRangeOf(byNumber)).toEqual({ min: 0, max: 10 });
        expect(GeoJsonLayerUtil.featureColors(byNumber)).toEqual([
            GeoJsonLayerUtil.rampColor('viridis', 0),
            GeoJsonLayerUtil.rampColor('viridis', 1),
            GeoJsonLayerUtil.rampColor('viridis', 0.25),
            GeoJsonLayerUtil.NO_VALUE_COLOR,
        ]);

        const byText = { ...layer, field: 'kind', scheme: 'magma' as const, reversed: true };
        expect(GeoJsonLayerUtil.valueRangeOf(byText)).toBeUndefined();
        // a, b, c spread evenly, reversed
        expect(GeoJsonLayerUtil.featureColors(byText)).toEqual([
            GeoJsonLayerUtil.rampColor('magma', 0),
            GeoJsonLayerUtil.rampColor('magma', 1),
            GeoJsonLayerUtil.rampColor('magma', 0.5),
            GeoJsonLayerUtil.NO_VALUE_COLOR,
        ]);
    });

});

import { GeoJsonLayerUtil } from './GeoJsonLayerUtil';

const collection = (features: unknown[]) => JSON.stringify({ type: 'FeatureCollection', features });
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
    (globalThis as any).window = { localStorage: storage };
    return map;
};

describe('GeoJsonLayerUtil', () => {

    afterEach(() => {
        delete (globalThis as any).window;
    });

    it('lists the built-in layers by kind (points, lines, polygons), hidden if their earlier view panel toggle was off', () => {
        useMemoryStorage({ 'globe.layers.v1': JSON.stringify({ borders: false, graticule: true }) });
        const layers = GeoJsonLayerUtil.load();
        expect(layers.map(l => l.id)).toEqual(['cities', 'circles', 'graticule', 'countries']);
        // there was no toggle for the cities
        expect(layers[0]).toMatchObject({ builtIn: 'cities', visible: true, color: 0xffff00, pointSize: 4, features: [] });
        expect(layers[1]).toMatchObject({ builtIn: 'circles', visible: true, field: 'type', labelField: 'name', dashed: true });
        expect(layers[2]).toMatchObject({ builtIn: 'graticule', visible: true, field: 'type', lineOpacity: 0.15 });
        expect(layers[3]).toMatchObject({ builtIn: 'countries', visible: false, fillOpacity: 0, color: 0xaaaaaa, features: [] });
    });

    it('names features by a field called name by default, keeps none when chosen, also for built-in layers', () => {
        const storage = useMemoryStorage();
        const { layer: upload } = GeoJsonLayerUtil.parse(collection([pointFeature(1, 2, { id: 1, Name: 'x' })]), 'a.geojson', 0x123456);
        expect(upload.labelField).toBe('Name');
        expect(GeoJsonLayerUtil.parse(collection([pointFeature(1, 2, { id: 1 })]), 'b.geojson', 0x123456).layer.labelField).toBeUndefined();

        const layers = GeoJsonLayerUtil.load();
        expect(layers.find(l => l.id === 'countries')?.labelField).toBe('name');
        expect(layers.find(l => l.id === 'graticule')?.labelField).toBeUndefined();
        // none chosen for the countries is kept, not replaced by their default
        GeoJsonLayerUtil.save(layers.map(l => l.id === 'countries' ? { ...l, labelField: undefined } : l).concat(upload));
        expect(JSON.parse(storage.get('globe.geojsonLayers.v1')!).find((l: any) => l.id === 'countries').labelField).toBeNull();
        const restored = GeoJsonLayerUtil.load();
        expect(restored.find(l => l.id === 'countries')?.labelField).toBeUndefined();
        expect(restored.find(l => l.id === 'cities')?.labelField).toBe('name');
        expect(restored.find(l => l.id === upload.id)?.labelField).toBe('Name');
    });

    it('sorts layers points first, then lines, then polygons, keeping their order within a kind', () => {
        const feature = (type: string) => ({
            type: 'Feature',
            geometry: type === 'Point' ? { type, coordinates: [1, 2] } : type === 'LineString' ? { type, coordinates: [[1, 2], [3, 4]] } : { type, coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] },
            properties: {},
        });
        const layer = (name: string, ...types: string[]) => GeoJsonLayerUtil.parse(collection(types.map(feature)), name, 0x123456).layer;
        const polygonsA = layer('a', 'Polygon');
        const lines = layer('b', 'LineString');
        const mixed = layer('c', 'Point', 'LineString');
        const points = layer('d', 'Point');
        const polygonsB = layer('e', 'Point', 'Polygon');
        // a layer is of the highest dimension it holds
        expect([mixed, polygonsB].map(GeoJsonLayerUtil.kindOf)).toEqual(['line', 'polygon']);
        expect(GeoJsonLayerUtil.sortByKind([polygonsA, lines, mixed, points, polygonsB]).map(l => l.fileName)).toEqual(['d', 'b', 'c', 'a', 'e']);
        // built-in layers know their kind before their features are loaded
        expect(GeoJsonLayerUtil.kindOf(GeoJsonLayerUtil.createBuiltIn('countries', true))).toBe('polygon');
    });

    it('generates the graticule, colored by line type, at sea level over the clouds', async () => {
        const features = await GeoJsonLayerUtil.loadBuiltInFeatures('graticule');
        const graticule = { ...GeoJsonLayerUtil.createBuiltIn('graticule', true), features };
        expect(GeoJsonLayerUtil.distinctValues(graticule).map(v => [v.label, v.color])).toEqual([['5°', 0x6c6c6c], ['15°', 0xffffff]]);
        expect(GeoJsonLayerUtil.renderingOf('graticule')).toEqual({ followTerrain: false, waterDim: false, lineRenderOrder: 5 });
        expect(GeoJsonLayerUtil.renderingOf(undefined)).toMatchObject({ followTerrain: true, waterDim: true });
    });

    it('stores the style of built-in layers, not their features, and restores it', () => {
        const storage = useMemoryStorage();
        const countries = GeoJsonLayerUtil.load().find(l => l.id === 'countries')!;
        const { layer: upload } = GeoJsonLayerUtil.parse(collection([pointFeature(1, 2, {})]), 'a.geojson', 0x123456);
        const styled = { ...countries, features: upload.features, fillOpacity: 0.5, field: 'iso3cd' };
        expect(GeoJsonLayerUtil.save([styled, upload])).toBe(true);
        expect(storage.has('globe.geojsonLayers.v1.data.countries')).toBe(false);
        expect(storage.has(`globe.geojsonLayers.v1.data.${upload.id}`)).toBe(true);

        const restored = GeoJsonLayerUtil.load();
        // the upload holds a point, it is listed with the points, after the built-in cities
        expect(restored.map(l => l.id)).toEqual(['cities', upload.id, 'circles', 'graticule', 'countries']);
        expect(restored.find(l => l.id === 'countries')).toMatchObject({ fillOpacity: 0.5, field: 'iso3cd', features: [] });
        // layers stored before lines could be dashed are solid, as are new uploads
        expect(restored.find(l => l.id === upload.id)?.dashed).toBe(false);
        expect(restored.find(l => l.id === upload.id)!.features).toHaveLength(1);

        // reset gives the defaults again
        expect(GeoJsonLayerUtil.builtInStyle('countries')).toMatchObject({ fillOpacity: 0, lineOpacity: 0.33, field: undefined });
    });

    it('parses feature collections, single features and bare geometries', () => {
        expect(GeoJsonLayerUtil.parse(collection([pointFeature(1, 2, { a: 1 })]), 'a.geojson', 0xffffff).layer.features).toHaveLength(1);
        expect(GeoJsonLayerUtil.parse(JSON.stringify(pointFeature(1, 2, {})), 'a.geojson', 0xffffff).layer.features).toHaveLength(1);
        expect(GeoJsonLayerUtil.parse(JSON.stringify({ type: 'LineString', coordinates: [[0, 0], [1, 1]] }), 'a.geojson', 0xffffff).layer.features).toHaveLength(1);
    });

    it('splits geometry collections, drops elevation and non primitive properties', () => {
        const { layer } = GeoJsonLayerUtil.parse(collection([{
            type: 'Feature',
            properties: { name: 'x', nested: { a: 1 }, list: [1] },
            geometry: { type: 'GeometryCollection', geometries: [{ type: 'Point', coordinates: [1, 2, 300] }, { type: 'LineString', coordinates: [[0, 0], [1, 1]] }] },
        }]), 'a.geojson', 0xffffff);
        expect(layer.features.map(f => f.geometry.type)).toEqual(['Point', 'LineString']);
        expect(layer.features[0].geometry.coordinates).toEqual([1, 2]);
        expect(layer.features[0].properties).toEqual({ name: 'x' });
    });

    it('skips invalid features, rejects files without usable geometry', () => {
        const { layer, skipped } = GeoJsonLayerUtil.parse(collection([pointFeature(1, 2, {}), { type: 'Feature', geometry: { type: 'Point', coordinates: ['a'] }, properties: {} }]), 'a.geojson', 0xffffff);
        expect(layer.features).toHaveLength(1);
        expect(skipped).toBe(1);
        expect(() => GeoJsonLayerUtil.parse('{', 'a.geojson', 0)).toThrow('not valid json');
        expect(() => GeoJsonLayerUtil.parse(collection([]), 'a.geojson', 0)).toThrow('no points, lines or polygons');
    });

    it('rejects projected coordinates', () => {
        expect(() => GeoJsonLayerUtil.parse(collection([pointFeature(1822000, 6141000, {})]), 'a.geojson', 0)).toThrow('WGS84');
    });

    it('colors distinct values from the scheme in sorted order, with overrides', () => {
        const { layer } = GeoJsonLayerUtil.parse(collection([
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

        const overridden = { ...byKind, overrides: { b: 0xff0000 } };
        expect(GeoJsonLayerUtil.featureColors(overridden)).toEqual([0xff0000, scheme[0], 0xff0000, scheme[2]]);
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
        const { layer } = GeoJsonLayerUtil.parse(collection(zones.map(zone => pointFeature(0, 0, { zone }))), 'tz.geojson', 0);
        const byZone = { ...layer, field: 'zone', scheme: 'dusk' as const, period: 24 };
        const colors = GeoJsonLayerUtil.featureColors(byZone);
        expect(colors[4]).toBe(colors[0]);
        expect(colors[5]).toBe(colors[1]);
        expect(colors[2]).toBe(GeoJsonLayerUtil.rampColor('dusk', 0.5));

        // without a period one turn spans the range, its ends meet
        expect(GeoJsonLayerUtil.cyclePeriodOf({ ...byZone, period: undefined })).toBe(26);

        // text values spread over the full turn, the last does not get the color of the first
        const { layer: textLayer } = GeoJsonLayerUtil.parse(collection(['a', 'b', 'c', 'd'].map(k => pointFeature(0, 0, { k }))), 'a.geojson', 0);
        expect(GeoJsonLayerUtil.featureColors({ ...textLayer, field: 'k', scheme: 'hue-wheel' })).toEqual([0, 0.25, 0.5, 0.75].map(t => GeoJsonLayerUtil.rampColor('hue-wheel', t)));
    });

    it('colors numeric fields by value and text fields by order along a continuous ramp', () => {
        const { layer } = GeoJsonLayerUtil.parse(collection([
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

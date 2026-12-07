import { GeoJsonLayerUtil } from './GeoJsonLayerUtil';

const collection = (features: unknown[]) => JSON.stringify({ type: 'FeatureCollection', features });
const pointFeature = (lon: number, lat: number, properties: Record<string, unknown>) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties });

describe('GeoJsonLayerUtil', () => {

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

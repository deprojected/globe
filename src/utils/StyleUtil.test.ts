import { IGeoJsonLayer, TBuiltInLayer } from '../components/types/IGeoJsonLayer';
import { DEFAULT_LAYER_SETTINGS } from '../components/types/ILayerSettings';
import { GeoJsonLayerUtil } from './GeoJsonLayerUtil';
import { StyleUtil } from './StyleUtil';
import { LabelSymbolUtil } from './LabelSymbolUtil';

const builtIns = (): IGeoJsonLayer[] => (Object.keys(GeoJsonLayerUtil.BUILT_IN) as TBuiltInLayer[]).map(b => GeoJsonLayerUtil.createBuiltIn(b, true));
const upload = (fileName: string): IGeoJsonLayer => GeoJsonLayerUtil.create(fileName, [{ geometry: { type: 'Point', coordinates: [1, 2] }, properties: { name: 'a' } }], 0x123456);

/**
 * a local storage in memory, the tests run without a browser
 */
const useMemoryStorage = () => {
    const map = new Map<string, string>();
    (globalThis as any).window = {
        localStorage: {
            getItem: (key: string) => map.get(key) ?? null,
            setItem: (key: string, value: string) => { map.set(key, value); },
        },
    };
    return map;
};

describe('StyleUtil', () => {

    afterEach(() => {
        delete (globalThis as any).window;
    });

    it('captures the display settings (not the rotation) and the look of the layers (not their data or label field)', () => {
        const layers = [...builtIns(), upload('cables.geojson')];
        const style = StyleUtil.capture('mine', { ...DEFAULT_LAYER_SETTINGS, rotation: false, wash: 0.4 }, layers);
        expect(style.display).toEqual({ dayNight: true, terminator: true, atmosphere: true, axis: false, reliefHeight: 1, reliefShading: 1, wash: 0.4 });
        expect(style.layers.map(l => l.builtIn ?? l.fileName)).toEqual(['countries', 'cities', 'circles', 'graticule', 'cables.geojson']);
        expect(style.layers[4].look).not.toHaveProperty('features');
        expect(style.layers[4].look).not.toHaveProperty('labelField');
        expect(style.layers[4]).toMatchObject({ fileName: 'cables.geojson', kind: 'point' });
        expect(style.layers[4].look.symbol.color).toBe(0x123456);
    });

    it('applies a style to the layers it has a look for, by built-in id or file name, keeping data, label field and rotation', () => {
        const style = StyleUtil.BUILT_IN.find(s => s.id === 'atlas')!;
        const cables = { ...upload('cables.geojson'), labelField: 'name' };
        const { layers, geoJsonLayers } = StyleUtil.apply(style, { ...DEFAULT_LAYER_SETTINGS, rotation: false }, [...builtIns(), cables]);
        expect(layers).toMatchObject({ dayNight: false, rotation: false });
        const countries = geoJsonLayers.find(l => l.id === 'countries')!;
        expect(countries).toMatchObject({ field: 'mapcolor', scheme: 'pastel', symbol: { type: 'fill', bandWidth: 150 }, labelField: 'name', fileName: 'countries' });
        expect(geoJsonLayers.find(l => l.id === 'cities')!.visible).toBe(false);
        // the upload is not part of the built-in style, it keeps its look
        expect(geoJsonLayers.find(l => l.id === cables.id)).toBe(cables);

        const saved = StyleUtil.capture('with cables', layers, [...geoJsonLayers.filter(l => l.builtIn), { ...cables, symbol: { type: 'point', color: 0xff0000, opacity: 1, size: 3, bandOpacity: 1, bandWidth: 0 } }]);
        const other = { ...upload('cables.geojson'), id: 'other' };
        const restyled = StyleUtil.apply(saved, layers, [other]).geoJsonLayers[0];
        expect(restyled).toMatchObject({ id: 'other', symbol: { color: 0xff0000, size: 3 } });
        expect(restyled.features).toBe(other.features);
        // a layer of that name but of another kind keeps its look
        const lines = GeoJsonLayerUtil.create('cables.geojson', [{ geometry: { type: 'LineString', coordinates: [[1, 2], [3, 4]] }, properties: {} }], 0x00ff00);
        expect(StyleUtil.apply(saved, layers, [lines]).geoJsonLayers[0]).toBe(lines);
    });

    it('tells whether the globe looks as a style says', () => {
        const satellite = StyleUtil.BUILT_IN.find(s => s.id === 'satellite')!;
        const layers = builtIns();
        expect(StyleUtil.isApplied(satellite, DEFAULT_LAYER_SETTINGS, layers)).toBe(true);
        // the rotation and layers the style does not know do not count
        expect(StyleUtil.isApplied(satellite, { ...DEFAULT_LAYER_SETTINGS, rotation: false }, [...layers, upload('x.geojson')])).toBe(true);
        expect(StyleUtil.isApplied(satellite, { ...DEFAULT_LAYER_SETTINGS, wash: 0.5 }, layers)).toBe(false);
        expect(StyleUtil.isApplied(satellite, DEFAULT_LAYER_SETTINGS, layers.map(l => l.id === 'graticule' ? { ...l, symbol: { ...l.symbol, width: 2 } } : l))).toBe(false);
        // override keys in another order are the same look
        const overrides = (o: Record<string, { color: number }>) => layers.map(l => l.id === 'graticule' ? { ...l, overrides: o } : l);
        const saved = StyleUtil.capture('o', DEFAULT_LAYER_SETTINGS, overrides({ a: { color: 1 }, b: { color: 2 } }));
        expect(StyleUtil.isApplied(saved, DEFAULT_LAYER_SETTINGS, overrides({ b: { color: 2 }, a: { color: 1 } }))).toBe(true);
    });

    it('stores saved styles, not the built-in ones, and drops invalid entries', () => {
        const storage = useMemoryStorage();
        const mine = StyleUtil.capture('mine', DEFAULT_LAYER_SETTINGS, builtIns());
        expect(StyleUtil.save([...StyleUtil.BUILT_IN, mine])).toBe(true);
        const stored = JSON.parse(storage.get('globe.styles.v1')!);
        expect(stored.map((s: any) => s.name)).toEqual(['mine']);
        storage.set('globe.styles.v1', JSON.stringify([...stored, { name: '' }, { name: 'bad', display: { wash: 7, axis: 'yes' }, layers: [{ builtIn: 'nope' }, { builtIn: 'countries', look: { fillOpacity: 2 } }, { fileName: 'old.geojson', look: { color: 0x123456, pointSize: 3, lineWidth: 4 } }] }]));
        const loaded = StyleUtil.load();
        expect(loaded.map(s => s.name)).toEqual(['mine', 'bad']);
        expect(loaded[0]).toEqual(mine);
        expect(loaded[1].display).toMatchObject({ wash: 1, axis: false });
        // a look stored before symbols, for an upload of unknown kind, gives a look per kind
        expect(loaded[1].layers.map(l => l.builtIn ?? `${l.fileName} ${l.kind}`)).toEqual(['countries', 'old.geojson point', 'old.geojson line', 'old.geojson polygon']);
        expect(loaded[1].layers[0].look.symbol).toMatchObject({ type: 'fill', opacity: 1 });
        // other values of the built-in layer from its defaults
        expect(loaded[1].layers[0].look.symbol.color).toBe(0xaaaaaa);
        expect(loaded[1].layers[1].look.symbol).toMatchObject({ type: 'point', color: 0x123456, size: 3 });
        expect(loaded[1].layers[2].look.symbol).toMatchObject({ type: 'line', color: 0x123456, width: 4 });
    });

    it('exports a style as a file and imports it with a new id', () => {
        const style = StyleUtil.capture('my atlas / dark', { ...DEFAULT_LAYER_SETTINGS, dayNight: false }, [...builtIns(), upload('a.geojson')]);
        const text = StyleUtil.toFileText(style);
        expect(JSON.parse(text)).toMatchObject({ type: 'globe-style', version: 1, name: 'my atlas / dark' });
        const imported = StyleUtil.fromFileText(text);
        expect(imported.id).not.toBe(style.id);
        expect({ ...imported, id: style.id }).toEqual(style);
        expect(StyleUtil.toFileName(style)).toBe('globe-style-my-atlas-dark.json');
        expect(() => StyleUtil.fromFileText('{"keys": []}')).toThrow('not a style file');
        expect(() => StyleUtil.fromFileText('nope')).toThrow(SyntaxError);
    });

    it('holds the base symbols of the labels: captured, applied, compared and sanitized, styles without them keep the labels', () => {
        const labels = LabelSymbolUtil.defaults();
        labels.flight.text.size = 24;
        const style = StyleUtil.capture('big flights', DEFAULT_LAYER_SETTINGS, builtIns(), labels);
        expect(style.labels?.flight.text.size).toBe(24);
        // a copy, later changes do not reach the style
        labels.flight.text.size = 30;
        expect(style.labels?.flight.text.size).toBe(24);

        const current = LabelSymbolUtil.defaults();
        expect(StyleUtil.applyLabels(style, current).flight.text.size).toBe(24);
        expect(StyleUtil.isApplied(style, DEFAULT_LAYER_SETTINGS, builtIns(), current)).toBe(false);
        expect(StyleUtil.isApplied(style, DEFAULT_LAYER_SETTINGS, builtIns(), StyleUtil.applyLabels(style, current))).toBe(true);

        const { labels: _labels, ...old } = style;
        expect(StyleUtil.applyLabels(old, current)).toBe(current);
        expect(StyleUtil.isApplied(old, DEFAULT_LAYER_SETTINGS, builtIns(), current)).toBe(true);

        expect(StyleUtil.sanitize(JSON.parse(JSON.stringify(style)))?.labels?.flight.text.size).toBe(24);
        expect(StyleUtil.sanitize({ name: 'old', display: {}, layers: [] })).not.toHaveProperty('labels');
        // the built-in styles bring the labels back to their defaults
        expect(StyleUtil.BUILT_IN.every(s => JSON.stringify(s.labels) === JSON.stringify(LabelSymbolUtil.defaults()))).toBe(true);
    });

});

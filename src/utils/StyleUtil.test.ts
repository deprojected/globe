import { IGeoJsonLayer, TBuiltInLayer } from '../components/types/IGeoJsonLayer';
import { DEFAULT_LAYER_SETTINGS } from '../components/types/ILayerSettings';
import { GeoJsonLayerUtil } from './GeoJsonLayerUtil';
import { StyleUtil } from './StyleUtil';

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
        expect(style.layers[4].look.color).toBe(0x123456);
    });

    it('applies a style to the layers it has a look for, by built-in id or file name, keeping data, label field and rotation', () => {
        const style = StyleUtil.BUILT_IN.find(s => s.id === 'atlas')!;
        const cables = { ...upload('cables.geojson'), labelField: 'name' };
        const { layers, geoJsonLayers } = StyleUtil.apply(style, { ...DEFAULT_LAYER_SETTINGS, rotation: false }, [...builtIns(), cables]);
        expect(layers).toMatchObject({ dayNight: false, rotation: false });
        const countries = geoJsonLayers.find(l => l.id === 'countries')!;
        expect(countries).toMatchObject({ field: 'mapcolor', scheme: 'pastel', bandWidth: 150, labelField: 'name', fileName: 'countries' });
        expect(geoJsonLayers.find(l => l.id === 'cities')!.visible).toBe(false);
        // the upload is not part of the built-in style, it keeps its look
        expect(geoJsonLayers.find(l => l.id === cables.id)).toBe(cables);

        const saved = StyleUtil.capture('with cables', layers, [...geoJsonLayers.filter(l => l.builtIn), { ...cables, color: 0xff0000, dashed: true }]);
        const other = { ...upload('cables.geojson'), id: 'other' };
        const restyled = StyleUtil.apply(saved, layers, [other]).geoJsonLayers[0];
        expect(restyled).toMatchObject({ id: 'other', color: 0xff0000, dashed: true });
        expect(restyled.features).toBe(other.features);
    });

    it('tells whether the globe looks as a style says', () => {
        const satellite = StyleUtil.BUILT_IN.find(s => s.id === 'satellite')!;
        const layers = builtIns();
        expect(StyleUtil.isApplied(satellite, DEFAULT_LAYER_SETTINGS, layers)).toBe(true);
        // the rotation and layers the style does not know do not count
        expect(StyleUtil.isApplied(satellite, { ...DEFAULT_LAYER_SETTINGS, rotation: false }, [...layers, upload('x.geojson')])).toBe(true);
        expect(StyleUtil.isApplied(satellite, { ...DEFAULT_LAYER_SETTINGS, wash: 0.5 }, layers)).toBe(false);
        expect(StyleUtil.isApplied(satellite, DEFAULT_LAYER_SETTINGS, layers.map(l => l.id === 'graticule' ? { ...l, lineWidth: 2 } : l))).toBe(false);
        // override keys in another order are the same look
        const overrides = (o: Record<string, number>) => layers.map(l => l.id === 'graticule' ? { ...l, overrides: o } : l);
        const saved = StyleUtil.capture('o', DEFAULT_LAYER_SETTINGS, overrides({ a: 1, b: 2 }));
        expect(StyleUtil.isApplied(saved, DEFAULT_LAYER_SETTINGS, overrides({ b: 2, a: 1 }))).toBe(true);
    });

    it('stores saved styles, not the built-in ones, and drops invalid entries', () => {
        const storage = useMemoryStorage();
        const mine = StyleUtil.capture('mine', DEFAULT_LAYER_SETTINGS, builtIns());
        expect(StyleUtil.save([...StyleUtil.BUILT_IN, mine])).toBe(true);
        const stored = JSON.parse(storage.get('globe.styles.v1')!);
        expect(stored.map((s: any) => s.name)).toEqual(['mine']);
        storage.set('globe.styles.v1', JSON.stringify([...stored, { name: '' }, { name: 'bad', display: { wash: 7, axis: 'yes' }, layers: [{ builtIn: 'nope' }, { builtIn: 'countries', look: { fillOpacity: 2 } }] }]));
        const loaded = StyleUtil.load();
        expect(loaded.map(s => s.name)).toEqual(['mine', 'bad']);
        expect(loaded[0]).toEqual(mine);
        expect(loaded[1].display).toMatchObject({ wash: 1, axis: false });
        expect(loaded[1].layers).toHaveLength(1);
        expect(loaded[1].layers[0].look.fillOpacity).toBe(1);
        // other values of the built-in layer from its defaults
        expect(loaded[1].layers[0].look.color).toBe(0xaaaaaa);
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

});

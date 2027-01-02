import { TBuiltInLayer } from '../components/types/IGeoJsonLayer';
import { DEFAULT_LAYER_SETTINGS } from '../components/types/ILayerSettings';
import { GeoJsonLayerUtil } from './GeoJsonLayerUtil';
import { StyleUtil } from './StyleUtil';
import { SymbologyUtil } from './SymbologyUtil';
import { UiStorageUtil } from './UiStorageUtil';

/**
 * a local storage in memory, the tests run without a browser
 */
const useMemoryStorage = () => {
    const map = new Map<string, string>();
    (globalThis as { window?: unknown }).window = {
        localStorage: {
            getItem: (key: string) => map.get(key) ?? null,
            setItem: (key: string, value: string) => { map.set(key, value); },
            removeItem: (key: string) => { map.delete(key); },
        },
    };
    return map;
};

describe('UiStorageUtil', () => {

    afterEach(() => {
        delete (globalThis as { window?: unknown }).window;
    });

    const style = StyleUtil.BUILT_IN.find(s => s.id === StyleUtil.DEFAULT_ID)!;

    /**
     * the globe as it starts, with the built-in layers as they come
     */
    const start = () => ({
        layers: UiStorageUtil.loadLayers(), symbology: UiStorageUtil.loadSymbology(),
        geoJsonLayers: (Object.keys(GeoJsonLayerUtil.BUILT_IN) as TBuiltInLayer[]).map(b => GeoJsonLayerUtil.createBuiltIn(b, GeoJsonLayerUtil.BUILT_IN[b].visible ?? true)),
        flights: [], labels: [], circles: [], triangles: [], buffers: [], sunPaths: [], eclipses: [],
    });

    it('starts a first visit with the default style, the rest of the settings as by default', () => {
        useMemoryStorage();
        const state = start();
        expect(StyleUtil.isApplied(style, state)).toBe(true);
        expect(state.layers).toMatchObject({ rotation: DEFAULT_LAYER_SETTINGS.rotation, fov: DEFAULT_LAYER_SETTINGS.fov });
        // a copy, the style itself stays as it is
        expect(state.symbology).not.toBe(style.symbology);
    });

    it('starts with the default style without storage', () => {
        expect(StyleUtil.isApplied(style, start())).toBe(true);
    });

    it('shows the tints and the waterlines stored before they had a switch where they had an amount', () => {
        const storage = useMemoryStorage();
        storage.set(UiStorageUtil.LAYERS_STORAGE_KEY, JSON.stringify({ tints: 0.7, waterlines: 0 }));
        expect(UiStorageUtil.loadLayers()).toMatchObject({ tintsShown: true, tints: 0.7, waterlinesShown: false, waterlines: 0.5 });
        storage.set(UiStorageUtil.LAYERS_STORAGE_KEY, JSON.stringify({ tints: 0, waterlines: 0.2 }));
        expect(UiStorageUtil.loadLayers()).toMatchObject({ tintsShown: false, tints: 1, waterlinesShown: true, waterlines: 0.2 });
    });

    it('keeps what is stored, missing settings by their defaults, not by the style', () => {
        const storage = useMemoryStorage();
        storage.set(UiStorageUtil.LAYERS_STORAGE_KEY, JSON.stringify({ wash: 0.4 }));
        expect(UiStorageUtil.loadLayers()).toEqual({ ...DEFAULT_LAYER_SETTINGS, wash: 0.4 });
        expect(UiStorageUtil.loadSymbology()).toEqual(SymbologyUtil.defaults());
        storage.clear();
        SymbologyUtil.save({ ...SymbologyUtil.defaults(), wind: { '250': { shown: false } } });
        expect(UiStorageUtil.loadLayers()).toEqual(DEFAULT_LAYER_SETTINGS);
        expect(UiStorageUtil.loadSymbology().wind).toEqual({ '250': { shown: false } });
    });

});

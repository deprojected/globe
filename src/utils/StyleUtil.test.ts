import { ISymbology } from '../components/types/ISymbology';
import { CloudUtil } from './CloudUtil';
import { IFlightTrack } from '../components/types/IFlightTrack';
import { IGeoJsonLayer, TBuiltInLayer } from '../components/types/IGeoJsonLayer';
import { DEFAULT_LAYER_SETTINGS, ILayerSettings } from '../components/types/ILayerSettings';
import { BufferUtil } from './BufferUtil';
import { EclipseUtil } from './EclipseUtil';
import { GeoJsonLayerUtil } from './GeoJsonLayerUtil';
import { GreatCircleUtil } from './GreatCircleUtil';
import { TriangleUtil } from './TriangleUtil';
import { GroundLabelUtil } from './GroundLabelUtil';
import { IStyle, IStyleState, StyleUtil } from './StyleUtil';
import { SunPathUtil } from './SunPathUtil';
import { SymbologyUtil } from './SymbologyUtil';

const SYMBOLOGY = SymbologyUtil.defaults();

const builtIns = (): IGeoJsonLayer[] => (Object.keys(GeoJsonLayerUtil.BUILT_IN) as TBuiltInLayer[]).map(b => GeoJsonLayerUtil.createBuiltIn(b, GeoJsonLayerUtil.BUILT_IN[b].visible ?? true));
const upload = (fileName: string): IGeoJsonLayer => GeoJsonLayerUtil.create(fileName, [{ geometry: { type: 'Point', coordinates: [1, 2] }, properties: { name: 'a' } }], 0x123456);
const flight = (fileName: string, visible?: boolean): IFlightTrack => ({ id: fileName, fileName, name: fileName, coordinates: [], times: [], start: 0, end: 0, visible });

/**
 * what a style decides, with nothing but the given layers and settings
 */
const toState = (layers: ILayerSettings, geoJsonLayers: IGeoJsonLayer[], rest: Partial<IStyleState> = {}): IStyleState => ({
    layers, geoJsonLayers, symbology: SYMBOLOGY, flights: [], labels: [], circles: [], triangles: [], buffers: [], sunPaths: [], eclipses: [], ...rest,
});

/**
 * a local storage in memory, the tests run without a browser
 */
const useMemoryStorage = () => {
    const map = new Map<string, string>();
    (globalThis as { window?: unknown }).window = {
        localStorage: {
            getItem: (key: string) => map.get(key) ?? null,
            setItem: (key: string, value: string) => { map.set(key, value); },
        },
    };
    return map;
};

describe('StyleUtil', () => {

    afterEach(() => {
        delete (globalThis as { window?: unknown }).window;
    });

    it('captures the display settings (not the rotation), the look of the layers (not their data) and whether they are shown, the symbology and what of the content is shown', () => {
        const layers = [...builtIns(), upload('cables.geojson')];
        const label = GroundLabelUtil.create(1, 2, 'here');
        const circle = { ...GreatCircleUtil.create({ text: 'a', lon: 0, lat: 0 }, { text: 'b', lon: 10, lat: 10 }), visible: false };
        const triangle = { ...TriangleUtil.create([{ text: 'a', lon: 0, lat: 0 }, { text: 'b', lon: 10, lat: 0 }, { text: 'c', lon: 0, lat: 10 }]), visible: false };
        const solar = EclipseUtil.createItem({ body: 'solar', kind: 'total', peak: 1000 });
        const lunar = { ...EclipseUtil.createItem({ body: 'lunar', kind: 'partial', peak: 2000 }), visible: false };
        const style = StyleUtil.capture('mine', toState({ ...DEFAULT_LAYER_SETTINGS, rotation: false, wash: 0.4 }, layers.map(l => l.id === 'rivers' ? { ...l, visible: !l.visible } : l), {
            flights: [flight('a.kml'), flight('b.kml', false)], labels: [label], circles: [circle], triangles: [triangle], eclipses: [solar, lunar],
        }));
        expect(style.display).toEqual({ dayNight: true, terminator: true, atmosphere: true, gloss: true, axis: false, storms: false, reliefHeight: 1, reliefShading: 1, grain: 0, wash: 0.4, waterlinesHatched: false, cartouche: false, washColor: 0xffffff, tintsShown: false, tints: 1, waterlinesShown: false, waterlines: 0.5, waterlineColor: 0xffffff });
        expect(style.layers.map(l => l.builtIn ?? l.fileName)).toEqual(['mgrs', 'oceans', 'countries', 'cities', 'dateline', 'circles', 'graticule', 'rivers', 'contours', 'depths', 'cables.geojson']);
        expect(style.layers[10].look).not.toHaveProperty('features');
        expect(style.layers[10].look).not.toHaveProperty('visible');
        expect(style.layers.map(l => l.visible)).toEqual(layers.map(l => l.id === 'rivers' ? !l.visible : l.visible));
        expect(style.visibility).toEqual({
            flights: { 'a.kml': true, 'b.kml': false }, labels: { [label.id]: true }, circles: { [circle.id]: false }, triangles: { [triangle.id]: false }, buffers: {}, sunPaths: {},
            eclipses: [{ body: 'solar', kind: 'total', peak: 1000 }],
        });
        expect(style.layers[10].look.labelField).toBe('name');
        expect(style.symbology).toEqual(SYMBOLOGY);
        expect(style.symbology).not.toBe(SYMBOLOGY);
        expect(style.layers[10]).toMatchObject({ fileName: 'cables.geojson', kind: 'point' });
        expect(style.layers[10].look.symbol.color).toBe(0x123456);
    });

    it('holds whether the storms are shown, a style saved before they were part of it leaves them as they are', () => {
        const stormy = toState({ ...DEFAULT_LAYER_SETTINGS, storms: true }, []);
        const calm = toState({ ...DEFAULT_LAYER_SETTINGS, storms: false }, []);
        const style = StyleUtil.fromFileText(StyleUtil.toFileText(StyleUtil.capture('stormy', stormy)));
        expect(StyleUtil.apply(style, calm).layers.storms).toBe(true);
        expect(StyleUtil.isApplied(style, stormy)).toBe(true);
        expect(StyleUtil.isApplied(style, calm)).toBe(false);
        const { storms: _storms, ...display } = style.display;
        const earlier = StyleUtil.sanitize({ ...style, display })!;
        expect(earlier.display).not.toHaveProperty('storms');
        [stormy, calm].forEach(state => {
            expect(StyleUtil.apply(earlier, state).layers.storms).toBe(state.layers.storms);
            expect(StyleUtil.isApplied(earlier, state)).toBe(true);
        });
        // of the built-in ones satellite shows them, the others do not, whatever was shown before
        [stormy, calm].forEach(state => expect(StyleUtil.BUILT_IN.map(builtIn => [builtIn.id, StyleUtil.apply(builtIn, state).layers.storms])).toEqual([['satellite', true], ['atlas', false], ['physical', false], ['vintage', false], ['slate', false]]));
    });

    it('applies a style to the layers it has a look for, by built-in id or file name, keeping data and rotation', () => {
        const style = StyleUtil.BUILT_IN.find(s => s.id === 'atlas')!;
        const cables = { ...upload('cables.geojson'), labelField: 'name' };
        const { layers, geoJsonLayers, symbology } = StyleUtil.apply(style, toState({ ...DEFAULT_LAYER_SETTINGS, rotation: false }, [...builtIns().map(l => l.id === 'cities' ? { ...l, visible: false } : l), { ...cables, visible: false }]));
        expect(symbology).toEqual(style.symbology);
        expect(layers).toMatchObject({ dayNight: false, rotation: false });
        const countries = geoJsonLayers.find(l => l.id === 'countries')!;
        expect(countries).toMatchObject({ field: 'mapcolor', scheme: 'pastel', symbol: { type: 'fill', bandWidth: 200 }, labelField: 'short', fileName: 'countries' });
        // the style says whether a layer it knows is shown
        expect(geoJsonLayers.find(l => l.id === 'cities')!).toMatchObject({ visible: true, symbol: { color: 0x5f5f5d, size: 4 } });
        // the upload is not part of the built-in style, it keeps its look and is shown
        expect(geoJsonLayers.find(l => l.id === cables.id)).toEqual({ ...cables, visible: true });

        const saved = StyleUtil.capture('with cables', toState(layers, [...geoJsonLayers.filter(l => l.builtIn), { ...cables, symbol: { type: 'point', color: 0xff0000, opacity: 1, size: 3, bandOpacity: 1, bandWidth: 0 } }]));
        const other = { ...upload('cables.geojson'), id: 'other' };
        const restyled = StyleUtil.apply(saved, toState(layers, [other])).geoJsonLayers[0];
        expect(restyled).toMatchObject({ id: 'other', symbol: { color: 0xff0000, size: 3 } });
        expect(restyled.features).toBe(other.features);
        // a layer of that name but of another kind keeps its look
        const lines = GeoJsonLayerUtil.create('cables.geojson', [{ geometry: { type: 'LineString', coordinates: [[1, 2], [3, 4]] }, properties: {} }], 0x00ff00);
        expect(StyleUtil.apply(saved, toState(layers, [lines])).geoJsonLayers[0]).toEqual({ ...lines, visible: true });
    });

    it('tells whether the globe looks as a style says', () => {
        const satellite = StyleUtil.BUILT_IN.find(s => s.id === 'satellite')!;
        const settings: ILayerSettings = { ...DEFAULT_LAYER_SETTINGS, ...satellite.display };
        const layers = builtIns();
        // the symbology of the style itself, unless a test sets another
        const isApplied = (layerSettings: ILayerSettings, geoJsonLayers: IGeoJsonLayer[], rest: Partial<IStyleState> = {}) => StyleUtil.isApplied(satellite, toState(layerSettings, geoJsonLayers, { symbology: satellite.symbology, ...rest }));
        expect(isApplied(settings, layers)).toBe(true);
        // the rotation and shown layers the style does not know do not count
        expect(isApplied({ ...settings, rotation: false }, [...layers, upload('x.geojson')])).toBe(true);
        expect(isApplied(settings, [...layers, { ...upload('x.geojson'), visible: false }])).toBe(false);
        expect(isApplied({ ...settings, wash: 0.5 }, layers)).toBe(false);
        expect(isApplied(settings, layers.map(l => l.id === 'graticule' ? { ...l, symbol: { ...l.symbol, width: 2 } } : l))).toBe(false);
        // what is shown counts, as does the symbology
        expect(isApplied(settings, layers.map(l => l.id === 'rivers' ? { ...l, visible: !l.visible } : l))).toBe(false);
        expect(isApplied(settings, layers, { symbology: { ...satellite.symbology, flight: { ...satellite.symbology.flight, labelShown: false } } })).toBe(false);
        expect(isApplied(settings, layers, { symbology: { ...satellite.symbology, wind: { '250': { opacity: 0.5 } } } })).toBe(false);
        // a level of the wind shown or hidden as by default is the same look
        const shown = (level: string, value: boolean) => ({ symbology: { ...satellite.symbology, wind: { ...satellite.symbology.wind, [level]: { ...satellite.symbology.wind[level], shown: value } } } });
        expect(isApplied(settings, layers, shown('250', true))).toBe(true);
        expect(isApplied(settings, layers, shown('250', false))).toBe(false);
        expect(isApplied(settings, layers, shown('700', false))).toBe(true);
        expect(isApplied(settings, layers, shown('500', false))).toBe(false);
        // content the style does not know is shown, eclipses only where it lists them
        expect(isApplied(settings, layers, { flights: [flight('a.kml')], labels: [GroundLabelUtil.create(1, 2)] })).toBe(true);
        expect(isApplied(settings, layers, { flights: [flight('a.kml', false)] })).toBe(false);
        expect(isApplied(settings, layers, { eclipses: [{ ...EclipseUtil.createItem({ body: 'solar', kind: 'total', peak: 1000 }), visible: false }] })).toBe(true);
        expect(isApplied(settings, layers, { eclipses: [EclipseUtil.createItem({ body: 'solar', kind: 'total', peak: 1000 })] })).toBe(false);
        // the storms are part of a style, shown in this one
        expect(isApplied({ ...settings, storms: false }, layers)).toBe(false);
        expect(isApplied(settings, layers, { symbology: SYMBOLOGY })).toBe(false);
        // override keys in another order are the same look
        const overrides = (o: Record<string, { color: number }>) => layers.map(l => l.id === 'graticule' ? { ...l, overrides: o } : l);
        const saved = StyleUtil.capture('o', toState(DEFAULT_LAYER_SETTINGS, overrides({ a: { color: 1 }, b: { color: 2 } })));
        expect(StyleUtil.isApplied(saved, toState(DEFAULT_LAYER_SETTINGS, overrides({ b: { color: 2 }, a: { color: 1 } })))).toBe(true);
    });

    it('stores saved styles, not the built-in ones, and drops invalid entries', () => {
        const storage = useMemoryStorage();
        const mine = StyleUtil.capture('mine', toState(DEFAULT_LAYER_SETTINGS, builtIns()));
        expect(StyleUtil.save([...StyleUtil.BUILT_IN, mine])).toBe(true);
        const stored = JSON.parse(storage.get('globe.styles.v1')!);
        expect(stored.map((s: { name: string }) => s.name)).toEqual(['mine']);
        storage.set('globe.styles.v1', JSON.stringify([...stored, { name: '' }, { name: 'bad', display: { wash: 7, axis: 'yes', washColor: 0x1000000 }, layers: [{ builtIn: 'nope' }, { builtIn: 'countries', look: { fillOpacity: 2 } }, { fileName: 'old.geojson', look: { color: 0x123456, pointSize: 3, lineWidth: 4 } }] }]));
        const loaded = StyleUtil.load();
        expect(loaded.map(s => s.name)).toEqual(['mine', 'bad']);
        expect(loaded[0]).toEqual(mine);
        // a label field chosen as none stays none (a built-in layer would fall back to its default otherwise)
        const noNames = StyleUtil.capture('no names', toState(DEFAULT_LAYER_SETTINGS, builtIns().map(l => ({ ...l, labelField: undefined, labelRank: undefined }))));
        StyleUtil.save([noNames]);
        expect(StyleUtil.load()[0].layers.find(l => l.builtIn === 'cities')!.look.labelField).toBeUndefined();
        storage.set('globe.styles.v1', JSON.stringify(stored));
        expect(loaded[1].display).toMatchObject({ wash: 1, axis: false, washColor: 0xffffff });
        // a style stored before it held the symbology or what is shown takes the defaults
        expect(loaded[1].symbology).toEqual(SYMBOLOGY);
        expect(loaded[1].visibility).toEqual({ flights: {}, labels: {}, circles: {}, triangles: {}, buffers: {}, sunPaths: {}, eclipses: [] });
        // the built-in layer shown as by its default
        expect(loaded[1].layers[0].visible).toBe(true);
        // a look stored before symbols, for an upload of unknown kind, gives a look per kind
        expect(loaded[1].layers.map(l => l.builtIn ?? `${l.fileName} ${l.kind}`)).toEqual(['countries', 'old.geojson point', 'old.geojson line', 'old.geojson polygon']);
        expect(loaded[1].layers[0].look.symbol).toMatchObject({ type: 'fill', opacity: 1 });
        // other values of the built-in layer from its defaults
        expect(loaded[1].layers[0].look.symbol.color).toBe(0xaaaaaa);
        expect(loaded[1].layers[1].look.symbol).toMatchObject({ type: 'point', color: 0x123456, size: 3 });
        expect(loaded[1].layers[2].look.symbol).toMatchObject({ type: 'line', color: 0x123456, width: 4 });
    });

    it('exports a style as a file and imports it with a new id', () => {
        const style = StyleUtil.capture('my atlas / dark', toState({ ...DEFAULT_LAYER_SETTINGS, dayNight: false }, [...builtIns(), upload('a.geojson')]));
        const text = StyleUtil.toFileText(style);
        expect(JSON.parse(text)).toMatchObject({ type: 'globe-style', version: 1, name: 'my atlas / dark' });
        const imported = StyleUtil.fromFileText(text);
        expect(imported.id).not.toBe(style.id);
        expect({ ...imported, id: style.id }).toEqual(style);
        expect(StyleUtil.toFileName(style)).toBe('globe-style-my-atlas-dark.json');
        expect(() => StyleUtil.fromFileText('{"keys": []}')).toThrow('not a style file');
        expect(() => StyleUtil.fromFileText('nope')).toThrow(SyntaxError);
    });

    it('shows the wind and the clouds in satellite, not in the other built-in styles', () => {
        const [satellite, ...others] = ['satellite', 'atlas', 'physical', 'slate'].map(id => StyleUtil.BUILT_IN.find(s => s.id === id)!.symbology);
        ['250', '500', '850'].forEach(level => {
            // the main level is shown unless it is hidden
            expect(satellite.wind[level].shown ?? level === '250').toBe(true);
            others.forEach(({ wind }) => expect(wind[level].shown).toBe(false));
        });
        expect(Object.values(satellite.cloud).map(({ shown }) => shown)).toEqual([true, true, true]);
        others.forEach(({ cloud }) => expect(Object.values(cloud).map(({ shown }) => shown)).toEqual([false, false, false]));
    });

    it('shows the tints of a style saved before they had a switch where they had a strength', () => {
        const style = StyleUtil.capture('mine', toState(DEFAULT_LAYER_SETTINGS, builtIns()));
        const load = (tints?: number) => {
            const { tintsShown, ...display } = { ...style.display, tints };
            return StyleUtil.sanitize({ ...style, display })!.display;
        };
        expect(load(0.4)).toMatchObject({ tintsShown: true, tints: 0.4 });
        // at full strength once switched on
        expect(load(0)).toMatchObject({ tintsShown: false, tints: 1 });
        expect(load()).toMatchObject({ tintsShown: false, tints: 1 });
        // switched off, the strength stays
        expect(StyleUtil.sanitize({ ...style, display: { ...style.display, tintsShown: false, tints: 0.4 } })!.display).toMatchObject({ tintsShown: false, tints: 0.4 });
    });

    it('prints the compass rose and the hour dial in atlas and vintage alone', () => {
        const shownIn = (kind: 'scaleBar' | 'compassRose' | 'hourDial') => StyleUtil.BUILT_IN.filter(({ symbology }) => symbology[kind].shown).map(({ id }) => id);
        expect([shownIn('compassRose'), shownIn('hourDial')]).toEqual([['atlas', 'vintage'], ['atlas', 'vintage']]);
        // the globe of a first visit is a photograph, nothing printed on it
        expect(shownIn('scaleBar')).toEqual(['atlas', 'physical', 'vintage']);
    });

    it('colors physical alone by elevation, without fills over it', () => {
        expect(StyleUtil.BUILT_IN.filter(({ display }) => display.tintsShown).map(({ id }) => id)).toEqual(['physical']);
        const { layers } = StyleUtil.BUILT_IN.find(s => s.id === 'physical')!;
        expect(layers.find(l => l.builtIn === 'countries')!.look).toMatchObject({ symbol: { opacity: 0, bandWidth: 0 }, areaLabels: { shown: true } });
    });

    it('shows contours and depth lines in physical alone, a style saved before there were any leaves them hidden', () => {
        const shownIn = StyleUtil.BUILT_IN.filter(style => style.layers.some(l => (l.builtIn === 'contours' || l.builtIn === 'depths') && l.visible)).map(s => s.id);
        expect(shownIn).toEqual(['physical']);
        const physical = StyleUtil.BUILT_IN.find(s => s.id === 'physical')!;
        const earlier = { ...physical, layers: physical.layers.filter(l => l.builtIn !== 'contours' && l.builtIn !== 'depths' && l.builtIn !== 'rivers') };
        const applied = StyleUtil.applyGeoJsonLayers(earlier, builtIns().map(l => ({ ...l, visible: true })));
        expect(['contours', 'depths', 'rivers'].map(id => applied.find(l => l.id === id)!.visible)).toEqual([false, false, true]);
    });

    it('has waterlines in atlas and vintage, none in a style saved before there were any', () => {
        expect(StyleUtil.BUILT_IN.filter(({ display }) => display.waterlinesShown).map(({ id }) => id)).toEqual(['atlas', 'vintage']);
        const { waterlinesShown, waterlines, waterlineColor, ...earlier } = StyleUtil.BUILT_IN.find(s => s.id === 'atlas')!.display;
        expect(StyleUtil.sanitize({ name: 'mine', display: earlier })!.display).toMatchObject({ waterlinesShown: false, waterlines: 0.5, waterlineColor: 0xffffff, wash: 0.9 });
        // saved before they had a switch: shown where they had an opacity
        expect(StyleUtil.sanitize({ name: 'mine', display: { ...earlier, waterlines: 0.3 } })!.display).toMatchObject({ waterlinesShown: true, waterlines: 0.3 });
        expect(StyleUtil.sanitize({ name: 'mine', display: { ...earlier, waterlines: 0 } })!.display).toMatchObject({ waterlinesShown: false, waterlines: 0.5 });
    });

    it('writes vintage alone in the old typeface, names, labels and prints, and keeps it when stored', () => {
        const isFell = ({ layers, symbology: { label, scaleBar, tintKey, compassRose, hourDial } }: IStyle) => [
            ...layers.filter(l => l.builtIn !== 'mgrs').map(l => l.look.areaLabels.font), ...[label.symbols.text, scaleBar, tintKey, compassRose, hourDial].map(({ font }) => font),
        ].map(font => font === 'fell');
        StyleUtil.BUILT_IN.forEach(style => expect(new Set(isFell(style))).toEqual(new Set([style.id === 'vintage'])));
        const vintage = StyleUtil.BUILT_IN.find(s => s.id === 'vintage')!;
        const stored = JSON.parse(JSON.stringify(vintage));
        expect(isFell(StyleUtil.sanitize(stored)!)).toEqual(isFell(vintage));
        stored.symbology.scaleBar.font = 'comic';
        expect(StyleUtil.sanitize(stored)!.symbology.scaleBar.font).toBeUndefined();
    });

    it('hatches the coasts in vintage alone, a style saved before there was hatching has lines', () => {
        expect(StyleUtil.BUILT_IN.filter(({ display }) => display.waterlinesHatched).map(({ id }) => id)).toEqual(['vintage']);
        const { waterlinesHatched, ...earlier } = StyleUtil.BUILT_IN.find(s => s.id === 'vintage')!.display;
        expect(StyleUtil.sanitize({ name: 'mine', display: earlier })!.display).toMatchObject({ waterlinesShown: true, waterlinesHatched: false });
    });

    it('has the cartouche in vintage alone, a style saved before there was one has the instruments', () => {
        expect(StyleUtil.BUILT_IN.filter(({ display }) => display.cartouche).map(({ id }) => id)).toEqual(['vintage']);
        const { cartouche, ...earlier } = StyleUtil.BUILT_IN.find(s => s.id === 'vintage')!.display;
        expect(StyleUtil.sanitize({ name: 'mine', display: earlier })!.display.cartouche).toBe(false);
    });

    it('has the wind of satellite in slate, hidden', () => {
        const [satellite, slate] = ['satellite', 'slate'].map(id => StyleUtil.BUILT_IN.find(s => s.id === id)!.symbology.wind);
        ['250', '500', '850'].forEach(level => expect(slate[level]).toEqual({ ...satellite[level], shown: false }));
    });

    it('has the default opacities of the clouds in every built-in style, so they look right once switched on', () => {
        const toOpacities = (cloud: ISymbology['cloud']) => Object.values(cloud).map(({ opacity }) => opacity);
        StyleUtil.BUILT_IN.forEach(({ symbology }) => expect(toOpacities(symbology.cloud)).toEqual(toOpacities(CloudUtil.defaults())));
        // white would not show on the bright globe of atlas
        expect(Object.values(StyleUtil.BUILT_IN.find(s => s.id === 'atlas')!.symbology.cloud).map(({ color }) => color)).toEqual([0, 0, 0]);
    });

    it('ignores the own color of an outline that takes its fill\'s color when comparing', () => {
        const atlas = StyleUtil.BUILT_IN.find(s => s.id === 'atlas')!;
        const { layers: settings, geoJsonLayers: layers } = StyleUtil.apply(atlas, toState(DEFAULT_LAYER_SETTINGS, builtIns()));
        const withOutline = (color: number, outlineFromFill: boolean) => layers.map(l => l.id === 'countries' && l.symbol.type === 'fill' ? { ...l, symbol: { ...l.symbol, outlineFromFill, outline: { ...l.symbol.outline, color } } } : l);
        expect(StyleUtil.isApplied(atlas, toState(settings, withOutline(0x123456, true), { symbology: atlas.symbology }))).toBe(true);
        expect(StyleUtil.isApplied(atlas, toState(settings, withOutline(0x123456, false), { symbology: atlas.symbology }))).toBe(false);
    });

    it('shows the names of the countries on the ground in atlas, not in styles stored before there were names', () => {
        const atlas = StyleUtil.BUILT_IN.find(s => s.id === 'atlas')!;
        const countries = StyleUtil.apply(atlas, toState(DEFAULT_LAYER_SETTINGS, builtIns())).geoJsonLayers.find(l => l.id === 'countries')!;
        expect(countries.areaLabels).toMatchObject({ type: 'areaText', shown: true });
        expect(builtIns().find(l => l.id === 'countries')!.areaLabels.shown).toBe(false);
        const old = StyleUtil.sanitize({ name: 'old', layers: [{ builtIn: 'countries', look: { opacity: 0.5 } }, { builtIn: 'cities', look: { areaLabels: { shown: true, size: 99999, opacity: 'x' } } }] })!;
        expect(old.layers[0].look.areaLabels).toEqual(GeoJsonLayerUtil.AREA_LABELS);
        expect(old.layers[1].look.areaLabels).toMatchObject({ shown: true, size: 2000, opacity: GeoJsonLayerUtil.AREA_LABELS.opacity });
    });

    it('remembers which sun paths are shown, a style from before there were any shows them all', () => {
        const [a, b] = ['a', 'b'].map(name => SunPathUtil.create(16, 48, name));
        const state = toState(DEFAULT_LAYER_SETTINGS, [], { sunPaths: [a, { ...b, visible: false }] });
        const allShown = { ...state, sunPaths: [a, b] };
        const style = StyleUtil.fromFileText(StyleUtil.toFileText(StyleUtil.capture('mine', state)));
        expect(StyleUtil.isApplied(style, state)).toBe(true);
        expect(StyleUtil.isApplied(style, allShown)).toBe(false);
        expect(StyleUtil.apply(style, allShown).sunPaths.map(({ visible }) => visible)).toEqual([true, false]);
        const { sunPaths: _, ...visibility } = style.visibility;
        const older = StyleUtil.sanitize({ ...style, visibility })!;
        expect(StyleUtil.apply(older, state).sunPaths.map(({ visible }) => visible)).toEqual([true, true]);
    });

    it('remembers which buffers are shown, a style from before there were buffers shows them all', () => {
        const [a, b] = ['a', 'b'].map(name => BufferUtil.create(name, { type: 'Point', coordinates: [16, 48] }, 500));
        const state = toState(DEFAULT_LAYER_SETTINGS, [], { buffers: [a, { ...b, visible: false }] });
        const style = StyleUtil.sanitize(JSON.parse(JSON.stringify(StyleUtil.capture('mine', state))))!;
        const allShown = { ...state, buffers: [a, b] };
        expect(StyleUtil.isApplied(style, state)).toBe(true);
        expect(StyleUtil.isApplied(style, allShown)).toBe(false);
        expect(StyleUtil.apply(style, allShown).buffers.map(({ visible }) => visible)).toEqual([true, false]);
        const { buffers: _, ...visibility } = style.visibility;
        const older = StyleUtil.sanitize({ ...style, visibility })!;
        expect(StyleUtil.apply(older, state).buffers.map(({ visible }) => visible)).toEqual([true, true]);
    });

    it('applies what of the content a style shows, flights by file name, labels and circles by id, eclipses by body and peak', () => {
        const label = GroundLabelUtil.create(1, 2, 'here');
        const circle = GreatCircleUtil.create({ text: 'a', lon: 0, lat: 0 }, { text: 'b', lon: 10, lat: 10 });
        const triangle = TriangleUtil.create([{ text: 'a', lon: 0, lat: 0 }, { text: 'b', lon: 10, lat: 0 }, { text: 'c', lon: 0, lat: 10 }]);
        const stored = { ...EclipseUtil.createItem({ body: 'lunar', kind: 'partial', peak: 3000 }), visible: true };
        const style = StyleUtil.sanitize({
            name: 'shows', visibility: {
                flights: { 'b.kml': false, 'x.kml': 'no' }, labels: { [label.id]: false }, circles: { [circle.id]: false }, triangles: { [triangle.id]: false }, buffers: {}, sunPaths: {},
                eclipses: [{ body: 'solar', kind: 'total', peak: 1000 }, { body: 'mars', kind: 'total', peak: 1 }, { body: 'solar', kind: 'annular' }],
                wind: ['2026-01-01T00:00:00Z', 'never', 7],
            },
        })!;
        expect(style.visibility).toEqual({
            flights: { 'b.kml': false }, labels: { [label.id]: false }, circles: { [circle.id]: false }, triangles: { [triangle.id]: false }, buffers: {}, sunPaths: {},
            eclipses: [{ body: 'solar', kind: 'total', peak: 1000 }],
        });
        const applied = StyleUtil.apply(style, toState(DEFAULT_LAYER_SETTINGS, [], {
            flights: [{ ...flight('a.kml', false), id: 'one' }, { ...flight('b.kml'), id: 'two' }],
            labels: [label, GroundLabelUtil.create(3, 4)], circles: [circle], triangles: [triangle], eclipses: [stored],
        }));
        // a flight unknown to the style is shown, a flight of the file name it hides is hidden whatever its id
        expect(applied.flights.map(f => f.visible)).toEqual([true, false]);
        expect(applied.labels.map(l => l.visible)).toEqual([false, true]);
        expect(applied.circles[0].visible).toBe(false);
        expect(applied.triangles[0].visible).toBe(false);
        // the eclipse it shows is added, the stored one is hidden, not removed, in the order of their peaks
        expect(applied.eclipses.map(e => [e.body, e.peak, e.visible])).toEqual([['solar', 1000, true], ['lunar', 3000, false]]);
        expect(applied.eclipses[1]).toEqual({ ...stored, visible: false });
        expect(StyleUtil.isApplied(style, applied)).toBe(true);
    });


    it('hides the wind levels of a style saved while the wind was switched off', () => {
        const wind = (value: unknown) => StyleUtil.sanitize(value)!.symbology.wind;
        // switched off: every level it sets hidden, the main level too, the looks kept
        expect(wind({ name: 'off', display: { wind: false }, symbology: { wind: { '500': { shown: true, opacity: 0.3 } } } })).toEqual({ '250': { shown: false }, '500': { shown: false, opacity: 0.3 } });
        expect(wind({ name: 'on', display: { wind: true }, symbology: { wind: { '500': { shown: true } } } })).toEqual({ '500': { shown: true } });
        // earlier still, the wind's time ranges were shown one by one: off if none was
        expect(wind({ name: 'none', visibility: { wind: [] } })).toEqual({ '250': { shown: false } });
        expect(wind({ name: 'some', visibility: { wind: ['2026-01-01T00:00:00Z'] } })).toEqual({});
        // saved since, without a switch: as it is
        expect(wind({ name: 'new' })).toEqual({});
        expect(StyleUtil.sanitize({ name: 'off', display: { wind: false } })!.display).not.toHaveProperty('wind');
    });

});

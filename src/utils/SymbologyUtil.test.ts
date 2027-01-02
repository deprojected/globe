import { EclipseUtil } from './EclipseUtil';
import { FlightUtil } from './FlightUtil';
import { LabelSymbolUtil } from './LabelSymbolUtil';
import { SymbologyUtil } from './SymbologyUtil';

describe('SymbologyUtil', () => {

    it('takes over the sizes stored with the places of what is printed on the ground, before they were part of the look', () => {
        const map = new Map([
            ['globe.symbology.v1', JSON.stringify({ scaleBar: { shown: false, color: 1, opacity: 0.5 }, compassRose: { km: 3000 } })],
            ['globe.scaleBar.v1', JSON.stringify({ lon: 1, lat: 2, km: 1500 })],
            ['globe.compassRose.v1', JSON.stringify({ lon: 1, lat: 2, km: 2000, reachKm: 5000 })],
        ]);
        (globalThis as { window?: unknown }).window = { localStorage: { getItem: (k: string) => map.get(k) ?? null } };
        const { scaleBar, tintKey, compassRose } = SymbologyUtil.load();
        expect(scaleBar).toEqual({ shown: false, color: 1, opacity: 0.5, km: 1500 });
        expect(tintKey.km).toBe(1500);
        // what the look says goes first
        expect(compassRose).toMatchObject({ km: 3000, reachKm: 5000 });
        delete (globalThis as { window?: unknown }).window;
    });

    afterEach(() => {
        delete (globalThis as { window?: unknown }).window;
    });

    it('gives every kind its own color and the label symbols of its kind', () => {
        const defaults = SymbologyUtil.defaults();
        expect(defaults.flight.route.color).toBe(FlightUtil.COLORS[0]);
        expect(defaults.circle.route.color).toBe(FlightUtil.COLORS[1]);
        expect(defaults.triangle).toMatchObject({ route: { color: FlightUtil.COLORS[2] }, restShown: false });
        expect(SymbologyUtil.sanitize({ triangle: { restShown: true } }).triangle).toEqual({ ...defaults.triangle, restShown: true });
        expect(SymbologyUtil.sanitize({ triangle: { angleShown: false, angleSize: 1 } }).triangle).toEqual({ ...defaults.triangle, angleShown: false, angleSize: 4 });
        expect(defaults.triangle.fillOpacity).toBe(0.2);
        expect(defaults.triangle).not.toHaveProperty('fillColor');
        expect(SymbologyUtil.sanitize({ triangle: { fillOpacity: 3, fillColor: 0x00ff00 } }).triangle).toMatchObject({ fillOpacity: 1, fillColor: 0x00ff00 });
        expect(SymbologyUtil.sanitize({ triangle: { fillOpacity: 'x', fillColor: -1 } }).triangle).toEqual(defaults.triangle);
        // a symbology stored before there were buffers
        expect(SymbologyUtil.sanitize({}).buffer).toEqual(defaults.buffer);
        expect(SymbologyUtil.sanitize({ buffer: { route: { width: 5 }, fillOpacity: 2, fillFade: false, fillColor: 0x00ff00 } }).buffer).toEqual({ ...defaults.buffer, route: { ...defaults.buffer.route, width: 5 }, fillOpacity: 1, fillFade: false, fillColor: 0x00ff00 });
        expect(SymbologyUtil.sanitize({ buffer: { fillOpacity: 'x', fillColor: -1, fillFade: 1 } }).buffer).toEqual(defaults.buffer);
        expect(SymbologyUtil.sanitize({ buffer: { radiusText: { shown: false, size: 100, offset: 2, color: 'x' }, labelShown: false, featureShown: false, featureLine: { width: 4, color: -1 } } }).buffer).toMatchObject({ featureShown: false, featureLine: { ...defaults.buffer.featureLine, width: 4 }, radiusText: { shown: false, size: 100, offset: 0, color: defaults.buffer.radiusText.color }, labelShown: false });
        // and before there were sun paths
        expect(SymbologyUtil.sanitize({}).sunPath).toEqual(defaults.sunPath);
        expect(SymbologyUtil.sanitize({ sunPath: { km: 2000, angleShown: false, timeShown: false, numberSize: 1, fillOpacity: 2, fillColor: 0x00ff00 } }).sunPath).toEqual({ ...defaults.sunPath, km: 2000, angleShown: false, timeShown: false, numberSize: 4, fillOpacity: 1, fillColor: 0x00ff00 });
        expect(SymbologyUtil.sanitize({ sunPath: { km: 1234, angleShown: 1, fillColor: -1 } }).sunPath).toEqual(defaults.sunPath);
        expect(defaults.eclipse.route.color).toBe(EclipseUtil.SOLAR_COLOR);
        expect(defaults.label.symbols).toEqual(LabelSymbolUtil.defaults('ground'));
        expect(defaults.flight.label.symbols).toEqual(LabelSymbolUtil.defaults('flight'));
        expect(defaults.eclipse).toMatchObject({ labelShown: true, position: 50, label: { length: 50 } });
        expect(defaults.wind).toEqual({});
    });

    it('sanitizes a stored symbology over the defaults', () => {
        const defaults = SymbologyUtil.defaults();
        expect(SymbologyUtil.sanitize(undefined)).toEqual(defaults);
        const stored = SymbologyUtil.sanitize({
            flight: { route: { color: 0xff0000, width: 0 }, labelShown: 'no', label: { length: -5, symbols: { text: { size: 30 } } } },
            eclipse: { position: 140 },
            wind: { '250': { opacity: 0.5 } },
        });
        expect(stored.flight.route).toEqual({ ...defaults.flight.route, color: 0xff0000 });
        expect(stored.flight.labelShown).toBe(true);
        expect(stored.flight.label.length).toBe(0);
        expect(stored.flight.label.symbols.text.size).toBe(30);
        expect(stored.eclipse.position).toBe(100);
        expect(stored.wind).toEqual({ '250': { opacity: 0.5 } });
    });

    it('stores the symbology in the browser', () => {
        const map = new Map<string, string>();
        (globalThis as { window?: unknown }).window = { localStorage: { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k, v); } } };
        expect(SymbologyUtil.load()).toEqual(SymbologyUtil.defaults());
        const symbology = { ...SymbologyUtil.defaults(), label: { ...SymbologyUtil.defaults().label, length: 120 } };
        expect(SymbologyUtil.save(symbology)).toBe(true);
        expect(SymbologyUtil.load()).toEqual(symbology);
    });

});

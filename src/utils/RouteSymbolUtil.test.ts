import { FlightStorageUtil } from './FlightStorageUtil';
import { GreatCircleUtil } from './GreatCircleUtil';
import { RouteSymbolUtil } from './RouteSymbolUtil';
import { EclipseUtil } from './EclipseUtil';

describe('RouteSymbolUtil', () => {

    afterEach(() => {
        delete (globalThis as { window?: unknown }).window;
    });

    it('resolves a route in its own color, with what it changes on the default', () => {
        expect(RouteSymbolUtil.resolve(undefined, 0xff0000)).toEqual({ type: 'route', color: 0xff0000, opacity: 0.95, width: 3, dashed: false });
        expect(RouteSymbolUtil.resolve({ width: 6, dashed: true }, 0xff0000)).toMatchObject({ width: 6, dashed: true, opacity: 0.95 });
    });

    it('sanitizes overrides, the color is never taken', () => {
        expect(RouteSymbolUtil.sanitizeOverride({ dashed: true, color: 1, opacity: 4 })).toEqual({ dashed: true });
        expect(RouteSymbolUtil.sanitizeOverride({ width: 0 })).toBeUndefined();
        expect(RouteSymbolUtil.sanitizeOverride('x')).toBeUndefined();
    });

    it('keeps the override of a stored great circle and flight', () => {
        const circle = GreatCircleUtil.sanitize({ id: 'c', from: { text: 'a', lon: 0, lat: 0 }, to: { text: 'b', lon: 10, lat: 10 }, routeSymbol: { width: 2 } });
        expect(circle?.routeSymbol).toEqual({ width: 2 });
        const map = new Map<string, string>();
        (globalThis as { window?: unknown }).window = { localStorage: { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k, v); } } };
        FlightStorageUtil.save([{ id: 'f', fileName: 'f.kml', name: 'F1', coordinates: [[0, 0, 0], [1, 1, 0]], times: [0, 1], start: 0, end: 1, color: 0xff0000, routeSymbol: { dashed: true } }]);
        expect(FlightStorageUtil.load()[0].routeSymbol).toEqual({ dashed: true });
    });

    it('keeps the color and the override of a stored eclipse, the color by the body where not set', () => {
        const map = new Map<string, string>();
        (globalThis as { window?: unknown }).window = { localStorage: { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k, v); } } };
        const base = { body: 'solar', kind: 'total', peak: 1, visible: true, label: { visible: true, position: 50, length: 50 } };
        EclipseUtil.save([{ ...base, id: 'a', color: 0x00ff00, routeSymbol: { width: 4 } } as any, { ...base, id: 'b' } as any]);
        const [a, b] = EclipseUtil.load();
        expect(a).toMatchObject({ color: 0x00ff00, routeSymbol: { width: 4 } });
        expect(EclipseUtil.colorOf(a)).toBe(0x00ff00);
        expect(b).not.toHaveProperty('color');
        expect(EclipseUtil.colorOf(b)).toBe(EclipseUtil.SOLAR_COLOR);
    });

    it('gives new eclipses the yellow of the first flight', () => {
        const item = EclipseUtil.createItem({ body: 'lunar', kind: 'total', peak: 1 } as any);
        expect(EclipseUtil.colorOf(item)).toBe(0xe6c84a);
    });

});

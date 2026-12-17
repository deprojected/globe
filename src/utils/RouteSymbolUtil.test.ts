import { FlightStorageUtil } from './FlightStorageUtil';
import { RouteSymbolUtil } from './RouteSymbolUtil';
import { EclipseUtil } from './EclipseUtil';

describe('RouteSymbolUtil', () => {

    afterEach(() => {
        delete (globalThis as { window?: unknown }).window;
    });

    it('creates the default symbol in a color', () => {
        expect(RouteSymbolUtil.create(0xff0000)).toEqual({ type: 'route', color: 0xff0000, opacity: 0.95, width: 3, dashed: false });
    });

    it('sanitizes stored symbols over the defaults, keeping valid values only', () => {
        const defaults = RouteSymbolUtil.create(0xff0000);
        expect(RouteSymbolUtil.sanitize({ dashed: true, color: 0x00ff00, opacity: 4, type: 'x' }, defaults)).toEqual({ ...defaults, dashed: true, color: 0x00ff00 });
        expect(RouteSymbolUtil.sanitize({ width: 0, color: 0x1000000 }, defaults)).toEqual(defaults);
        expect(RouteSymbolUtil.sanitize('x', defaults)).toEqual(defaults);
    });

    it('drops the look stored with flights and eclipses before it was part of the style', () => {
        const map = new Map<string, string>();
        (globalThis as { window?: unknown }).window = { localStorage: { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k, v); } } };
        map.set('globe.flights.v1', JSON.stringify([{ id: 'f', fileName: 'f.kml', name: 'F1', coordinates: [[0, 0, 0], [1, 1, 0]], times: [0, 1], color: 0xff0000, routeSymbol: { dashed: true }, label: { length: 80 } }]));
        const [flight] = FlightStorageUtil.load();
        expect(flight).not.toHaveProperty('color');
        expect(flight).not.toHaveProperty('routeSymbol');
        expect(flight).not.toHaveProperty('label');
        map.set('globe.eclipses.v1', JSON.stringify([{ id: 'a', body: 'solar', kind: 'total', peak: 1, visible: true, color: 0x00ff00, routeSymbol: { width: 4 }, label: { visible: true, position: 50, length: 50 } }]));
        expect(EclipseUtil.load()).toEqual([{ id: 'a', body: 'solar', kind: 'total', peak: 1, visible: true }]);
    });

});

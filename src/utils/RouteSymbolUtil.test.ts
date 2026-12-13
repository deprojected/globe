import { FlightStorageUtil } from './FlightStorageUtil';
import { GreatCircleUtil } from './GreatCircleUtil';
import { RouteSymbolUtil } from './RouteSymbolUtil';
import { StyleUtil } from './StyleUtil';
import { DEFAULT_LAYER_SETTINGS } from '../components/types/ILayerSettings';

describe('RouteSymbolUtil', () => {

    afterEach(() => {
        delete (globalThis as any).window;
    });

    it('resolves a route in its own color, with what it changes on the base symbol', () => {
        const { flight } = RouteSymbolUtil.defaults();
        expect(RouteSymbolUtil.resolve(flight, undefined, 0xff0000)).toEqual({ type: 'route', color: 0xff0000, opacity: 0.95, width: 3, dashed: false });
        expect(RouteSymbolUtil.resolve(flight, { width: 6, dashed: true }, 0xff0000)).toMatchObject({ width: 6, dashed: true, opacity: 0.95 });
    });

    it('sanitizes base symbols and overrides, the color is never taken', () => {
        const styles = RouteSymbolUtil.sanitize({ flight: { width: 5, opacity: 4, color: 0x123456 }, circle: 'x' });
        expect(styles.flight).toEqual({ type: 'route', opacity: 0.95, width: 5, dashed: false });
        expect(styles.circle).toEqual(RouteSymbolUtil.defaults().circle);
        expect(RouteSymbolUtil.sanitizeOverride({ dashed: true, color: 1 })).toEqual({ dashed: true });
        expect(RouteSymbolUtil.sanitizeOverride({ width: 0 })).toBeUndefined();
    });

    it('keeps the override of a stored great circle and flight', () => {
        const circle = GreatCircleUtil.sanitize({ id: 'c', from: { text: 'a', lon: 0, lat: 0 }, to: { text: 'b', lon: 10, lat: 10 }, routeSymbol: { width: 2 } });
        expect(circle?.routeSymbol).toEqual({ width: 2 });
        const map = new Map<string, string>();
        (globalThis as any).window = { localStorage: { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k, v); } } };
        FlightStorageUtil.save([{ id: 'f', fileName: 'f.kml', name: 'F1', coordinates: [[0, 0, 0], [1, 1, 0]], times: [0, 1], start: 0, end: 1, color: 0xff0000, routeSymbol: { dashed: true } }]);
        expect(FlightStorageUtil.load()[0].routeSymbol).toEqual({ dashed: true });
    });

    it('is part of styles: captured, applied and compared, older styles keep the routes', () => {
        const routes = RouteSymbolUtil.defaults();
        routes.circle.width = 6;
        const style = StyleUtil.capture('wide circles', DEFAULT_LAYER_SETTINGS, [], undefined, routes);
        const current = RouteSymbolUtil.defaults();
        expect(StyleUtil.applyRoutes(style, current).circle.width).toBe(6);
        expect(StyleUtil.isApplied(style, DEFAULT_LAYER_SETTINGS, [], undefined, current)).toBe(false);
        expect(StyleUtil.isApplied(style, DEFAULT_LAYER_SETTINGS, [], undefined, routes)).toBe(true);
        const { routes: _routes, ...old } = style;
        expect(StyleUtil.applyRoutes(old, current)).toBe(current);
        expect(StyleUtil.sanitize(JSON.parse(JSON.stringify(style)))?.routes?.circle.width).toBe(6);
    });

});

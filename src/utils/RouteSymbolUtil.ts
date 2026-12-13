import { IRouteOverride, IRouteSymbol, TRouteBase, TRouteKind, TRouteStyles } from "../components/types/IRouteSymbol";

/**
 * the base symbols of the routes, small, written on every change
 */
const STORAGE_KEY = 'globe.routeStyles.v1';

const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/**
 * as routes looked before they had symbols: 3 px, nearly opaque (so they keep their color over a bright globe, every pixel is blended once, see LineStencilUtil), solid
 */
const DEFAULTS: TRouteStyles = {
    flight: { type: 'route', opacity: 0.95, width: 3, dashed: false },
    circle: { type: 'route', opacity: 0.95, width: 3, dashed: false },
};

const PROPS: Record<keyof IRouteOverride, (value: unknown) => boolean> = {
    opacity: value => isFiniteNumber(value) && value >= 0 && value <= 1,
    width: value => isFiniteNumber(value) && value >= 0.5,
    dashed: value => typeof value === 'boolean',
};

/**
 * the valid properties of a stored object, undefined if there are none
 */
const pickValid = (value: any): IRouteOverride | undefined => {
    if (!value || typeof value !== 'object') {
        return undefined;
    }
    const result: Record<string, unknown> = {};
    Object.entries(PROPS).forEach(([key, valid]) => {
        if (valid(value[key])) {
            result[key] = value[key];
        }
    });
    return Object.keys(result).length > 0 ? result as IRouteOverride : undefined;
};

/**
 * symbols of the routes: a base symbol per kind (flights, great circles), and what single flights or circles change on it
 *
 * @author deprojected
 * @since 13.12.2026
 */
export class RouteSymbolUtil {

    static readonly KINDS: TRouteKind[] = ['flight', 'circle'];

    static defaults(): TRouteStyles {
        return JSON.parse(JSON.stringify(DEFAULTS));
    }

    /**
     * the symbol a route is drawn with: the base symbol of its kind with what the flight or circle changes, in its color
     */
    static resolve(base: TRouteBase, override: IRouteOverride | undefined, color: number): IRouteSymbol {
        return { ...base, ...override, type: 'route', color };
    }

    /**
     * stored or imported base symbols, validated, missing or invalid values from the defaults
     */
    static sanitize(value: any): TRouteStyles {
        const styles = RouteSymbolUtil.defaults();
        RouteSymbolUtil.KINDS.forEach(kind => {
            styles[kind] = { ...styles[kind], ...pickValid(value?.[kind]) };
        });
        return styles;
    }

    /**
     * a stored override of a single route, only valid values kept, undefined if none is
     */
    static sanitizeOverride(value: any): IRouteOverride | undefined {
        return pickValid(value);
    }

    static load(): TRouteStyles {
        try {
            return RouteSymbolUtil.sanitize(JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? 'null'));
        } catch {
            return RouteSymbolUtil.defaults();
        }
    }

    /**
     * @returns false if the symbols could not be stored
     */
    static save(styles: TRouteStyles): boolean {
        try {
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify(styles));
            return true;
        } catch {
            return false;
        }
    }

}

/**
 * a stored override as a property to spread into a sanitized flight or circle, nothing if there is none
 */
export const withRouteSymbol = (value: any): { routeSymbol?: IRouteOverride } => {
    const routeSymbol = RouteSymbolUtil.sanitizeOverride(value);
    return routeSymbol ? { routeSymbol } : {};
};

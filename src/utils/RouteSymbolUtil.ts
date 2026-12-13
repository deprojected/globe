import { IRouteOverride, IRouteSymbol } from "../components/types/IRouteSymbol";

const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

const PROPS: Record<keyof IRouteOverride, (value: unknown) => boolean> = {
    opacity: value => isFiniteNumber(value) && value >= 0 && value <= 1,
    width: value => isFiniteNumber(value) && value >= 0.5,
    dashed: value => typeof value === 'boolean',
};

/**
 * the route symbols of flights, great circles and eclipses: a default every item starts from, and what a single item changes on it
 *
 * @author deprojected
 * @since 13.12.2026
 */
export class RouteSymbolUtil {

    /**
     * 3 px, nearly opaque (so a route keeps its color over a bright globe, every pixel is blended once, see LineStencilUtil), solid
     */
    static readonly DEFAULT: Omit<IRouteSymbol, 'color'> = { type: 'route', opacity: 0.95, width: 3, dashed: false };

    /**
     * the symbol a route is drawn with: the default with what the item changes, in the item's color
     */
    static resolve(override: IRouteOverride | undefined, color: number): IRouteSymbol {
        return { ...RouteSymbolUtil.DEFAULT, ...override, type: 'route', color };
    }

    /**
     * a stored override of a single route, only valid values kept, undefined if none is
     */
    static sanitizeOverride(value: any): IRouteOverride | undefined {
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
    }

}

/**
 * a stored override as a property to spread into a sanitized flight, circle or eclipse, nothing if there is none
 */
export const withRouteSymbol = (value: any): { routeSymbol?: IRouteOverride } => {
    const routeSymbol = RouteSymbolUtil.sanitizeOverride(value);
    return routeSymbol ? { routeSymbol } : {};
};

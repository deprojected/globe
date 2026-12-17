import { IRouteSymbol } from "../components/types/IRouteSymbol";

const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

const PROPS: Record<keyof Omit<IRouteSymbol, 'type'>, (value: unknown) => boolean> = {
    color: value => isFiniteNumber(value) && Number.isInteger(value) && value >= 0 && value <= 0xffffff,
    opacity: value => isFiniteNumber(value) && value >= 0 && value <= 1,
    width: value => isFiniteNumber(value) && value >= 0.5,
    dashed: value => typeof value === 'boolean',
};

/**
 * the route symbols of flights, great circles and eclipses, all items of a kind look the same (see ISymbology)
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
     * the default symbol in a color
     */
    static create(color: number): IRouteSymbol {
        return { ...RouteSymbolUtil.DEFAULT, color };
    }

    /**
     * a stored symbol, only valid values kept, the defaults for the rest
     */
    static sanitize(value: any, defaults: IRouteSymbol): IRouteSymbol {
        const result: Record<string, unknown> = { ...defaults };
        if (value && typeof value === 'object') {
            Object.entries(PROPS).forEach(([key, valid]) => {
                if (valid(value[key])) {
                    result[key] = value[key];
                }
            });
        }
        return { ...result, type: 'route' } as IRouteSymbol;
    }

}

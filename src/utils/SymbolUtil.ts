import { TFontStyle, TTextFont } from "./FontUtil";
import { IAreaLabelSymbol, ILineStroke, TSymbol } from "../components/types/IGeoJsonLayer";
import { TLabelSymbol } from "../components/types/ILabelSymbol";
import { IRouteSymbol } from "../components/types/IRouteSymbol";

/**
 * a symbol of a layer, or of a label
 */
export type TAnySymbol = TSymbol | TLabelSymbol | IRouteSymbol | IAreaLabelSymbol;
export type TAnySymbolType = TAnySymbol['type'];

/**
 * a property of a symbol, those of a fill's outline prefixed with "outline."
 */
export type TSymbolProp = 'color' | 'opacity' | 'size' | 'width' | 'dashed' | 'bandOpacity' | 'bandWidth' | 'outline.color' | 'outline.opacity' | 'outline.width' | 'outline.dashed'
    | 'haloColor' | 'haloOpacity' | 'haloWidth' | 'dotSize' | 'offset' | 'font' | 'fontStyle';

/**
 * what a single value (or a single label) changes on a base symbol: some of its properties, a fill's outline nested
 */
export type TAnyOverride = Partial<Record<Exclude<TSymbolProp, `outline.${string}`>, TSymbolValue>> & { outline?: Partial<ILineStroke> };

export type TSymbolValue = number | boolean | TTextFont | TFontStyle;

type TStrokeKey = keyof ILineStroke;

const toStrokeKey = (prop: TSymbolProp): TStrokeKey | undefined => prop.startsWith('outline.') ? prop.substring('outline.'.length) as TStrokeKey : undefined;

/**
 * reading and changing single properties of symbols and of the overrides of single values, i.e. for the symbol dialog
 *
 * @author deprojected
 * @since 13.12.2026
 */
export class SymbolUtil {

    /**
     * the properties of each symbol type, in the order they are edited
     */
    static readonly PROPS: Record<TAnySymbolType, TSymbolProp[]> = {
        point: ['color', 'opacity', 'size', 'bandOpacity', 'bandWidth'],
        line: ['color', 'opacity', 'width', 'dashed', 'bandOpacity', 'bandWidth'],
        fill: ['color', 'opacity', 'bandOpacity', 'bandWidth', 'outline.color', 'outline.opacity', 'outline.width', 'outline.dashed'],
        text: ['font', 'fontStyle', 'color', 'opacity', 'size', 'haloColor', 'haloOpacity', 'haloWidth'],
        leader: ['color', 'opacity', 'width', 'dashed', 'dotSize'],
        route: ['color', 'opacity', 'width', 'dashed'],
        areaText: ['font', 'fontStyle', 'color', 'opacity', 'size', 'offset'],
    };

    static get(symbol: TAnySymbol, prop: TSymbolProp): TSymbolValue | undefined {
        const strokeKey = toStrokeKey(prop);
        if (strokeKey) {
            return symbol.type === 'fill' ? symbol.outline[strokeKey] : undefined;
        }
        return (symbol as unknown as Record<string, TSymbolValue>)[prop];
    }

    /**
     * the symbol with one property changed, properties the symbol's type does not have are ignored
     */
    static set<S extends TAnySymbol>(symbol: S, prop: TSymbolProp, value: TSymbolValue): S {
        if (!SymbolUtil.PROPS[symbol.type].includes(prop)) {
            return symbol;
        }
        const strokeKey = toStrokeKey(prop);
        if (strokeKey && symbol.type === 'fill') {
            return { ...symbol, outline: { ...symbol.outline, [strokeKey]: value } };
        }
        return { ...symbol, [prop]: value };
    }

    /**
     * the value a single value's override sets, undefined if it takes it from the base symbol (or the scheme)
     */
    static getOverride(override: TAnyOverride | undefined, prop: TSymbolProp): TSymbolValue | undefined {
        const strokeKey = toStrokeKey(prop);
        if (strokeKey) {
            return override?.outline?.[strokeKey];
        }
        return (override as Record<string, unknown> | undefined)?.[prop] as TSymbolValue | undefined;
    }

    static setOverride<O extends TAnyOverride>(override: O | undefined, prop: TSymbolProp, value: TSymbolValue): O {
        const strokeKey = toStrokeKey(prop);
        if (strokeKey) {
            return { ...override, outline: { ...override?.outline, [strokeKey]: value } } as O;
        }
        return { ...override, [prop]: value } as O;
    }

    /**
     * the override without one property (which then comes from the base symbol again), undefined if nothing is left
     */
    static resetOverride<O extends TAnyOverride>(override: O | undefined, prop: TSymbolProp): O | undefined {
        if (!override) {
            return undefined;
        }
        const strokeKey = toStrokeKey(prop);
        let result: TAnyOverride;
        if (strokeKey) {
            const { [strokeKey]: _removed, ...outline } = override.outline ?? {};
            const { outline: _outline, ...rest } = override;
            result = Object.keys(outline).length > 0 ? { ...rest, outline } : rest;
        } else {
            const { [prop]: _removed, ...rest } = override as Record<string, unknown>;
            result = rest;
        }
        return Object.keys(result).length > 0 ? result as O : undefined;
    }

}

import { ILineStroke, ISymbolOverride, TSymbol, TSymbolType } from "../components/types/IGeoJsonLayer";

/**
 * a property of a symbol, those of a fill's outline prefixed with "outline."
 */
export type TSymbolProp = 'color' | 'opacity' | 'size' | 'width' | 'dashed' | 'bandOpacity' | 'bandWidth' | 'outline.color' | 'outline.opacity' | 'outline.width' | 'outline.dashed';

export type TSymbolValue = number | boolean;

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
    static readonly PROPS: Record<TSymbolType, TSymbolProp[]> = {
        point: ['color', 'opacity', 'size', 'bandOpacity', 'bandWidth'],
        line: ['color', 'opacity', 'width', 'dashed', 'bandOpacity', 'bandWidth'],
        fill: ['color', 'opacity', 'bandOpacity', 'bandWidth', 'outline.color', 'outline.opacity', 'outline.width', 'outline.dashed'],
    };

    static get(symbol: TSymbol, prop: TSymbolProp): TSymbolValue | undefined {
        const strokeKey = toStrokeKey(prop);
        if (strokeKey) {
            return symbol.type === 'fill' ? symbol.outline[strokeKey] : undefined;
        }
        return (symbol as unknown as Record<string, TSymbolValue>)[prop];
    }

    /**
     * the symbol with one property changed, properties the symbol's type does not have are ignored
     */
    static set(symbol: TSymbol, prop: TSymbolProp, value: TSymbolValue): TSymbol {
        if (!SymbolUtil.PROPS[symbol.type].includes(prop)) {
            return symbol;
        }
        const strokeKey = toStrokeKey(prop);
        if (strokeKey && symbol.type === 'fill') {
            return { ...symbol, outline: { ...symbol.outline, [strokeKey]: value } };
        }
        return { ...symbol, [prop]: value } as TSymbol;
    }

    /**
     * the value a single value's override sets, undefined if it takes it from the base symbol (or the scheme)
     */
    static getOverride(override: ISymbolOverride | undefined, prop: TSymbolProp): TSymbolValue | undefined {
        const strokeKey = toStrokeKey(prop);
        if (strokeKey) {
            return override?.outline?.[strokeKey];
        }
        return override?.[prop as Exclude<keyof ISymbolOverride, 'outline'>];
    }

    static setOverride(override: ISymbolOverride | undefined, prop: TSymbolProp, value: TSymbolValue): ISymbolOverride {
        const strokeKey = toStrokeKey(prop);
        if (strokeKey) {
            return { ...override, outline: { ...override?.outline, [strokeKey]: value } };
        }
        return { ...override, [prop]: value };
    }

    /**
     * the override without one property (which then comes from the base symbol again), undefined if nothing is left
     */
    static resetOverride(override: ISymbolOverride | undefined, prop: TSymbolProp): ISymbolOverride | undefined {
        if (!override) {
            return undefined;
        }
        const strokeKey = toStrokeKey(prop);
        let result: ISymbolOverride;
        if (strokeKey) {
            const { [strokeKey]: _removed, ...outline } = override.outline ?? {};
            const { outline: _outline, ...rest } = override;
            result = Object.keys(outline).length > 0 ? { ...rest, outline } : rest;
        } else {
            const { [prop as keyof ISymbolOverride]: _removed, ...rest } = override;
            result = rest;
        }
        return Object.keys(result).length > 0 ? result : undefined;
    }

}

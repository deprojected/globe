import { useState } from "react";
import { RouteSymbolUtil } from "../utils/RouteSymbolUtil";
import { SymbolUtil, TSymbolProp, TSymbolValue } from "../utils/SymbolUtil";
import { SymbolDialog, SymbolSwatch } from "./SymbolComponent";
import { IRouteOverride, TRouteBase } from "./types/IRouteSymbol";

export interface IRouteSymbolSwatchProps {
    /**
     * what the symbol belongs to, i.e. "flight routes" or "DAL40", the dialog's title starts with it
     */
    title: string;
    base: TRouteBase;
    /**
     * the color the base symbol is shown in (the color of a route is its flight's or circle's own)
     */
    previewColor: number;
    /**
     * what has the color, i.e. "flight", for the base symbol's color row
     */
    owner: string;
    /**
     * set for the symbol of a single route: it changes the base symbol, its color is the item's own
     */
    item?: {
        color: number;
        onColorChange: (color: number) => void;
        override?: IRouteOverride;
        onChange: (override: IRouteOverride | undefined) => void;
    };
    /**
     * set for the base symbol
     */
    onBaseChange?: (base: TRouteBase) => void;
}

/**
 * the route symbol of flights or great circles as a swatch opening its dialog, for the base symbol of the kind or for a single route
 *
 * @author deprojected
 * @since 13.12.2026
 */
function RouteSymbolSwatch(props: IRouteSymbolSwatchProps) {

    const { title, base, previewColor, owner, item, onBaseChange } = props;

    const [anchor, setAnchor] = useState<DOMRect>();

    const symbol = RouteSymbolUtil.resolve(base, item?.override, item ? item.color : previewColor);

    const change = (prop: TSymbolProp, value: TSymbolValue) => {
        if (item) {
            if (prop === 'color') {
                item.onColorChange(value as number);
            } else {
                item.onChange(SymbolUtil.setOverride(item.override, prop, value));
            }
        } else if (prop !== 'color') {
            // the color is not part of the base symbol
            const { color: _color, ...next } = SymbolUtil.set(symbol, prop, value);
            onBaseChange?.(next);
        }
    };

    return (
        <>
            <SymbolSwatch
                symbol={symbol}
                title={item ? `route of ${title}${item.override ? ' (sets its own properties)' : ''}` : `${title}, unless a ${owner} sets its own (the color is each ${owner}'s own)`}
                active={!!anchor}
                onClick={rect => setAnchor(prev => prev ? undefined : rect)}
            />
            {anchor ? (
                <SymbolDialog
                    anchor={anchor}
                    title={item ? `${title}: route` : title}
                    symbol={symbol}
                    colorNote={item ? undefined : `per ${owner}`}
                    value={item ? { override: item.override, noun: owner, onReset: prop => item.onChange(prop ? SymbolUtil.resetOverride(item.override, prop) : undefined) } : undefined}
                    onChange={change}
                    onClose={() => setAnchor(undefined)}
                />
            ) : null}
        </>
    );

}

export default RouteSymbolSwatch;

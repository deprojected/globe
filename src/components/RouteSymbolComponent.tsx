import { useState } from "react";
import { RouteSymbolUtil } from "../utils/RouteSymbolUtil";
import { SymbolUtil, TSymbolProp, TSymbolValue } from "../utils/SymbolUtil";
import { SymbolDialog, SymbolSwatch } from "./SymbolComponent";
import { IRouteOverride } from "./types/IRouteSymbol";

export interface IRouteSymbolSwatchProps {
    /**
     * what the route belongs to, i.e. "DAL40", the dialog's title starts with it
     */
    title: string;
    /**
     * the item's own color
     */
    color: number;
    onColorChange: (color: number) => void;
    /**
     * what the item changes on the default symbol (see RouteSymbolUtil.DEFAULT)
     */
    override?: IRouteOverride;
    onChange: (override: IRouteOverride | undefined) => void;
}

/**
 * the route symbol of a flight, great circle or eclipse as a swatch opening its dialog
 *
 * @author deprojected
 * @since 13.12.2026
 */
function RouteSymbolSwatch(props: IRouteSymbolSwatchProps) {

    const { title, color, onColorChange, override, onChange } = props;

    const [anchor, setAnchor] = useState<DOMRect>();

    const symbol = RouteSymbolUtil.resolve(override, color);

    const change = (prop: TSymbolProp, value: TSymbolValue) => {
        if (prop === 'color') {
            onColorChange(value as number);
        } else {
            onChange(SymbolUtil.setOverride(override, prop, value));
        }
    };

    return (
        <>
            <SymbolSwatch
                symbol={symbol}
                title={`route of ${title}`}
                active={!!anchor}
                onClick={rect => setAnchor(prev => prev ? undefined : rect)}
            />
            {anchor ? (
                <SymbolDialog
                    anchor={anchor}
                    title={`${title}: route`}
                    symbol={symbol}
                    onChange={change}
                    onClose={() => setAnchor(undefined)}
                />
            ) : null}
        </>
    );

}

export default RouteSymbolSwatch;

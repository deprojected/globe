import { useState } from "react";
import { SymbolUtil } from "../utils/SymbolUtil";
import { SymbolDialog, SymbolSwatch } from "./SymbolComponent";
import { IRouteSymbol } from "./types/IRouteSymbol";

export interface IRouteSymbolSwatchProps {
    /**
     * what the routes belong to, i.e. "flights", the dialog's title starts with it
     */
    title: string;
    symbol: IRouteSymbol;
    onChange: (symbol: IRouteSymbol) => void;
}

/**
 * the route symbol of the flights, great circles or eclipses as a swatch opening its dialog
 *
 * @author deprojected
 * @since 13.12.2026
 */
function RouteSymbolSwatch(props: IRouteSymbolSwatchProps) {

    const { title, symbol, onChange } = props;

    const [anchor, setAnchor] = useState<DOMRect>();

    return (
        <>
            <SymbolSwatch
                symbol={symbol}
                title={`line of the ${title}`}
                active={!!anchor}
                onClick={rect => setAnchor(prev => prev ? undefined : rect)}
            />
            {anchor ? (
                <SymbolDialog
                    anchor={anchor}
                    title={`${title}: line`}
                    symbol={symbol}
                    onChange={(prop, value) => onChange(SymbolUtil.set(symbol, prop, value))}
                    onClose={() => setAnchor(undefined)}
                />
            ) : null}
        </>
    );

}

export default RouteSymbolSwatch;

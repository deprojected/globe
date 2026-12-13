/**
 * the line of a flight's route, of a great circle or of an eclipse
 * the color is the item's own (it also marks a flight's marker and, if set so, the leader lines), so it is stored with the item, not with the symbol
 */
export interface IRouteSymbol {
    type: 'route';
    color: number;
    /**
     * 0..1
     */
    opacity: number;
    /**
     * in pixels, of a great circle the part between its ends (the rest of the circle is a third as wide), of an eclipse its center line or track (its other lines in proportion)
     */
    width: number;
    dashed: boolean;
}

/**
 * what a single flight, great circle or eclipse changes on the default symbol (see RouteSymbolUtil.DEFAULT)
 */
export type IRouteOverride = Partial<Omit<IRouteSymbol, 'type' | 'color'>>;

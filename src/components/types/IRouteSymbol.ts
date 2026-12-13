/**
 * the line of a flight's route or of a great circle
 * the color is the flight's or the circle's own (it also marks its marker and, if set so, its leader lines), so it is not part of the base symbol
 */
export interface IRouteSymbol {
    type: 'route';
    color: number;
    /**
     * 0..1
     */
    opacity: number;
    /**
     * in pixels, of a great circle the part between its ends (the rest of the circle is a third as wide)
     */
    width: number;
    dashed: boolean;
}

/**
 * what all routes of a kind share
 */
export type TRouteBase = Omit<IRouteSymbol, 'color'>;

/**
 * what a single flight or great circle changes on the base symbol of its kind
 */
export type IRouteOverride = Partial<Omit<IRouteSymbol, 'type' | 'color'>>;

export type TRouteKind = 'flight' | 'circle';

/**
 * the base symbols of the routes per kind
 */
export type TRouteStyles = Record<TRouteKind, TRouteBase>;

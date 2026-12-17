/**
 * the line of a flight's route, of a great circle or of an eclipse
 * all items of a kind look the same, their symbol is part of the style (see ISymbology)
 */
export interface IRouteSymbol {
    type: 'route';
    /**
     * also of a flight's marker and, if set so, of the leader lines
     */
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

/**
 * the text of a label: light text with a soft halo (a shadow), so it reads on the day and the night side
 * sizes are in output pixels (ScreenshotUtil.OUTPUT_DIM_Y high), like the frame info
 */
export interface ITextSymbol {
    type: 'text';
    color: number;
    /**
     * 0..1
     */
    opacity: number;
    /**
     * font size in output pixels
     */
    size: number;
    haloColor: number;
    /**
     * 0..1
     */
    haloOpacity: number;
    /**
     * blur of the halo in output pixels, 0 for none
     */
    haloWidth: number;
}

/**
 * the leader line from a label's anchor to its text, and the dot marking the anchor
 */
export interface ILeaderSymbol {
    type: 'leader';
    color: number;
    /**
     * 0..1, of the line and the dot
     */
    opacity: number;
    /**
     * in output pixels
     */
    width: number;
    dashed: boolean;
    /**
     * diameter of the dot at the anchor in output pixels, 0 for none
     */
    dotSize: number;
    /**
     * true: the line and the dot take the color of what the label belongs to (a flight's, an eclipse's, a great circle's color), color is not used then
     */
    colorFromOwner: boolean;
}

export type TLabelSymbol = ITextSymbol | ILeaderSymbol;

/**
 * what one label changes on the base symbols of its kind, everything left out comes from them
 */
export interface ILabelOverride {
    text?: Partial<Omit<ITextSymbol, 'type'>>;
    leader?: Partial<Omit<ILeaderSymbol, 'type' | 'colorFromOwner'>>;
}

/**
 * the kinds of labels, each with base symbols of its own
 */
export type TLabelKind = 'ground' | 'flight' | 'circle' | 'eclipse';

export interface ILabelSymbols {
    /**
     * the labels of the kind shown at all, each label can still be hidden on its own
     */
    visible: boolean;
    text: ITextSymbol;
    leader: ILeaderSymbol;
}

/**
 * the base symbols of every kind of label
 */
export type TLabelStyles = Record<TLabelKind, ILabelSymbols>;

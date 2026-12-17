import { TFontStyle, TTextFont } from "../../utils/FontUtil";

/**
 * the text of a label: light text with a soft halo (a shadow), so it reads on the day and the night side
 * sizes are in output pixels (ScreenshotUtil.OUTPUT_DIM_Y high), like the frame info
 */
export interface ITextSymbol {
    type: 'text';
    /**
     * the font of the frame info by default
     */
    font: TTextFont;
    /**
     * plain by default, italic, bold or both
     */
    fontStyle: TFontStyle;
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
 * what one label changes on the default symbols of its kind (see LabelSymbolUtil.defaults), everything left out comes from them
 */
export interface ILabelOverride {
    text?: Partial<Omit<ITextSymbol, 'type'>>;
    leader?: Partial<Omit<ILeaderSymbol, 'type'>>;
}

/**
 * the kinds of labels, the text is the same for all, the leader differs (a dot on the ground, the owner's color for flights and eclipses)
 */
export type TLabelKind = 'ground' | 'flight' | 'circle' | 'eclipse';

export interface ILabelSymbols {
    text: ITextSymbol;
    leader: ILeaderSymbol;
}

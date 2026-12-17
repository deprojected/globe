import { TGeoJsonLayerKind } from "../components/types/IGeoJsonLayer";
import { AreaLabelUtil } from "./AreaLabelUtil";
import { GroundNameUtil, INameText } from "./GroundNameUtil";
import { TFontStyle, toDefaultNameStyle, toFontFamily, toFontPrefix, TTextFont } from "./FontUtil";

/**
 * how the names of a kind of layer are written
 */
interface INameStyle {
    /**
     * the font without its family and style (the size)
     */
    font: string;
    /**
     * space after every letter, as a share of the font size
     */
    letterSpacing: number;
    /**
     * the lines of a name
     */
    toLines: (name: string) => string[];
}

const FONT_PX = GroundNameUtil.FONT_PX;
const PAD_PX = GroundNameUtil.PAD_PX;
const LINE_HEIGHT = 1.2;

/**
 * like on a printed globe: places as they are written, areas in spaced capitals (wrapped), the style (italic for waters by default) set per layer
 */
const STYLES: Record<TGeoJsonLayerKind, INameStyle> = {
    point: { font: `${FONT_PX}px`, letterSpacing: 0.03, toLines: name => [name.trim()] },
    line: { font: `${FONT_PX}px`, letterSpacing: 0.08, toLines: name => [name.trim()] },
    polygon: { font: `${FONT_PX}px`, letterSpacing: 0.18, toLines: name => AreaLabelUtil.toLines(name) },
};

/**
 * the css font of a kind of names in a font and style (see IAreaLabelSymbol.font and fontStyle)
 */
const toCssFont = (style: INameStyle, font: TTextFont, fontStyle: TFontStyle): string => `${toFontPrefix(fontStyle)}${style.font} ${toFontFamily(font)}`;

/**
 * width of a line of text in pixels (the spacing after the last letter left out), the letters measured one by one as they are drawn
 */
const measureLine = (context: CanvasRenderingContext2D, style: INameStyle, line: string): number => {
    let width = 0;
    for (const char of line) {
        width += context.measureText(char).width + style.letterSpacing * FONT_PX;
    }
    return Math.max(0, width - style.letterSpacing * FONT_PX);
};

let measureContext: CanvasRenderingContext2D | undefined;

/**
 * a name and where it is drawn in a texture, in pixels
 */
export interface INameDrawing {
    text: INameText;
    x: number;
    y: number;
}

/**
 * measuring and drawing the names on the ground into textures (see GroundNameUtil), in the style of their kind of layer
 *
 * @author deprojected
 * @since 14.12.2026
 */
export class GroundNameTextUtil {

    /**
     * the widest a name may be, in pixels, the width of the textures
     */
    static readonly TEXTURE_WIDTH = 4096;

    /**
     * the lines of a name and its block, undefined for an empty name or one too long for a texture
     */
    static measure(kind: TGeoJsonLayerKind, name: string, font: TTextFont = 'serif', fontStyle: TFontStyle = toDefaultNameStyle(kind)): INameText | undefined {
        const style = STYLES[kind];
        const lines = style.toLines(name).filter(line => line.length > 0);
        if (lines.length === 0) {
            return undefined;
        }
        measureContext ??= document.createElement('canvas').getContext('2d')!;
        measureContext.font = toCssFont(style, font, fontStyle);
        const w = Math.ceil(Math.max(...lines.map(line => measureLine(measureContext!, style, line)))) + PAD_PX * 2;
        if (w > GroundNameTextUtil.TEXTURE_WIDTH) {
            return undefined;
        }
        return { lines, w, h: Math.ceil(lines.length * LINE_HEIGHT * FONT_PX) + PAD_PX * 2 };
    }

    /**
     * where the names go in a texture: in rows, the tallest first, the rows no deeper than the given height (names below are left out)
     */
    static pack(texts: INameText[], maxHeight: number): INameDrawing[] {
        const sorted = [...texts].sort((a, b) => b.h - a.h || b.w - a.w);
        const drawings: INameDrawing[] = [];
        let x = 0;
        let y = 0;
        let rowHeight = 0;
        for (const text of sorted) {
            if (x + text.w > GroundNameTextUtil.TEXTURE_WIDTH) {
                x = 0;
                y += rowHeight;
                rowHeight = 0;
            }
            if (y + text.h > maxHeight) {
                break;
            }
            drawings.push({ text, x, y });
            x += text.w;
            rowHeight = Math.max(rowHeight, text.h);
        }
        return drawings;
    }

    /**
     * draw the names white into the canvas (a material colors them), sized to hold them all, every line centered in its block
     */
    static draw(canvas: HTMLCanvasElement, kind: TGeoJsonLayerKind, drawings: INameDrawing[], font: TTextFont = 'serif', fontStyle: TFontStyle = toDefaultNameStyle(kind)): void {
        const style = STYLES[kind];
        canvas.width = GroundNameTextUtil.TEXTURE_WIDTH;
        canvas.height = Math.max(1, ...drawings.map(({ text, y }) => y + text.h));
        const context = canvas.getContext('2d')!;
        context.clearRect(0, 0, canvas.width, canvas.height);
        context.font = toCssFont(style, font, fontStyle);
        context.fillStyle = '#ffffff';
        context.textBaseline = 'middle';
        for (const { text, x, y } of drawings) {
            const innerW = text.w - PAD_PX * 2;
            text.lines.forEach((line, row) => {
                let charX = x + PAD_PX + (innerW - measureLine(context, style, line)) / 2;
                const middle = y + PAD_PX + (row + 0.5) * LINE_HEIGHT * FONT_PX;
                for (const char of line) {
                    context.fillText(char, charX, middle);
                    charX += context.measureText(char).width + style.letterSpacing * FONT_PX;
                }
            });
        }
    }

}

import { FELL_FONT_FAMILY } from "./FontUtil";
import { HUD_MARGIN_X, HUD_MARGIN_Y, SIGNATURE, applyHudShadow } from "./HudStyle";
import { IMoonPhase, MOON_DISC_RADIUS, MoonPhaseUtil } from "./MoonPhaseUtil";

/**
 * what the cartouche says, the title and the caption as entered in the view panel (see FrameInfoUtil.toTitle)
 */
export interface ICartoucheText {
    title: string;
    /**
     * the date of a followed path, as yyyy-mm-dd, written after the caption
     */
    date?: string;
    caption?: string;
}

/**
 * brown ink on parchment, as the style vintage, the parchment as it looks on the lit globe
 */
const INK = '#3d2614';
const PAPER = '#cdb07a';
const PAPER_LIGHT = '#e0c892';
const PAPER_MOON = '#ead7a6';
/**
 * the earth's half and full shadow on the moon, the full one reddish
 */
const PENUMBRA_FILL = 'rgba(61, 38, 20, 0.28)';
const UMBRA_FILL = 'rgba(92, 28, 12, 0.6)';

/**
 * layout in layout units, for a frame with a shorter side of 800 (see CaptureFrameUtil.toLayout)
 */
const TITLE_FONT = `30px ${FELL_FONT_FAMILY}`;
const CAPTION_FONT = `italic 18px ${FELL_FONT_FAMILY}`;
const TIME_FONT = `18px ${FELL_FONT_FAMILY}`;
const SIGNATURE_FONT = `italic 17px ${FELL_FONT_FAMILY}`;
const TITLE_HEIGHT = 32;
const CAPTION_HEIGHT = 24;
const RULE_HEIGHT = 16;
const TIME_HEIGHT = 20;
/**
 * the text is not wider than this, longer titles take more lines, up to MAX_LINES
 */
const MAX_WIDTH = 330;
const MAX_LINES = 4;
/**
 * the longest date there is, the plate is made for it, so it keeps its size while the time runs
 */
const WIDEST_TIME = '00 September 0000, 00:00 UTC';

/**
 * from the text to the edge of the plate, more at the top, for the moon, and from there to the scrolls at the corners
 */
const PAD_X = 26;
const PAD_TOP = 36;
const PAD_BOTTOM = 20;
const SCROLL_REACH = 8;
/**
 * the hollow corners, and the scrolls in them
 */
const CORNER_RADIUS = 18;
const SCROLL_RADIUS = 11;
/**
 * the inner line, inside the edge of the plate
 */
const INSET = 5;
/**
 * the ring around the moon, on the upper edge
 */
const RING_RADIUS = 36;

/**
 * the paper's grain, a tile repeating without a seam
 */
const GRAIN_SIZE = 256;

const TAU = Math.PI * 2;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

let grain: HTMLCanvasElement | undefined;

/**
 * the frame info as a cartouche, the framed title of an old map, in place of the instruments: an engraved plate in the lower left corner with the title, the caption, the progress and the time, the moon in its phase as the crest
 * drawn for the style vintage, chosen by ILayerSettings.cartouche, by FrameInfoUtil.draw onto captured frames and onto the preview alike
 *
 * @author deprojected
 * @since 31.12.2026
 */
export class CartoucheUtil {

    /**
     * a date written out, i.e. 2026-08-12 as "12 August 2026"
     */
    static toLongDate(date: string): string {
        const [year, month, day] = date.split('-');
        return `${Number(day)} ${MONTHS[Number(month) - 1]} ${year}`;
    }

    /**
     * the line below the title: the caption and the date of a followed path
     */
    static toCaption(text: ICartoucheText | undefined): string {
        return [text?.caption, text?.date ? CartoucheUtil.toLongDate(text.date) : undefined].filter(Boolean).join(', ');
    }

    /**
     * a title in lines no wider than the given width, broken between words, a single longer word keeps a line of its own (it is narrowed when drawn)
     * what does not fit into maxLines is left out, the last line then ends in "…"
     */
    static toLines(title: string, toWidth: (text: string) => number, maxWidth: number, maxLines: number): string[] {
        const lines: string[] = [];
        title.split(/\s+/).filter(Boolean).forEach(word => {
            const joined = lines.length > 0 ? `${lines[lines.length - 1]} ${word}` : word;
            if (lines.length > 0 && toWidth(joined) <= maxWidth) {
                lines[lines.length - 1] = joined;
            } else {
                lines.push(word);
            }
        });
        if (lines.length <= maxLines) {
            return lines;
        }
        const shown = lines.slice(0, maxLines);
        let last = shown[maxLines - 1];
        while (last.includes(' ') && toWidth(`${last}…`) > maxWidth) {
            last = last.substring(0, last.lastIndexOf(' '));
        }
        shown[maxLines - 1] = `${last}…`;
        return shown;
    }

    /**
     * draw the cartouche and the signature onto a frame of the given size (in layout units)
     * @param date the date and the time shown, as yyyy-mm-dd and hh:mm (utc)
     * @param progress share of the animation 0..1, the line above the time is filled up to there, undefined outside of one
     */
    static draw(context: CanvasRenderingContext2D, text: ICartoucheText | undefined, { date, time }: { date: string, time: string }, instant: number, progress: number | undefined, credit: string | undefined, width: number, height: number): void {

        context.save();
        context.textBaseline = 'alphabetic';
        context.lineJoin = 'round';

        const toWidth = (font: string, value: string) => {
            context.font = font;
            return context.measureText(value).width;
        };
        const lines = CartoucheUtil.toLines(text?.title ?? '', line => toWidth(TITLE_FONT, line), MAX_WIDTH, MAX_LINES);
        const caption = CartoucheUtil.toCaption(text);
        const isTitled = lines.length > 0 || caption.length > 0;

        const textW = Math.min(MAX_WIDTH, Math.max(toWidth(TIME_FONT, WIDEST_TIME), toWidth(CAPTION_FONT, caption), ...lines.map(line => toWidth(TITLE_FONT, line))));
        const textH = lines.length * TITLE_HEIGHT + (caption ? CAPTION_HEIGHT : 0) + (isTitled ? RULE_HEIGHT : 0) + TIME_HEIGHT;
        const plateW = textW + PAD_X * 2;
        const plateH = textH + PAD_TOP + PAD_BOTTOM;
        const plateX = HUD_MARGIN_X + SCROLL_REACH;
        const plateY = height - HUD_MARGIN_Y - SCROLL_REACH - plateH;

        const centerX = plateX + plateW / 2;
        CartoucheUtil.drawPlate(context, plateX, plateY, plateW, plateH);
        CartoucheUtil.drawMoon(context, MoonPhaseUtil.toPhase(instant), centerX, plateY, MOON_DISC_RADIUS);

        context.fillStyle = INK;
        context.textAlign = 'center';
        let y = plateY + PAD_TOP;
        context.font = TITLE_FONT;
        lines.forEach(line => {
            context.fillText(line, centerX, y + 25, MAX_WIDTH);
            y += TITLE_HEIGHT;
        });
        if (caption) {
            context.font = CAPTION_FONT;
            context.fillText(caption, centerX, y + 17, MAX_WIDTH);
            y += CAPTION_HEIGHT;
        }
        if (isTitled) {
            CartoucheUtil.drawRule(context, plateX + PAD_X, y + 8, textW, progress);
            y += RULE_HEIGHT;
        }
        CartoucheUtil.drawTime(context, `${CartoucheUtil.toLongDate(date)}, ${time} UTC`, centerX, y + 18);

        // the signature in light ink, it may lie on the black around the globe as well as on the map
        applyHudShadow(context, 5);
        context.fillStyle = PAPER_LIGHT;
        context.globalAlpha = 0.8;
        context.font = SIGNATURE_FONT;
        context.textAlign = 'right';
        // clear of the cartouche, narrowed in an upright frame with a long credit
        context.fillText(credit ? `${SIGNATURE}, ${credit}` : SIGNATURE, width - HUD_MARGIN_X, height - HUD_MARGIN_Y, width - HUD_MARGIN_X * 2 - SCROLL_REACH * 2 - plateW);

        context.restore();

    }

    /**
     * the line between title and time, inked from the left up to the progress, a diamond at its end
     */
    private static drawRule(context: CanvasRenderingContext2D, x: number, y: number, width: number, progress: number | undefined): void {
        const toRule = (length: number) => {
            const rule = new Path2D();
            rule.moveTo(x, y);
            rule.lineTo(x + length, y);
            return rule;
        };
        CartoucheUtil.drawLine(context, toRule(width), 1, 0.55);
        if (progress === undefined) {
            return;
        }
        const length = width * Math.max(0, Math.min(1, progress));
        CartoucheUtil.drawLine(context, toRule(length), 2.8, 0.95);
        context.beginPath();
        context.moveTo(x + length - 5, y);
        context.lineTo(x + length, y - 5);
        context.lineTo(x + length + 5, y);
        context.lineTo(x + length, y + 5);
        context.closePath();
        context.fill();
    }

    /**
     * the time centered on x, each digit in the middle of a cell of the same width: the digits of the typeface are not equally wide, the line would tremble while the time runs
     */
    private static drawTime(context: CanvasRenderingContext2D, text: string, x: number, y: number): void {
        context.font = TIME_FONT;
        const digitW = Math.max(...[...'0123456789'].map(digit => context.measureText(digit).width));
        // the words in one piece, so their letters keep their kerning
        const parts = text.match(/\d|\D+/g) ?? [];
        const widths = parts.map(part => /\d/.test(part) ? digitW : context.measureText(part).width);
        let left = x - widths.reduce((sum, w) => sum + w, 0) / 2;
        parts.forEach((part, i) => {
            context.fillText(part, left + widths[i] / 2, y);
            left += widths[i];
        });
    }

    /**
     * the plate: hollow corners with a scroll in each, a double line, a ring for the moon on the upper edge
     */
    private static drawPlate(context: CanvasRenderingContext2D, x: number, y: number, width: number, height: number): void {
        [-1, 1].forEach(sideX => [-1, 1].forEach(sideY => {
            const scroll = CartoucheUtil.toSpiral(sideX < 0 ? x + 4 : x + width - 4, sideY < 0 ? y + 4 : y + height - 4, SCROLL_RADIUS, sideX < 0 ? 0 : Math.PI, sideX * sideY);
            CartoucheUtil.drawBand(context, scroll, 3.4);
        }));
        const centerX = x + width / 2;
        const plate = CartoucheUtil.toPlate(x, y, width, height);
        const ring = CartoucheUtil.toCircle(centerX, y, RING_RADIUS);
        // plate and ring as one: first the outlines of both, then the paper over what lies inside of the other
        CartoucheUtil.drawLine(context, plate, 3.6, 1);
        CartoucheUtil.drawLine(context, ring, 3.6, 1);
        CartoucheUtil.fillPaper(context, plate, PAPER);
        CartoucheUtil.drawLine(context, CartoucheUtil.toPlate(x + INSET, y + INSET, width - INSET * 2, height - INSET * 2), 0.9, 0.75);
        CartoucheUtil.fillPaper(context, ring, PAPER);
        CartoucheUtil.drawLine(context, CartoucheUtil.toCircle(centerX, y, RING_RADIUS - INSET), 0.9, 0.75);
    }

    /**
     * the moon as engraved: the lit part paper, the unlit part hatched, some seas, in a lunar eclipse the earth's shadow over it
     * always as seen from the north, waxing lit on the right
     */
    private static drawMoon(context: CanvasRenderingContext2D, moon: IMoonPhase, x: number, y: number, radius: number): void {

        context.save();
        context.translate(x, y);
        const disc = CartoucheUtil.toCircle(0, 0, radius);
        CartoucheUtil.fillPaper(context, disc, PAPER_MOON);
        [[-0.3, -0.35, 0.17], [0.3, -0.1, 0.12], [-0.1, 0.35, 0.2], [0.45, 0.42, 0.1], [0.1, -0.6, 0.09]].forEach(([seaX, seaY, seaRadius]) => {
            CartoucheUtil.drawLine(context, CartoucheUtil.toCircle(seaX * radius, seaY * radius, seaRadius * radius), 0.8, 0.35);
        });

        // the unlit part, the same shape as MoonPhaseUtil.drawDisc fills
        const { side, terminator } = MoonPhaseUtil.toLitShape(moon.phase, moon.fraction);
        const dark = new Path2D();
        dark.arc(0, 0, radius, -Math.PI / 2, Math.PI / 2, side > 0);
        dark.ellipse(0, 0, Math.abs(terminator) * radius, radius, 0, Math.PI / 2, -Math.PI / 2, terminator > 0);
        dark.closePath();
        const hatching = new Path2D();
        for (let row = -radius; row < radius; row += 2.6) {
            hatching.moveTo(-radius, row + 2);
            hatching.lineTo(radius, row - 2);
        }
        context.save();
        context.clip(dark);
        context.fillStyle = 'rgba(61, 38, 20, 0.5)';
        context.fill(dark);
        CartoucheUtil.drawLine(context, hatching, 1, 0.75);
        context.restore();
        CartoucheUtil.drawLine(context, dark, 0.9, 0.8);

        if (moon.shadow) {
            const { x: shadowX, y: shadowY, umbra, penumbra } = moon.shadow;
            context.save();
            context.clip(disc);
            context.fillStyle = PENUMBRA_FILL;
            context.fill(CartoucheUtil.toCircle(shadowX * radius, shadowY * radius, penumbra * radius));
            const full = CartoucheUtil.toCircle(shadowX * radius, shadowY * radius, umbra * radius);
            context.fillStyle = UMBRA_FILL;
            context.fill(full);
            CartoucheUtil.drawLine(context, full, 1, 0.8);
            context.restore();
        }

        CartoucheUtil.drawLine(context, disc, 1.6, 1);
        context.restore();

    }

    private static drawLine(context: CanvasRenderingContext2D, path: Path2D, width: number, alpha: number): void {
        context.save();
        context.globalAlpha = alpha;
        context.strokeStyle = INK;
        context.lineWidth = width;
        context.stroke(path);
        context.restore();
    }

    /**
     * a band along a path, light with ink on both edges and fine strokes across
     */
    private static drawBand(context: CanvasRenderingContext2D, path: Path2D, width: number): void {
        context.save();
        context.lineCap = 'round';
        context.strokeStyle = INK;
        context.lineWidth = width + 2.6;
        context.stroke(path);
        context.strokeStyle = PAPER_LIGHT;
        context.lineWidth = width;
        context.stroke(path);
        context.lineCap = 'butt';
        context.setLineDash([0.8, 3.6]);
        context.strokeStyle = INK;
        context.globalAlpha = 0.32;
        context.stroke(path);
        context.restore();
    }

    private static fillPaper(context: CanvasRenderingContext2D, path: Path2D, color: string): void {
        context.save();
        context.fillStyle = color;
        context.fill(path);
        grain ??= CartoucheUtil.createGrain();
        const pattern = context.createPattern(grain, 'repeat');
        if (pattern) {
            context.fillStyle = pattern;
            context.fill(path);
        }
        context.restore();
    }

    private static toCircle(x: number, y: number, radius: number): Path2D {
        const circle = new Path2D();
        circle.arc(x, y, radius, 0, TAU);
        return circle;
    }

    /**
     * a rectangle with a quarter circle cut out of each corner
     */
    private static toPlate(x: number, y: number, width: number, height: number): Path2D {
        const r = CORNER_RADIUS;
        const plate = new Path2D();
        plate.moveTo(x + r, y);
        plate.lineTo(x + width - r, y);
        plate.arc(x + width, y, r, Math.PI, Math.PI / 2, true);
        plate.lineTo(x + width, y + height - r);
        plate.arc(x + width, y + height, r, -Math.PI / 2, Math.PI, true);
        plate.lineTo(x + r, y + height);
        plate.arc(x, y + height, r, 0, -Math.PI / 2, true);
        plate.lineTo(x, y + r);
        plate.arc(x, y, r, Math.PI / 2, 0, true);
        plate.closePath();
        return plate;
    }

    /**
     * a scroll, from its outer end inwards
     * @param direction 1 clockwise, -1 anticlockwise
     */
    private static toSpiral(x: number, y: number, radius: number, startAngle: number, direction: number): Path2D {
        const steps = 60;
        const turns = 1.3;
        const spiral = new Path2D();
        for (let i = 0; i <= steps; i++) {
            const share = i / steps;
            const angle = startAngle + direction * share * turns * TAU;
            const r = radius * (1 - share * 0.82);
            spiral.lineTo(x + Math.cos(angle) * r, y + Math.sin(angle) * r);
        }
        return spiral;
    }

    /**
     * the grain of the paper, blotches and fine specks, darker and lighter, the same every time
     */
    private static createGrain(): HTMLCanvasElement {
        const canvas = document.createElement('canvas');
        canvas.width = GRAIN_SIZE;
        canvas.height = GRAIN_SIZE;
        const context = canvas.getContext('2d')!;
        // minimal standard generator, repeatable
        let seed = 7;
        const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
        [{ count: 90, size: 46, alpha: 0.05 }, { count: 260, size: 16, alpha: 0.045 }, { count: 9000, size: 1.3, alpha: 0.07 }].forEach(({ count, size, alpha }) => {
            for (let i = 0; i < count; i++) {
                context.fillStyle = random() < 0.6 ? `rgba(80, 45, 15, ${alpha})` : `rgba(255, 240, 200, ${alpha})`;
                const x = random() * GRAIN_SIZE;
                const y = random() * GRAIN_SIZE;
                const radius = size * (0.4 + random() * 0.6);
                // again on the other side where it reaches over an edge, so the tile has no seam
                [-GRAIN_SIZE, 0, GRAIN_SIZE].forEach(dx => [-GRAIN_SIZE, 0, GRAIN_SIZE].forEach(dy => {
                    if (x + dx + radius > 0 && x + dx - radius < GRAIN_SIZE && y + dy + radius > 0 && y + dy - radius < GRAIN_SIZE) {
                        context.beginPath();
                        context.arc(x + dx, y + dy, radius, 0, TAU);
                        context.fill();
                    }
                }));
            }
        });
        return canvas;
    }

}

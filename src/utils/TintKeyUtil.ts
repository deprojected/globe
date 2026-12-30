import { IGroundPlace } from "../components/types/IGroundPrint";
import { IGroundPrintLook } from "../components/types/ISymbology";
import { GroundPrintUtil, IGroundPrintLayout, TGroundPrintContext } from "./GroundPrintUtil";
import { HypsometricUtil } from "./HypsometricUtil";

/**
 * the layout of the key, as shares of its length from its foot to its top: the width of the boxes, the space between two of them, the line around each (10 km at the first length, as that of the scale bar at its default length), the size of the numbers, their space to the boxes and the room around it all
 */
const BOX_WIDTH = 0.11;
const BOX_GAP = 0.012;
const OUTLINE_WIDTH = 1 / 150;
const FONT_SIZE = 0.07;
const FONT_GAP = 0.022;
const MARGIN = 0.01;
/**
 * the height of a digit, as a share of the font size
 */
const DIGIT_HEIGHT = 0.68;

/**
 * the key of the hypsometric tints on the ground (see HypsometricUtil, GroundPrintComponent): a column of boxes, the deepest class at the foot (south), a small gap between them, the elevation where two classes meet written beside the gap
 *
 * @author deprojected
 * @since 30.12.2026
 */
export class TintKeyUtil {

    static readonly STORAGE_KEY = 'globe.tintKey.v1';

    static readonly LENGTHS_KM = [1500, 1600, 1700, 1800, 1900, 2000, 2100, 2200, 2300, 2400, 2500];

    /**
     * between the scale bar's default place and south america, east of the graticule's labels at 90° west
     */
    static readonly DEFAULT: IGroundPlace = { lon: -82, lat: -32 };

    static readonly DEFAULT_LOOK: IGroundPrintLook = { shown: true, color: 0xffffff, opacity: 0.9, km: 1500 };

    /**
     * around the top right corner of the topmost box
     */
    static readonly LAYOUT: IGroundPrintLayout = { west: MARGIN + BOX_WIDTH, east: 0.26, above: MARGIN + BOX_GAP / 2, below: 1 - BOX_GAP / 2 + MARGIN, upright: true };

    static readonly ANCHOR = 'the top right corner of its topmost box';

    static readonly TEXTURE_WIDTH = 768;

    /**
     * its colors are to be told apart, the yellow and the light brown hardly could be with it
     */
    static readonly TONE_MAPPED = false;

    /**
     * the elevations where two classes meet and where, as a share of the length from the foot up
     */
    static toLabels(): { text: string, at: number }[] {
        const { CLASSES } = HypsometricUtil;
        return CLASSES.slice(1).map(({ from }, index) => ({
            text: `${from < 0 ? '−' : ''}${Math.abs(from)}${index === CLASSES.length - 2 ? ' m' : ''}`,
            at: (index + 1) / CLASSES.length,
        }));
    }

    /**
     * the boxes in the colors of the classes, lines and numbers in the color given
     */
    static draw(context: TGroundPrintContext, _km: number, fontFamily: string, color = '#ffffff'): void {
        const { width, height } = GroundPrintUtil.toTextureSize(TintKeyUtil);
        const { CLASSES } = HypsometricUtil;
        const { west, east } = TintKeyUtil.LAYOUT;
        const length = width / (west + east);
        const left = MARGIN * length;
        const foot = height - MARGIN * length;
        const pitch = length / CLASSES.length;
        const line = OUTLINE_WIDTH * length;
        context.clearRect(0, 0, width, height);
        context.strokeStyle = color;
        context.lineWidth = line;
        CLASSES.forEach((tint, index) => {
            const box = [left + line / 2, foot - (index + 1) * pitch + BOX_GAP / 2 * length + line / 2, BOX_WIDTH * length - line, pitch - BOX_GAP * length - line] as const;
            context.fillStyle = `#${tint.color.toString(16).padStart(6, '0')}`;
            context.fillRect(...box);
            // without a line the blues would vanish in the sea they stand for
            context.strokeRect(...box);
        });
        context.fillStyle = color;
        context.font = `${Math.round(FONT_SIZE * length)}px ${fontFamily}`;
        context.textAlign = 'left';
        context.textBaseline = 'alphabetic';
        TintKeyUtil.toLabels().forEach(({ text, at }) => context.fillText(text, left + (BOX_WIDTH + FONT_GAP) * length, foot + (DIGIT_HEIGHT / 2 * FONT_SIZE - at) * length));
    }

}

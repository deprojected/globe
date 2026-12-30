import { IGroundPlace } from "../components/types/IGroundPrint";
import { IGroundPrintLook } from "../components/types/ISymbology";
import { GroundPrintUtil, IGroundPrintLayout, TGroundPrintContext } from "./GroundPrintUtil";

/**
 * the layout of the bar, as shares of its length: the room beside it (for half of the labels at its ends), above and below the middle of the bar, the bar's height, the size of the numbers and their space to the bar
 */
const MARGIN_X = 0.19;
const ABOVE = 0.13;
const BELOW = 0.025;
const BAR_HEIGHT = 0.03;
const FONT_SIZE = 0.09;
const FONT_GAP = 0.022;
const OUTLINE_WIDTH = 0.005;

/**
 * the scale bar on the ground (see GroundPrintComponent): its length is measured along the parallel through its middle, so it is true at any latitude
 *
 * @author deprojected
 * @since 30.12.2026
 */
export class ScaleBarUtil {

    static readonly STORAGE_KEY = 'globe.scaleBar.v1';

    /**
     * the lengths to choose from
     */
    static readonly LENGTHS_KM = [1000, 1500, 2000, 2500, 3000];

    /**
     * in the empty south pacific, where printed globes have it, beside the ships and creatures (see CreatureUtil)
     */
    static readonly DEFAULT: IGroundPlace = { lon: -121.6, lat: -39.8 };

    /**
     * white as print on the dark globe
     */
    static readonly DEFAULT_LOOK: IGroundPrintLook = { shown: true, color: 0xffffff, opacity: 0.7, km: 2000 };

    static readonly LAYOUT: IGroundPrintLayout = { west: 0.5 + MARGIN_X, east: 0.5 + MARGIN_X, above: ABOVE, below: BELOW };

    static readonly ANCHOR = 'its middle';

    static readonly TEXTURE_WIDTH = 2048;

    static readonly TONE_MAPPED = true;

    /**
     * the pieces a length is divided into, each a round length too: 500 km, 250 km for the shortest
     */
    static toSegments(km: number): number {
        return km > 1000 ? km / 500 : 4;
    }

    /**
     * the numbers above the bar and where, as a share of its length: at its ends and, where a piece ends there, in its middle, few and large, so they are readable with the whole globe in view
     */
    static toLabels(km: number): { text: string, at: number }[] {
        const middle = ScaleBarUtil.toSegments(km) % 2 === 0 ? [{ text: `${km / 2}`, at: 0.5 }] : [];
        return [{ text: '0', at: 0 }, ...middle, { text: `${km} km`, at: 1 }];
    }

    /**
     * draw the bar: the outline, every other piece filled, the numbers above
     */
    static draw(context: TGroundPrintContext, km: number, fontFamily: string, color = '#ffffff'): void {
        const { width, height } = GroundPrintUtil.toTextureSize(ScaleBarUtil);
        const length = width / (1 + 2 * MARGIN_X);
        const left = MARGIN_X * length;
        const top = (ABOVE - BAR_HEIGHT / 2) * length;
        const segments = ScaleBarUtil.toSegments(km);
        context.clearRect(0, 0, width, height);
        context.fillStyle = color;
        context.strokeStyle = color;
        for (let i = 0; i < segments; i += 2) {
            context.fillRect(left + i * length / segments, top, length / segments, BAR_HEIGHT * length);
        }
        // inside of the bar's length, so the outline does not make it longer
        const line = OUTLINE_WIDTH * length;
        context.lineWidth = line;
        context.strokeRect(left + line / 2, top + line / 2, length - line, BAR_HEIGHT * length - line);
        context.font = `${Math.round(FONT_SIZE * length)}px ${fontFamily}`;
        context.textAlign = 'center';
        context.textBaseline = 'alphabetic';
        ScaleBarUtil.toLabels(km).forEach(({ text, at }) => context.fillText(text, left + at * length, top - FONT_GAP * length));
    }

}

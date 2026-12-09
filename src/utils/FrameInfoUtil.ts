import { FONT_FAMILY } from "./FontUtil";

/**
 * information about a frame, drawn onto captured frames (and onto the capture preview)
 */
export interface IFrameInfo {
    /**
     * simulated instant in milliseconds (utc)
     */
    instant: number;
    /**
     * flight number, set when the current key was generated from a flight
     */
    flight?: string;
    /**
     * draw the moon's phase in the top right corner (see MoonPhaseUtil)
     */
    moon?: boolean;
}

/**
 * layout in output pixels (ScreenshotUtil.OUTPUT_DIM_X x OUTPUT_DIM_Y)
 */
const FONT_SIZE = 22;
/**
 * color of the frame info texts
 */
export const FRAME_INFO_COLOR = 'rgb(230, 230, 230)';
const MARGIN_X = 28;
const MARGIN_Y = 28;

/**
 * signature in the bottom right corner
 */
const SIGNATURE = '@deprojected';
export const SIGNATURE_ALPHA = 0.5;

/**
 * drawing of frame information
 * the same function draws onto exported frames and onto the preview in the ui, so the preview matches the output exactly
 *
 * @author deprojected
 * @since 05.12.2026
 */
export class FrameInfoUtil {

    /**
     * timestamp first, so it always starts at the bottom left corner, followed by the flight number if there is one
     */
    static toText(info: IFrameInfo): string {
        const timestamp = new Date(info.instant).toISOString().substring(0, 16).replace('T', ' ') + ' UTC';
        return info.flight ? `${timestamp} - ${info.flight}` : timestamp;
    }

    /**
     * draw the information along the bottom of an output of the given size (in output pixels, scale the context for other sizes)
     * timestamp and flight bottom left, signature bottom right
     */
    static draw(context: CanvasRenderingContext2D, info: IFrameInfo, width: number, height: number): void {

        const y = height - MARGIN_Y;

        context.save();
        context.font = `${FONT_SIZE}px ${FONT_FAMILY}`;
        context.textBaseline = 'alphabetic';
        context.fillStyle = FRAME_INFO_COLOR;
        // a soft shadow keeps the text readable on bright (day side) and dark (night side) backgrounds
        context.shadowColor = 'rgba(0, 0, 0, 0.8)';
        context.shadowBlur = 4;

        context.globalAlpha = 0.9;
        context.textAlign = 'left';
        context.fillText(FrameInfoUtil.toText(info), MARGIN_X, y);

        context.globalAlpha = SIGNATURE_ALPHA;
        context.textAlign = 'right';
        context.fillText(SIGNATURE, width - MARGIN_X, y);

        context.restore();

    }

}

import SunCalc from 'suncalc';
import { FONT_FAMILY } from "./FontUtil";
import { FRAME_INFO_COLOR, SIGNATURE_ALPHA } from "./FrameInfoUtil";

/**
 * the moon's phase at an instant
 */
export interface IMoonPhase {
    /**
     * 0 new moon, 0.25 first quarter, 0.5 full moon, 0.75 last quarter
     */
    phase: number;
    /**
     * illuminated fraction of the disc, 0..1
     */
    fraction: number;
    /**
     * i.e. "waxing gibbous"
     */
    name: string;
}

/**
 * length of a lunation in days
 */
const SYNODIC_MONTH_DAYS = 29.530588;
/**
 * new moon, the quarters and full moon are named so within this many days of the exact moment
 */
const PRINCIPAL_PHASE_DAYS = 1;

/**
 * layout in output pixels (ScreenshotUtil.OUTPUT_DIM_X x OUTPUT_DIM_Y), margins as the frame info
 */
const RADIUS = 26;
const MARGIN_X = 28;
const MARGIN_Y = 28;
const FONT_SIZE = 16;
const TEXT_GAP = 8;
const LINE_WIDTH = 1.5;
/**
 * opacity of the disc's lines and of its lit part
 */
const DISC_LINE_ALPHA = 0.7;
const DISC_FILL_ALPHA = 0.25;
/**
 * opacity of the outline of the unlit part of the disc
 */
const DARK_LINE_ALPHA = 0.3;
/**
 * room kept free at the bottom right for the signature of the frame info (its font size and a gap)
 */
const SIGNATURE_SPACE = 22 + 12;

/**
 * a linear graphic of the moon's phase: the disc's outline and its lit part, with the phase name in the top right corner
 * the disc follows the polar angle of the view: looking from above (polar 0°, the northern sky) it sits at the top, below the name, as seen from the north (waxing lit on the right),
 * towards a view from below (polar 180°, the southern sky) it slides down the right border and the disc turns clockwise with the polar angle,
 * so it is lit from below in between (the moon near the equator) and on the left at the bottom (as seen from the south)
 * the same function draws onto exported frames and onto the overlay in the ui, so the overlay matches the output exactly
 *
 * @author deprojected
 * @since 09.12.2026
 */
export class MoonPhaseUtil {

    static toPhase(instant: number): IMoonPhase {
        const { phase, fraction } = SunCalc.getMoonIllumination(new Date(instant));
        return { phase, fraction, name: MoonPhaseUtil.toName(phase) };
    }

    static toName(phase: number): string {
        const days = phase * SYNODIC_MONTH_DAYS;
        const near = (target: number) => Math.abs(days - target * SYNODIC_MONTH_DAYS) <= PRINCIPAL_PHASE_DAYS;
        if (near(0) || near(1)) {
            return 'new moon';
        }
        if (near(0.25)) {
            return 'first quarter';
        }
        if (near(0.5)) {
            return 'full moon';
        }
        if (near(0.75)) {
            return 'last quarter';
        }
        if (phase < 0.25) {
            return 'waxing crescent';
        }
        if (phase < 0.5) {
            return 'waxing gibbous';
        }
        if (phase < 0.75) {
            return 'waning gibbous';
        }
        return 'waning crescent';
    }

    /**
     * the shape of the lit part of the disc (y down): the limb on the lit side, closed by the terminator
     * the terminator is half an ellipse as high as the disc, its signed half width relative to the radius is 1 - 2 * fraction (cos(2 * PI * phase) with SunCalc's phase),
     * on the lit limb at new moon (nothing lit), a straight line at the quarters and on the opposite limb at full moon
     * @returns side 1 for the right (waxing) or -1 for the left (waning), terminator the x of the terminator's middle relative to the radius, the same sign as side where less than half is lit
     */
    static toLitShape(phase: number): { side: number, terminator: number } {
        const side = phase < 0.5 ? 1 : -1;
        return { side, terminator: side * Math.cos(phase * Math.PI * 2) };
    }

    /**
     * the polar angle of a view (0 looking down from above, PI looking up from below) from the direction the camera looks in, in radians
     * the same angle as the view panel shows (see KeyframeUtil.toOrbit)
     */
    static toPolar(direction: { x: number, y: number, z: number }): number {
        const length = Math.hypot(direction.x, direction.y, direction.z) || 1;
        return Math.acos(Math.max(-1, Math.min(1, -direction.y / length)));
    }

    /**
     * center of the disc for the given polar angle (radians), along the right border of an output of the given size
     */
    static toCenter(polar: number, width: number, height: number): { x: number, y: number } {
        // below the label, which stays in the top right corner, and clear of the signature in the bottom right corner
        const top = MARGIN_Y + FONT_SIZE + TEXT_GAP + RADIUS;
        const bottom = height - MARGIN_Y - SIGNATURE_SPACE - RADIUS;
        const share = Math.max(0, Math.min(1, polar / Math.PI));
        return { x: width - MARGIN_X - RADIUS, y: top + (bottom - top) * share };
    }

    /**
     * draw the graphic along the right border of an output of the given size (in output pixels, scale the context for other sizes)
     * @param polar polar angle of the view in radians (see toPolar)
     */
    static draw(context: CanvasRenderingContext2D, instant: number, width: number, height: number, polar: number): void {

        const { phase, fraction, name } = MoonPhaseUtil.toPhase(instant);
        const { x: cx, y: cy } = MoonPhaseUtil.toCenter(polar, width, height);

        context.save();
        // a soft shadow keeps the lines readable on bright (day side) and dark (night side) backgrounds, as the frame info
        context.shadowColor = 'rgba(0, 0, 0, 0.8)';
        context.shadowBlur = 4;
        context.strokeStyle = FRAME_INFO_COLOR;
        context.fillStyle = FRAME_INFO_COLOR;
        context.lineWidth = LINE_WIDTH;
        context.lineJoin = 'round';

        // the disc turns clockwise on screen (y down) by the polar angle, around its center
        context.save();
        context.translate(cx, cy);
        context.rotate(polar);

        // the lit part, filled lightly and outlined, its terminator then shows as a line across the disc
        // canvas angles grow clockwise (y down): from the top (-PI / 2) to the bottom (PI / 2) through the right side (0) is clockwise
        const { side, terminator } = MoonPhaseUtil.toLitShape(phase);
        context.beginPath();
        context.arc(0, 0, RADIUS, -Math.PI / 2, Math.PI / 2, side < 0);
        // back up from the bottom to the top, through the terminator's middle, on the right side (anticlockwise) where it is positive
        context.ellipse(0, 0, Math.abs(terminator) * RADIUS, RADIUS, 0, Math.PI / 2, -Math.PI / 2, terminator > 0);
        context.closePath();
        context.globalAlpha = DISC_FILL_ALPHA;
        context.fill();
        context.globalAlpha = DISC_LINE_ALPHA;
        context.stroke();

        // the limb on the dark side, fainter, so the unlit part of the disc only just shows
        context.beginPath();
        context.arc(0, 0, RADIUS, -Math.PI / 2, Math.PI / 2, side > 0);
        context.globalAlpha = DARK_LINE_ALPHA;
        context.stroke();
        context.restore();

        // the label stays in the top right corner, in the gray of the signature
        context.globalAlpha = SIGNATURE_ALPHA;
        context.font = `${FONT_SIZE}px ${FONT_FAMILY}`;
        context.textAlign = 'right';
        context.textBaseline = 'top';
        context.fillText(`${name} ${Math.round(fraction * 100)}%`, width - MARGIN_X, MARGIN_Y);

        context.restore();

    }

}

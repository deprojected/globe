import { HUD_FONT_FAMILY } from "./FontUtil";
import { HUD_ALPHA, HUD_COLOR, HUD_DIM_ALPHA, HUD_MARGIN_X, HUD_MARGIN_Y, HUD_SCALE_LINE_Y, SIGNATURE, applyHudShadow, setLetterSpacing } from "./HudStyle";
import { MOON_DISC_RADIUS, MoonPhaseUtil } from "./MoonPhaseUtil";

/**
 * information about a frame, drawn onto captured frames (and onto the capture preview)
 */
export interface IFrameInfo {
    /**
     * simulated instant in milliseconds (utc)
     */
    instant: number;
    /**
     * how much the surface of the earth is bent, 0° flat .. 180° globe
     */
    degS: number;
    /**
     * the title entered in the capture panel, nothing is shown in the top left corner while it is empty
     */
    title?: string;
    /**
     * the subtitle entered in the capture panel, drawn below the title (adding keys from follow sets it to "follow"), nothing while it is empty
     */
    subtitle?: string;
    /**
     * name of the path the current key follows (a flight number, a great circle or an eclipse), set when the current key was generated from one
     */
    flight?: string;
    /**
     * date of the followed path (a flight's departure, an eclipse's greatest moment) in milliseconds (utc), shown after its name like the date at the bottom
     */
    pathDate?: number;
    /**
     * share of the animation at this frame, 0 at the first frame .. 1 at the last, while rendering or previewing keys, shown as a progress bar under the title
     */
    progress?: number;
}

/**
 * the camera's angles, as the view panel shows them (see KeyframeUtil.toOrbit), in radians
 */
export interface IFrameView {
    /**
     * 0 looking down from above .. PI looking up from below
     */
    polar: number;
    /**
     * -PI .. PI
     */
    azimuth: number;
}

/**
 * layout in output pixels (ScreenshotUtil.OUTPUT_DIM_X x OUTPUT_DIM_Y)
 */
const MARGIN_X = HUD_MARGIN_X;
const MARGIN_Y = HUD_MARGIN_Y;
const TITLE_FONT_SIZE = 30;
const CAPTION_FONT_SIZE = 13;
const SCALE_FONT_SIZE = 12;
const VALUE_FONT_SIZE = 15;
const DATE_FONT_SIZE = 20;
const TIME_FONT_SIZE = 34;
const ZONE_FONT_SIZE = 18;
const LINE_WIDTH = 1.5;
const TICK_WIDTH = 1;

/**
 * the title's baseline below the top margin, relative to its font size (about the ascent of capitals), and the space between a followed path's name and its date
 */
const TITLE_ASCENT = 0.8;
/**
 * a name ending in a date, i.e. "total solar eclipse 2026-08-12"
 */
const TRAILING_DATE = /^(.*\S)\s+(\d{4}-\d{2}-\d{2})$/;
const TITLE_DATE_GAP = 14;

/**
 * the progress bar below the title, at least this long (or as wide as the title)
 */
const PROGRESS_MIN_WIDTH = 160;

/**
 * the compass tape in the top right: degrees shown to either side of the current azimuth, pixels per degree, minor and labelled ticks
 */
const TAPE_HALF_RANGE = 45;
const TAPE_PX_PER_DEG = 4;
const TAPE_MINOR = 5;
/**
 * the tape sits in the top right, its right end this far left of the polar scale, the two scales meet in the corner
 */
const TAPE_GAP = 30;
const TAPE_MAJOR = 15;

/**
 * the polar scale along the moon's track (see MoonPhaseUtil.toTrack): space to the disc, minor and labelled ticks
 */
const POLAR_GAP = 16;
const POLAR_MINOR = 10;
const POLAR_MAJOR = 30;

/**
 * the curvature gauge: a profile of the surface, a straight line when flat, a full circle when a globe, always this long
 * the full circle is as large as the moon's disc (see MoonPhaseUtil)
 */
const CURVE_LENGTH = 2 * Math.PI * MOON_DISC_RADIUS;

/**
 * background of the readouts' boxes, darkening the scene behind the values
 */
const READOUT_FILL = 'rgba(0, 0, 0, 0.10)';

/**
 * the curvature gauge's subtitle says FLAT below this curvature, GLOBE from here on
 */
export const GLOBE_MIN_DEG_S = 90;

const RAD_TO_DEG = 180 / Math.PI;

/**
 * an angle with one decimal and a fixed number of digits, i.e. "062.5°", or signed "+034.2°" / "-120.0°"
 */
const formatAngle = (degrees: number, signed: boolean): string => {
    const rounded = Math.round(degrees * 10) / 10;
    const digits = Math.abs(rounded).toFixed(1).padStart(5, '0');
    return signed ? `${rounded < 0 ? '-' : '+'}${digits}°` : `${digits}°`;
};

/**
 * the frame info: title, instruments for the view (azimuth, polar angle, curvature), time, signature and the moon's phase, in a technical font
 * the same function draws onto exported frames and onto the preview in the ui, so the preview matches the output exactly
 *
 * @author deprojected
 * @since 05.12.2026
 */
export class FrameInfoUtil {

    /**
     * the title and the subtitle (the caption below the title) entered in the capture panel, undefined while both are empty (nothing is drawn in the top left corner then)
     * while a path is followed its date follows the title
     */
    static toTitle(info: IFrameInfo): { title: string, date?: string, caption?: string } | undefined {
        const source = info.title?.trim() ?? '';
        const caption = info.subtitle?.trim() || undefined;
        if (!source && !caption) {
            return undefined;
        }
        // a date at the end of the name (an eclipse's, i.e. "total solar eclipse 2026-08-12") is drawn like the path's date, not as part of the name
        const dated = TRAILING_DATE.exec(source);
        const name = dated ? dated[1] : source;
        const date = source && info.flight && info.pathDate !== undefined && Number.isFinite(info.pathDate) ? FrameInfoUtil.toTime(info.pathDate).date : dated?.[2];
        // as entered, upper and lower case are the user's choice
        return { title: name, date, caption };
    }

    /**
     * the shape of the surface, the subtitle of the curvature gauge
     */
    static toShape(degS: number): 'FLAT' | 'GLOBE' {
        return degS >= GLOBE_MIN_DEG_S ? 'GLOBE' : 'FLAT';
    }

    /**
     * date and time (utc) to the minute, i.e. 2026-12-10 and 14:30
     */
    static toTime(instant: number): { date: string, time: string } {
        const iso = new Date(instant).toISOString();
        return { date: iso.substring(0, 10), time: iso.substring(11, 16) };
    }

    /**
     * the camera's angles from the direction it looks in, the same as KeyframeUtil.toOrbit gives for its position relative to its target
     */
    static toView(direction: { x: number, y: number, z: number }): IFrameView {
        return {
            polar: MoonPhaseUtil.toPolar(direction),
            azimuth: Math.atan2(-direction.x, -direction.z),
        };
    }

    static formatAngle(degrees: number, signed: boolean): string {
        return formatAngle(degrees, signed);
    }

    /**
     * draw everything onto an output of the given size (in output pixels, scale the context for other sizes)
     */
    static draw(context: CanvasRenderingContext2D, info: IFrameInfo, view: IFrameView, width: number, height: number): void {

        context.save();
        applyHudShadow(context);
        context.fillStyle = HUD_COLOR;
        context.strokeStyle = HUD_COLOR;
        context.lineJoin = 'round';

        FrameInfoUtil.drawTitle(context, info, width, height);
        FrameInfoUtil.drawCompass(context, view.azimuth * RAD_TO_DEG, width, height);
        FrameInfoUtil.drawPolarScale(context, view.polar * RAD_TO_DEG, width, height);
        FrameInfoUtil.drawCurvature(context, info.degS, height);
        FrameInfoUtil.drawTime(context, info.instant, height);

        // the signature like a caption, on the baseline of the time
        context.globalAlpha = HUD_DIM_ALPHA;
        context.font = `${CAPTION_FONT_SIZE}px ${HUD_FONT_FAMILY}`;
        setLetterSpacing(context, 2);
        context.textAlign = 'right';
        context.textBaseline = 'alphabetic';
        context.fillText(SIGNATURE, width - MARGIN_X, height - MARGIN_Y);
        setLetterSpacing(context, 0);

        context.restore();

        MoonPhaseUtil.draw(context, info.instant, width, height, view.polar);

    }

    /**
     * a caption and a boxed value, vertically centered on y, starting at, centered on or ending at x
     */
    private static drawReadout(context: CanvasRenderingContext2D, caption: string, value: string, x: number, y: number, align: 'left' | 'center' | 'right'): void {

        const padX = 5;
        const gap = 7;
        const boxH = VALUE_FONT_SIZE + 8;

        context.font = `${CAPTION_FONT_SIZE}px ${HUD_FONT_FAMILY}`;
        setLetterSpacing(context, 1);
        const captionW = caption ? context.measureText(caption).width : 0;
        setLetterSpacing(context, 0);
        context.font = `${VALUE_FONT_SIZE}px ${HUD_FONT_FAMILY}`;
        const valueW = context.measureText(value).width;

        const total = (caption ? captionW + gap : 0) + valueW + padX * 2;
        let left = align === 'left' ? x : align === 'center' ? x - total / 2 : x - total;

        context.textAlign = 'left';
        context.textBaseline = 'middle';
        if (caption) {
            context.font = `${CAPTION_FONT_SIZE}px ${HUD_FONT_FAMILY}`;
            setLetterSpacing(context, 1);
            context.globalAlpha = HUD_DIM_ALPHA;
            context.fillText(caption, left, y + 1);
            setLetterSpacing(context, 0);
            left += captionW + gap;
        }
        const boxX = Math.round(left) + 0.5;
        const boxY = Math.round(y - boxH / 2) + 0.5;
        const boxW = Math.round(valueW + padX * 2);
        // a dark background behind the value, without the shadow (it would blur the box's edges)
        context.save();
        context.shadowColor = 'transparent';
        context.globalAlpha = 1;
        context.fillStyle = READOUT_FILL;
        context.fillRect(boxX, boxY, boxW, boxH);
        context.restore();
        context.globalAlpha = HUD_DIM_ALPHA;
        context.lineWidth = TICK_WIDTH;
        context.strokeRect(boxX, boxY, boxW, boxH);
        context.font = `${VALUE_FONT_SIZE}px ${HUD_FONT_FAMILY}`;
        context.globalAlpha = HUD_ALPHA;
        context.fillText(value, left + padX, y + 1);

    }

    /**
     * title in the top left corner, the caption below, and in between the progress of an animation: a thin track, filled from the left up to the current frame, closed by a tick at the end
     * no bar outside an animation, the caption keeps its place
     * long titles are narrowed to keep clear of the compass tape
     * nothing at all without a title
     */
    private static drawTitle(context: CanvasRenderingContext2D, info: IFrameInfo, width: number, height: number): void {

        const entered = FrameInfoUtil.toTitle(info);
        if (!entered) {
            return;
        }
        const { title, date, caption } = entered;
        const maxWidth = FrameInfoUtil.toTapeCenter(width, height) - TAPE_HALF_RANGE * TAPE_PX_PER_DEG - MARGIN_X - 24;

        // the date of a followed path after the name, as the date at the bottom, both on one baseline
        context.font = `${DATE_FONT_SIZE}px ${HUD_FONT_FAMILY}`;
        const dateW = date ? context.measureText(date).width + TITLE_DATE_GAP : 0;
        const titleMaxW = Math.max(0, maxWidth - dateW);
        const baseY = MARGIN_Y + Math.round(TITLE_FONT_SIZE * TITLE_ASCENT);

        context.font = `bold ${TITLE_FONT_SIZE}px ${HUD_FONT_FAMILY}`;
        setLetterSpacing(context, 4);
        context.textAlign = 'left';
        context.textBaseline = 'alphabetic';
        context.globalAlpha = HUD_ALPHA;
        context.fillText(title, MARGIN_X, baseY, titleMaxW);
        const nameW = Math.min(titleMaxW, context.measureText(title).width);
        setLetterSpacing(context, 0);

        if (date) {
            context.font = `${DATE_FONT_SIZE}px ${HUD_FONT_FAMILY}`;
            context.globalAlpha = HUD_DIM_ALPHA;
            context.fillText(date, MARGIN_X + nameW + TITLE_DATE_GAP, baseY);
        }
        const titleW = nameW + dateW;

        context.textBaseline = 'top';

        const ruleY = Math.round(MARGIN_Y + TITLE_FONT_SIZE + 8) + 0.5;
        // between the name of a followed path and its caption, the track stays empty without a progress (a great circle)
        if (info.progress !== undefined || caption) {
            const barW = Math.min(maxWidth, Math.max(PROGRESS_MIN_WIDTH, titleW));
            const progress = Math.max(0, Math.min(1, info.progress ?? 0));
            context.globalAlpha = HUD_DIM_ALPHA;
            context.lineWidth = TICK_WIDTH;
            context.beginPath();
            context.moveTo(MARGIN_X, ruleY);
            context.lineTo(MARGIN_X + barW, ruleY);
            // ticks at the start and the end of the track
            context.moveTo(MARGIN_X, ruleY - 4);
            context.lineTo(MARGIN_X, ruleY + 4);
            context.moveTo(MARGIN_X + barW, ruleY - 4);
            context.lineTo(MARGIN_X + barW, ruleY + 4);
            context.stroke();
            if (progress > 0) {
                context.globalAlpha = HUD_ALPHA;
                context.lineWidth = 3;
                context.beginPath();
                context.moveTo(MARGIN_X, ruleY);
                context.lineTo(MARGIN_X + barW * progress, ruleY);
                context.stroke();
            }
        }

        if (caption) {
            context.font = `${CAPTION_FONT_SIZE}px ${HUD_FONT_FAMILY}`;
            setLetterSpacing(context, 2);
            context.globalAlpha = HUD_DIM_ALPHA;
            context.fillText(caption, MARGIN_X, ruleY + 8, maxWidth);
            setLetterSpacing(context, 0);
        }

    }

    /**
     * x of the compass tape's center
     */
    private static toTapeCenter(width: number, height: number): number {
        return FrameInfoUtil.toPolarScaleX(width, height) - TAPE_GAP - TAPE_HALF_RANGE * TAPE_PX_PER_DEG;
    }

    /**
     * x of the polar scale's line, left of the moon's track
     */
    private static toPolarScaleX(width: number, height: number): number {
        const { x, radius } = MoonPhaseUtil.toTrack(width, height);
        return Math.round(x - radius - POLAR_GAP) + 0.5;
    }

    /**
     * a compass tape in the top right for the azimuth, fading out to both sides, with the value below its center mark
     */
    private static drawCompass(context: CanvasRenderingContext2D, azimuth: number, width: number, height: number): void {

        const cx = FrameInfoUtil.toTapeCenter(width, height);
        const halfWidth = TAPE_HALF_RANGE * TAPE_PX_PER_DEG;
        const labelY = MARGIN_Y;
        const baseY = Math.round(HUD_SCALE_LINE_Y) + 0.5;

        // the base line, fading out at its ends
        const gradient = context.createLinearGradient(cx - halfWidth, 0, cx + halfWidth, 0);
        gradient.addColorStop(0, 'rgba(230, 230, 230, 0)');
        gradient.addColorStop(0.5, HUD_COLOR);
        gradient.addColorStop(1, 'rgba(230, 230, 230, 0)');
        context.save();
        context.strokeStyle = gradient;
        context.globalAlpha = HUD_DIM_ALPHA;
        context.lineWidth = TICK_WIDTH;
        context.beginPath();
        context.moveTo(cx - halfWidth, baseY);
        context.lineTo(cx + halfWidth, baseY);
        context.stroke();
        context.restore();

        context.font = `${SCALE_FONT_SIZE}px ${HUD_FONT_FAMILY}`;
        context.textAlign = 'center';
        context.textBaseline = 'top';
        context.lineWidth = TICK_WIDTH;
        const first = Math.ceil((azimuth - TAPE_HALF_RANGE) / TAPE_MINOR) * TAPE_MINOR;
        for (let value = first; value <= azimuth + TAPE_HALF_RANGE; value += TAPE_MINOR) {
            const offset = value - azimuth;
            const x = Math.round(cx + offset * TAPE_PX_PER_DEG) + 0.5;
            const fade = 1 - Math.pow(Math.abs(offset) / TAPE_HALF_RANGE, 2);
            const major = ((value % TAPE_MAJOR) + TAPE_MAJOR) % TAPE_MAJOR === 0;
            context.globalAlpha = HUD_DIM_ALPHA * fade;
            context.beginPath();
            context.moveTo(x, baseY);
            context.lineTo(x, baseY + (major ? 9 : 5));
            context.stroke();
            if (major) {
                // the labels wrap at ±180°, as the view panel shows the azimuth
                const wrapped = ((value + 180) % 360 + 360) % 360 - 180;
                context.fillText((wrapped === -180 ? 180 : wrapped).toString(), x, labelY);
            }
        }

        // the center mark across the tape
        context.globalAlpha = HUD_ALPHA;
        context.lineWidth = LINE_WIDTH;
        context.beginPath();
        context.moveTo(cx, baseY - 4);
        context.lineTo(cx, baseY + 14);
        context.stroke();

        FrameInfoUtil.drawReadout(context, 'AZM', formatAngle(azimuth, true), cx, baseY + 30, 'center');

    }

    /**
     * a vertical scale for the polar angle alongside the moon's track (the disc slides along it with the polar angle), a pointer between scale and disc, the value to the left
     */
    private static drawPolarScale(context: CanvasRenderingContext2D, polar: number, width: number, height: number): void {

        const { top, bottom } = MoonPhaseUtil.toTrack(width, height);
        const x = FrameInfoUtil.toPolarScaleX(width, height);
        const toY = (value: number) => top + (bottom - top) * Math.max(0, Math.min(180, value)) / 180;
        const currentY = toY(polar);

        context.lineWidth = TICK_WIDTH;
        context.globalAlpha = HUD_DIM_ALPHA;
        context.beginPath();
        context.moveTo(x, top);
        context.lineTo(x, bottom);
        for (let value = 0; value <= 180; value += POLAR_MINOR) {
            const y = Math.round(toY(value)) + 0.5;
            context.moveTo(x, y);
            context.lineTo(x - (value % POLAR_MAJOR === 0 ? 9 : 5), y);
        }
        context.stroke();

        context.font = `${SCALE_FONT_SIZE}px ${HUD_FONT_FAMILY}`;
        context.textAlign = 'right';
        context.textBaseline = 'middle';
        for (let value = 0; value <= 180; value += POLAR_MAJOR) {
            const y = toY(value);
            // the readout takes the place of labels close to the current value
            if (Math.abs(y - currentY) > 16) {
                context.fillText(value.toString(), x - 14, y + 1);
            }
        }

        context.font = `${CAPTION_FONT_SIZE}px ${HUD_FONT_FAMILY}`;
        context.textAlign = 'center';
        // below the scale, the compass tape takes the place above it
        context.textBaseline = 'top';
        setLetterSpacing(context, 1);
        context.fillText('POL', x, bottom + 16);
        setLetterSpacing(context, 0);

        // the pointer, its tip on the scale
        context.globalAlpha = HUD_ALPHA;
        context.beginPath();
        context.moveTo(x + 1, currentY);
        context.lineTo(x + 10, currentY - 5);
        context.lineTo(x + 10, currentY + 5);
        context.closePath();
        context.fill();

        FrameInfoUtil.drawReadout(context, '', formatAngle(polar, false), x - 14, currentY, 'right');

    }

    /**
     * a profile of the surface above the time, as bent as the globe: a straight line when flat, closing into a circle towards the globe
     * a dashed line through its top and a dashed circle below it show the flat and the globe surface for comparison, the value above, the shape (FLAT or GLOBE) inside the circle
     */
    private static drawCurvature(context: CanvasRenderingContext2D, degS: number, height: number): void {

        const left = MARGIN_X;
        const cx = left + CURVE_LENGTH / 2;
        // the full circle (the globe) ends above the time
        const diameter = CURVE_LENGTH / Math.PI;
        const y = Math.round(height - MARGIN_Y - TIME_FONT_SIZE - 18 - diameter) + 0.5;

        context.globalAlpha = HUD_DIM_ALPHA * 0.6;
        context.lineWidth = TICK_WIDTH;
        context.setLineDash([3, 4]);
        context.beginPath();
        context.moveTo(left, y);
        context.lineTo(left + CURVE_LENGTH, y);
        context.stroke();
        // the full circle (the globe), touching the flat line at its top
        context.beginPath();
        context.arc(cx, y + diameter / 2, diameter / 2, 0, Math.PI * 2);
        context.stroke();
        context.setLineDash([]);

        // the profile keeps its length: an arc of the cap's angle (twice the curvature) on a circle of the matching radius
        const half = Math.max(0, Math.min(180, degS)) / RAD_TO_DEG;
        context.globalAlpha = HUD_ALPHA;
        context.lineWidth = LINE_WIDTH;
        context.beginPath();
        if (half < 1e-3) {
            context.moveTo(left, y);
            context.lineTo(left + CURVE_LENGTH, y);
        } else {
            const r = CURVE_LENGTH / (2 * half);
            context.arc(cx, y + r, r, -Math.PI / 2 - half, -Math.PI / 2 + half);
        }
        context.stroke();
        // the center mark across the flat line, where the profile touches it, as the compass tape's (mirrored, the readout is above)
        context.beginPath();
        context.moveTo(cx, y + 4);
        context.lineTo(cx, y - 14);
        context.stroke();

        FrameInfoUtil.drawReadout(context, 'CRV', formatAngle(degS, false), cx, y - 30, 'center');

        // the shape of the surface in the middle of the full circle, as the moon's lit fraction
        MoonPhaseUtil.drawDiscLabel(context, FrameInfoUtil.toShape(degS), cx, y + diameter / 2);

    }

    /**
     * date, time and time zone along the bottom left, the time larger
     */
    private static drawTime(context: CanvasRenderingContext2D, instant: number, height: number): void {

        const { date, time } = FrameInfoUtil.toTime(instant);
        const y = height - MARGIN_Y;
        let x = MARGIN_X;

        context.textAlign = 'left';
        context.textBaseline = 'alphabetic';

        context.font = `${DATE_FONT_SIZE}px ${HUD_FONT_FAMILY}`;
        context.globalAlpha = HUD_DIM_ALPHA;
        context.fillText(date, x, y);
        x += context.measureText(date).width + 14;

        context.font = `bold ${TIME_FONT_SIZE}px ${HUD_FONT_FAMILY}`;
        context.globalAlpha = HUD_ALPHA;
        context.fillText(time, x, y);
        x += context.measureText(time).width + 8;

        context.font = `${ZONE_FONT_SIZE}px ${HUD_FONT_FAMILY}`;
        context.globalAlpha = HUD_DIM_ALPHA;
        context.fillText('UTC', x, y);

    }

}

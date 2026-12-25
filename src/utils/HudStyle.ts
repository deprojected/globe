/**
 * the look shared by everything drawn over the scene and into captured frames: the frame info (see FrameInfoUtil), the moon's phase (see MoonPhaseUtil) and the labels on the map
 * light lines and text with a soft dark shadow, readable on the bright day side and the dark night side
 * sizes are in layout units, for a frame with a shorter side of 800 (see CaptureFrameUtil.toLayout)
 *
 * @author deprojected
 * @since 10.12.2026
 */

/**
 * color of lines and text
 */
export const HUD_COLOR = 'rgb(230, 230, 230)';
/**
 * opacity of values and the title, of scales and captions, and of the signature
 */
export const HUD_ALPHA = 0.9;
export const HUD_DIM_ALPHA = 0.6;
/**
 * distance of everything from the borders of the output
 */
export const HUD_MARGIN_X = 28;
export const HUD_MARGIN_Y = 28;
/**
 * where the polar scale and the moon's track start at the top, a little below the top margin (room for the polar scale's caption above)
 */
export const HUD_SCALE_LINE_Y = HUD_MARGIN_Y + 18;

/**
 * the signature in the bottom right corner, set like the captions (ELV, AZM, FOLLOW), the moon keeps clear of it
 */
export const SIGNATURE = '@deprojected';
/**
 * room above the bottom margin for the time (bottom left) and the signature (bottom right): the circles of the curvature gauge and of the azimuth dial end this far above it, on one line
 * the moon's track ends above the dial (see MoonPhaseUtil.toDial)
 */
export const HUD_GAUGE_SPACE = 42;

/**
 * a soft shadow behind lines and text
 */
export const applyHudShadow = (context: CanvasRenderingContext2D, blur: number = 4): void => {
    context.shadowColor = 'rgba(0, 0, 0, 0.8)';
    context.shadowBlur = blur;
};

/**
 * space between letters, for titles and captions, ignored by browsers without canvas letter spacing (older safari, firefox before 115)
 */
export const setLetterSpacing = (context: CanvasRenderingContext2D, spacing: number): void => {
    if ('letterSpacing' in context) {
        (context as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${spacing}px`;
    }
};

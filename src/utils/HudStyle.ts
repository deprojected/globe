/**
 * the look shared by everything drawn over the scene and into captured frames: the frame info (see FrameInfoUtil), the moon's phase (see MoonPhaseUtil) and the labels on the map
 * light lines and text with a soft dark shadow, readable on the bright day side and the dark night side
 * sizes are in output pixels (ScreenshotUtil.OUTPUT_DIM_X x OUTPUT_DIM_Y)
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
 * height of the compass tape's line at the top (below its labels), the polar scale starts there too, so the two scales meet in the top right corner
 */
export const HUD_SCALE_LINE_Y = HUD_MARGIN_Y + 18;

/**
 * the signature in the bottom right corner, set like the captions (POL, AZM, FOLLOW), the moon keeps clear of it
 */
export const SIGNATURE = '@deprojected';
/**
 * room at the bottom right for the signature and, above it, the caption of the polar scale, the moon's track ends above
 */
export const SIGNATURE_SPACE = 34;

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

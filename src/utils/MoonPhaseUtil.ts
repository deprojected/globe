import { Body, GeoVector, Illumination, KM_PER_AU, MoonPhase } from 'astronomy-engine';
import { Camera, CanvasTexture, PerspectiveCamera, SRGBColorSpace, Vector3 } from 'three';
import { HUD_FONT_FAMILY } from "./FontUtil";
import { HUD_ALPHA, HUD_COLOR, HUD_MARGIN_X, HUD_MARGIN_Y, HUD_GAUGE_SPACE, HUD_SCALE_LINE_Y, applyHudShadow } from "./HudStyle";
import { CaptureFrameUtil, ICaptureSize } from './CaptureFrameUtil';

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
    /**
     * the earth's shadow on the disc during a lunar eclipse (see toShadow), undefined while it does not touch the disc
     */
    shadow?: IEarthShadow;
}

/**
 * the earth's shadow seen on the moon's disc, in units of the moon's radius, in the disc's frame: north up, west to the right (as the phase is drawn, y down)
 */
export interface IEarthShadow {
    /**
     * center of the shadow relative to the center of the disc
     */
    x: number;
    y: number;
    /**
     * radius of the full shadow and of the half shadow around it
     */
    umbra: number;
    penumbra: number;
}

const EARTH_RADIUS_KM = 6378.14;
const MOON_RADIUS_KM = 1737.4;
const SUN_RADIUS_KM = 695700;
/**
 * the atmosphere enlarges the earth's shadow by about 2 percent (the factor of the usual eclipse predictions)
 */
const SHADOW_ENLARGEMENT = 1.02;
/**
 * how dark the half and the full shadow make the disc, the full shadow faintly red like the moon in a total eclipse
 */
const PENUMBRA_FILL = 'rgba(0, 0, 0, 0.3)';
const UMBRA_FILL = 'rgba(40, 8, 0, 0.7)';
/**
 * the dashed edges of the half and the full shadow: opacity, and dash and gap lengths relative to the disc's radius
 */
const PENUMBRA_LINE_ALPHA = 0.35;
const UMBRA_LINE_ALPHA = 0.6;
const SHADOW_DASH = 0.12;
const SHADOW_GAP = 0.1;
/**
 * the dashed edges are drawn within this many disc radii around the disc's center
 */
const SHADOW_LINE_REACH = 2;

const viewDirection = new Vector3();
const offset = new Vector3();

/**
 * length of a lunation in days
 */
const SYNODIC_MONTH_DAYS = 29.530588;
/**
 * new moon, the quarters and full moon are named so within this many days of the exact moment
 */
const PRINCIPAL_PHASE_DAYS = 1;

/**
 * layout in layout units, for a frame with a shorter side of 800 (see CaptureFrameUtil.toLayout), margins as the frame info
 */
export const MOON_DISC_RADIUS = 26;
const RADIUS = MOON_DISC_RADIUS;
const MARGIN_X = HUD_MARGIN_X;
const MARGIN_Y = HUD_MARGIN_Y;
/**
 * space between the disc at the bottom of its track and the azimuth dial below
 */
const DIAL_GAP = 10;
/**
 * the lit fraction in the middle of the disc
 */
const FONT_SIZE = 12;
/**
 * the faint black halo around the lit fraction's letters, its color and its width (half of it reaches beyond the letters)
 */
const TEXT_HALO = 'rgba(0, 0, 0, 0.45)';
const TEXT_HALO_WIDTH = 2;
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
 * a linear graphic of the moon's phase: the disc's outline and its lit part, with the lit fraction in its middle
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
        const date = new Date(instant);
        // the difference of the ecliptic longitudes of the moon and the sun, 0 new moon, 180 full moon
        const phase = MoonPhase(date) / 360;
        const fraction = Illumination(Body.Moon, date).phase_fraction;
        return { phase, fraction, name: MoonPhaseUtil.toName(phase), shadow: MoonPhaseUtil.toShadow(instant) };
    }

    /**
     * the earth's shadow on the moon's disc, as seen from the earth's center, undefined while it does not touch the disc (all but lunar eclipses)
     * the shadow's center lies opposite the sun, its radii at the moon's distance follow from the parallaxes of the moon and the sun and the sun's apparent radius
     */
    static toShadow(instant: number): IEarthShadow | undefined {

        const date = new Date(instant);
        const moon = GeoVector(Body.Moon, date, true);
        const sun = GeoVector(Body.Sun, date, true);
        const moonKm = Math.hypot(moon.x, moon.y, moon.z) * KM_PER_AU;
        const sunKm = Math.hypot(sun.x, sun.y, sun.z) * KM_PER_AU;

        const moonRadius = Math.asin(MOON_RADIUS_KM / moonKm);
        const moonParallax = Math.asin(EARTH_RADIUS_KM / moonKm);
        const sunParallax = Math.asin(EARTH_RADIUS_KM / sunKm);
        const sunRadius = Math.asin(SUN_RADIUS_KM / sunKm);
        const umbra = SHADOW_ENLARGEMENT * (moonParallax + sunParallax - sunRadius);
        const penumbra = SHADOW_ENLARGEMENT * (moonParallax + sunParallax + sunRadius);

        // the shadow's center (opposite the sun) seen from the moon's direction, in the plane of the sky around the moon (east and north)
        const m = [moon.x, moon.y, moon.z].map(v => v / (moonKm / KM_PER_AU));
        const c = [-sun.x, -sun.y, -sun.z].map(v => v / (sunKm / KM_PER_AU));
        const separation = Math.acos(Math.max(-1, Math.min(1, m[0] * c[0] + m[1] * c[1] + m[2] * c[2])));
        if (separation > penumbra + moonRadius) {
            return undefined;
        }
        // east is perpendicular to the celestial pole (z) and the moon's direction, north completes the frame
        const eastLength = Math.hypot(m[1], m[0]) || 1;
        const east = [-m[1] / eastLength, m[0] / eastLength, 0];
        const north = [m[1] * east[2] - m[2] * east[1], m[2] * east[0] - m[0] * east[2], m[0] * east[1] - m[1] * east[0]];
        const angle = Math.atan2(c[0] * east[0] + c[1] * east[1] + c[2] * east[2], c[0] * north[0] + c[1] * north[1] + c[2] * north[2]);

        // west to the right, north up (y down)
        return {
            x: -separation * Math.sin(angle) / moonRadius,
            y: -separation * Math.cos(angle) / moonRadius,
            umbra: umbra / moonRadius,
            penumbra: penumbra / moonRadius,
        };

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
     * the terminator is half an ellipse as high as the disc, its signed half width relative to the radius is 1 - 2 * fraction, so the lit area is the lit fraction,
     * on the lit limb at new moon (nothing lit), a straight line at the quarters and on the opposite limb at full moon
     * @returns side 1 for the right (waxing) or -1 for the left (waning), terminator the x of the terminator's middle relative to the radius, the same sign as side where less than half is lit
     */
    static toLitShape(phase: number, fraction: number): { side: number, terminator: number } {
        const side = phase < 0.5 ? 1 : -1;
        return { side, terminator: side * (1 - 2 * fraction) };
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
        const { x, top, bottom } = MoonPhaseUtil.toTrack(width, height);
        const share = Math.max(0, Math.min(1, polar / Math.PI));
        return { x, y: top + (bottom - top) * share };
    }

    /**
     * the line the disc's center moves along, from polar 0° (top) to 180° (bottom), and the disc's radius, in output pixels
     * from HUD_SCALE_LINE_Y near the top, the disc at its lowest clear of the azimuth dial below (see toDial)
     * the polar scale of the frame info runs alongside (see FrameInfoUtil)
     */
    static toTrack(width: number, height: number): { x: number, top: number, bottom: number, radius: number } {
        const dial = MoonPhaseUtil.toDial(width, height);
        return {
            x: dial.x,
            top: HUD_SCALE_LINE_Y,
            bottom: dial.y - dial.radius - DIAL_GAP - RADIUS,
            radius: RADIUS,
        };
    }

    /**
     * the center and the radius of the frame info's azimuth dial (see FrameInfoUtil), as large as the disc, below the disc's track in the same column, level with the curvature gauge's circle
     */
    static toDial(width: number, height: number): { x: number, y: number, radius: number } {
        return {
            x: width - MARGIN_X - RADIUS,
            y: height - MARGIN_Y - HUD_GAUGE_SPACE - RADIUS,
            radius: RADIUS,
        };
    }

    /**
     * draw the disc around the origin of the context (y down), lit on the right while waxing and on the left while waning, in the context's stroke and fill style and line width
     * the lit part is filled lightly and outlined, its terminator then shows as a line across the disc, the limb on the dark side is fainter
     * the overlay (see draw) and the moon in the scene (see MoonComponent) draw the same disc
     * @param darkFill fill of the unlit part, none if not given
     */
    static drawDisc(context: CanvasRenderingContext2D, moon: IMoonPhase, radius: number, darkFill?: string): void {

        const { phase, fraction, shadow } = moon;
        const alpha = context.globalAlpha;

        // canvas angles grow clockwise (y down): from the top (-PI / 2) to the bottom (PI / 2) through the right side (0) is clockwise
        const { side, terminator } = MoonPhaseUtil.toLitShape(phase, fraction);

        // the unlit part: the dark limb from the top to the bottom, back up along the terminator
        if (darkFill) {
            context.beginPath();
            context.arc(0, 0, radius, -Math.PI / 2, Math.PI / 2, side > 0);
            context.ellipse(0, 0, Math.abs(terminator) * radius, radius, 0, Math.PI / 2, -Math.PI / 2, terminator > 0);
            context.closePath();
            const fillStyle = context.fillStyle;
            context.fillStyle = darkFill;
            context.fill();
            context.fillStyle = fillStyle;
        }

        context.beginPath();
        context.arc(0, 0, radius, -Math.PI / 2, Math.PI / 2, side < 0);
        // back up from the bottom to the top, through the terminator's middle, on the right side (anticlockwise) where it is positive
        context.ellipse(0, 0, Math.abs(terminator) * radius, radius, 0, Math.PI / 2, -Math.PI / 2, terminator > 0);
        context.closePath();
        context.globalAlpha = alpha * DISC_FILL_ALPHA;
        context.fill();

        // the earth's shadow in a lunar eclipse, the half shadow faint, the full shadow dark, both within the disc
        if (shadow) {
            context.save();
            context.beginPath();
            context.arc(0, 0, radius, 0, Math.PI * 2);
            context.clip();
            context.globalAlpha = alpha;
            context.fillStyle = PENUMBRA_FILL;
            context.beginPath();
            context.arc(shadow.x * radius, shadow.y * radius, shadow.penumbra * radius, 0, Math.PI * 2);
            context.fill();
            context.fillStyle = UMBRA_FILL;
            context.beginPath();
            context.arc(shadow.x * radius, shadow.y * radius, shadow.umbra * radius, 0, Math.PI * 2);
            context.fill();
            context.restore();
            // light dashed edges, so the shadow reads on the small disc, the full shadow's edge clearer than the half shadow's
            // they reach a little beyond the disc on both sides, so the curve of the shadow's edge shows
            context.save();
            context.beginPath();
            context.arc(0, 0, radius * SHADOW_LINE_REACH, 0, Math.PI * 2);
            context.clip();
            context.setLineDash([radius * SHADOW_DASH, radius * SHADOW_GAP]);
            context.beginPath();
            context.arc(shadow.x * radius, shadow.y * radius, shadow.penumbra * radius, 0, Math.PI * 2);
            context.globalAlpha = alpha * PENUMBRA_LINE_ALPHA;
            context.stroke();
            context.beginPath();
            context.arc(shadow.x * radius, shadow.y * radius, shadow.umbra * radius, 0, Math.PI * 2);
            context.globalAlpha = alpha * UMBRA_LINE_ALPHA;
            context.stroke();
            context.restore();
        }

        // the lit part's outline, drawn again after the shadow, so the shadow does not cover it
        context.beginPath();
        context.arc(0, 0, radius, -Math.PI / 2, Math.PI / 2, side < 0);
        context.ellipse(0, 0, Math.abs(terminator) * radius, radius, 0, Math.PI / 2, -Math.PI / 2, terminator > 0);
        context.closePath();
        context.globalAlpha = alpha * DISC_LINE_ALPHA;
        context.stroke();

        // the limb on the dark side, fainter, so the unlit part of the disc only just shows
        context.beginPath();
        context.arc(0, 0, radius, -Math.PI / 2, Math.PI / 2, side > 0);
        context.globalAlpha = alpha * DARK_LINE_ALPHA;
        context.stroke();

        context.globalAlpha = alpha;

    }

    /**
     * the sprites of the sun and the moon in the scene: the same size, a disc drawn into a canvas texture
     */
    static readonly SPRITE_SCALE = 0.1;
    /**
     * render order of the sprites: after the gloss coat (see GlossUtil.RENDER_ORDER), so they lie over the varnish, before the leader labels (10)
     * they write no depth, the transparent corners of their squares would otherwise keep the coat from being drawn around them (on the flat disc, where they hang just above the map)
     */
    static readonly SPRITE_RENDER_ORDER = 7;
    /**
     * the sprites do not get smaller on screen than this share of the frame's shorter side, so they stay readable when zoomed out (see toSpriteScale)
     */
    static readonly SPRITE_MIN_VIEW_SHARE = 0.045;
    static readonly SPRITE_TEXTURE_SIZE = 256;
    /**
     * the disc fills the middle of the texture, around it is room for the edges of the earth's shadow, which reach beyond the disc (see SHADOW_LINE_REACH)
     */
    static readonly SPRITE_RADIUS = 56;
    static readonly SPRITE_LINE_WIDTH = 9;

    /**
     * the scale of a sprite: SPRITE_SCALE in the scene, but at least SPRITE_MIN_VIEW_SHARE of the frame's shorter side on screen
     * only the sprite's scale changes with the view, the texture is not redrawn
     * @param worldPosition the sprite's position in world space
     */
    static toSpriteScale(worldPosition: Vector3, camera: Camera, captureSize: ICaptureSize): number {
        const perspective = camera as PerspectiveCamera;
        if (!perspective.isPerspectiveCamera) {
            return MoonPhaseUtil.SPRITE_SCALE;
        }
        camera.getWorldDirection(viewDirection);
        const depth = Math.max(offset.copy(worldPosition).sub(camera.position).dot(viewDirection), 1e-6);
        // the shorter side of the frame at the sprite's depth, in world units
        const viewHeight = 2 * depth * Math.tan(perspective.fov * Math.PI / 360) / (perspective.zoom || 1) * CaptureFrameUtil.toFrameShare(perspective.aspect, captureSize);
        return Math.max(MoonPhaseUtil.SPRITE_SCALE, viewHeight * MoonPhaseUtil.SPRITE_MIN_VIEW_SHARE);
    }

    static createSpriteTexture(): CanvasTexture {
        const canvas = document.createElement('canvas');
        canvas.width = MoonPhaseUtil.SPRITE_TEXTURE_SIZE;
        canvas.height = MoonPhaseUtil.SPRITE_TEXTURE_SIZE;
        const texture = new CanvasTexture(canvas);
        texture.colorSpace = SRGBColorSpace;
        return texture;
    }

    /**
     * clear a sprite texture (see createSpriteTexture) and draw into it, with the origin in its center
     */
    static drawSpriteTexture(texture: CanvasTexture, draw: (context: CanvasRenderingContext2D) => void): void {
        const canvas = texture.image as HTMLCanvasElement;
        const context = canvas.getContext('2d')!;
        context.clearRect(0, 0, canvas.width, canvas.height);
        context.save();
        context.translate(canvas.width / 2, canvas.height / 2);
        context.lineWidth = MoonPhaseUtil.SPRITE_LINE_WIDTH;
        context.lineJoin = 'round';
        draw(context);
        context.restore();
        texture.needsUpdate = true;
    }

    /**
     * draw the graphic along the right border of an output of the given size (in output pixels, scale the context for other sizes)
     * @param polar polar angle of the view in radians (see toPolar)
     */
    static draw(context: CanvasRenderingContext2D, instant: number, width: number, height: number, polar: number): void {

        const moon = MoonPhaseUtil.toPhase(instant);
        const { fraction } = moon;
        const { x: cx, y: cy } = MoonPhaseUtil.toCenter(polar, width, height);

        context.save();
        // a soft shadow keeps the lines readable on bright (day side) and dark (night side) backgrounds, as the frame info
        applyHudShadow(context);
        context.strokeStyle = HUD_COLOR;
        context.fillStyle = HUD_COLOR;
        context.lineWidth = LINE_WIDTH;
        context.lineJoin = 'round';

        // the disc turns clockwise on screen (y down) by the polar angle, around its center
        context.save();
        context.translate(cx, cy);
        context.rotate(polar);
        MoonPhaseUtil.drawDisc(context, moon, RADIUS);
        context.restore();

        // the lit fraction in the middle of the disc, upright (the disc turns, the text does not)
        MoonPhaseUtil.drawDiscLabel(context, `${Math.round(fraction * 100)}%`, cx, cy);

        context.restore();

    }

    /**
     * a short text centered on x and y, as the lit fraction in the middle of the disc, the curvature gauge's circle shows its shape the same way (see FrameInfoUtil)
     */
    static drawDiscLabel(context: CanvasRenderingContext2D, text: string, x: number, y: number): void {
        context.font = `${FONT_SIZE}px ${HUD_FONT_FAMILY}`;
        context.textAlign = 'center';
        context.textBaseline = 'middle';
        // a faint black halo around the letters, so they stand out from the disc's lines and lit part
        context.save();
        context.shadowColor = 'transparent';
        context.globalAlpha = 1;
        context.strokeStyle = TEXT_HALO;
        context.lineWidth = TEXT_HALO_WIDTH;
        context.lineJoin = 'round';
        context.strokeText(text, x, y + 1);
        context.restore();
        context.globalAlpha = HUD_ALPHA;
        context.fillText(text, x, y + 1);
    }

}

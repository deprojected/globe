import { IGroundPrintLook } from "../components/types/ISymbology";
import { GeoUtil } from "./GeoUtil";
import { GreatCircleUtil, TLonLat } from "./GreatCircleUtil";
import { GroundPrintUtil, IGroundPrintLayout, TGroundPrintContext } from "./GroundPrintUtil";

/**
 * the layout, as shares of the radius of the outer line: how far in the ticks of the hours, half hours and of every ten minutes go, the inner line of the ticks, the numbers and their height, the line inside of them, the sun by the 12
 */
const TICKS_INNER = 0.92;
const HALF_HOUR_INNER = 0.945;
const TEN_MINUTES_INNER = 0.965;
const NUMBER_AT = 0.81;
const FONT_SIZE = 0.15;
const DIGIT_HEIGHT = 0.68;
const NUMBERS_INNER = 0.7;
const SUN_AT = 0.6;
const SUN_RADIUS = 0.03;
const LINE_WIDTH = 0.009;
/**
 * the whole print, with some room around the outer line
 */
const EXTENT = 1.02;

const toRadians = (deg: number) => deg * GeoUtil.GRAD_TO_RAD;

/**
 * the hour dial around the north pole, as on old globes: a ring of 24 hours that keeps its 12 towards the sun while the earth turns below it, so every meridian points to the solar time along it
 * a print on the ground (see GroundPrintUtil), but its place is always the pole, and its texture is turned instead of its mesh, which follows the terrain (see HourDialComponent)
 *
 * @author deprojected
 * @since 30.12.2026
 */
export class HourDialUtil {

    /**
     * the diameters to choose from
     */
    static readonly LENGTHS_KM = [1000, 1100, 1200, 1300, 1400, 1500, 1600, 1700, 1800, 1900, 2000];

    static readonly DEFAULT_LOOK: IGroundPrintLook = { shown: false, color: 0xffffff, opacity: 0.7, km: 2000 };

    static readonly LAYOUT: IGroundPrintLayout = { west: EXTENT / 2, east: EXTENT / 2, above: EXTENT / 2, below: EXTENT / 2 };

    static readonly TEXTURE_WIDTH = 1536;

    static readonly TONE_MAPPED = true;

    static toLat(): number {
        return 90;
    }

    /**
     * the place of a point of the print as seen from above the pole, x to the right and y up in kilometers, the prime meridian runs straight down, the east is counterclockwise
     */
    static toPlace(_print: unknown, x: number, y: number): TLonLat {
        const lon = Math.atan2(x, -y) * GeoUtil.RAD_TO_GRAD;
        return [lon, 90 - Math.hypot(x, y) / GreatCircleUtil.EARTH_RADIUS_KM * GeoUtil.RAD_TO_GRAD];
    }

    /**
     * the hour at a longitude, 0..24, 12 where the sun is highest
     */
    static toHour(lon: number, instant: number): number {
        return (((lon - GeoUtil.getSubsolarPoint(instant)[0]) / 15 + 12) % 24 + 24) % 24;
    }

    /**
     * how far the texture, whose 12 is at the prime meridian, is turned so the 12 is on the meridian below the sun, in radians counterclockwise as seen from above
     */
    static toRotation(instant: number): number {
        return toRadians(GeoUtil.getSubsolarPoint(instant)[0]);
    }

    /**
     * the direction of an hour on the texture, in degrees counterclockwise from straight down, where the 12 is: later hours are farther east
     */
    static toDirection(hour: number): number {
        return (hour - 12) * 15;
    }

    /**
     * the rings, the ticks and the numbers 1 to 24, standing upright for who looks at them from outside of the ring, and a sun by the 12
     */
    static draw(context: TGroundPrintContext, _km: number, fontFamily: string, color = '#ffffff'): void {
        const { width, height } = GroundPrintUtil.toTextureSize(HourDialUtil);
        const radius = width / EXTENT / 2;
        const [cx, cy] = [width / 2, height / 2];
        const at = (deg: number, share: number): [number, number] => [cx + Math.sin(toRadians(deg)) * share * radius, cy + Math.cos(toRadians(deg)) * share * radius];
        const line = (deg: number, from: number, to: number) => {
            context.beginPath();
            context.moveTo(...at(deg, from));
            context.lineTo(...at(deg, to));
            context.stroke();
        };
        context.clearRect(0, 0, width, height);
        context.fillStyle = color;
        context.strokeStyle = color;
        context.lineWidth = LINE_WIDTH * radius;
        [1, TICKS_INNER, NUMBERS_INNER].forEach(share => {
            context.beginPath();
            context.arc(cx, cy, share * radius, 0, 2 * Math.PI);
            context.stroke();
        });
        for (let tenMinutes = 0; tenMinutes < 144; tenMinutes++) {
            line(tenMinutes * 2.5, tenMinutes % 6 === 0 ? TICKS_INNER : tenMinutes % 3 === 0 ? HALF_HOUR_INNER : TEN_MINUTES_INNER, 1);
        }
        const fontPx = FONT_SIZE * radius;
        context.font = `${Math.round(fontPx)}px ${fontFamily}`;
        context.textAlign = 'center';
        context.textBaseline = 'alphabetic';
        for (let hour = 1; hour <= 24; hour++) {
            const deg = HourDialUtil.toDirection(hour);
            context.save();
            context.translate(...at(deg, NUMBER_AT));
            context.rotate(-toRadians(deg));
            context.fillText(`${hour}`, 0, DIGIT_HEIGHT / 2 * fontPx);
            context.restore();
        }
        const [sunX, sunY] = at(0, SUN_AT);
        context.beginPath();
        context.arc(sunX, sunY, SUN_RADIUS * radius, 0, 2 * Math.PI);
        context.fill();
        for (let ray = 0; ray < 12; ray++) {
            const [dx, dy] = [Math.cos(ray * Math.PI / 6) * radius, Math.sin(ray * Math.PI / 6) * radius];
            context.beginPath();
            context.moveTo(sunX + dx * SUN_RADIUS * 1.5, sunY + dy * SUN_RADIUS * 1.5);
            context.lineTo(sunX + dx * SUN_RADIUS * 2.2, sunY + dy * SUN_RADIUS * 2.2);
            context.stroke();
        }
    }

}

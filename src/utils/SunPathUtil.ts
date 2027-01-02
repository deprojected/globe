import { Vector3 } from "three";
import { ISunPath } from "../components/types/ISunPath";
import { IRasterData } from "../raster/IRasterData";
import { GeoUtil, SUN_POSITION } from "./GeoUtil";
import { GreatCircleUtil } from "./GreatCircleUtil";
import { GroundLabelUtil } from "./GroundLabelUtil";
import { ReadoutUtil } from "./ReadoutUtil";
import { ISphereCapGeo } from "./ISphereCapGeo";

const STORAGE_KEY = 'globe.sunPaths.v1';

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;

/**
 * where the sun stands at a moment, seen from a place
 */
export interface ISunMark {
    instant: number;
    /**
     * degrees from north, clockwise, 0..360
     */
    azimuth: number;
    /**
     * degrees above the horizon, geometric like in the readout (no refraction)
     */
    altitude: number;
}

/**
 * the sun's course over a place on one solar day there, from midnight to midnight by the sun, so sunrise and sunset belong to the same daylight wherever the place is
 */
export interface ISunDay {
    /**
     * undefined where the sun does not rise or set: in polar day and night, and one of them on the days between
     */
    rise?: ISunMark;
    set?: ISunMark;
    highest: ISunMark;
    /**
     * the sun's way while it is up, from sunrise (or midnight) over its highest place to sunset (or midnight), empty if it does not rise
     */
    arc: ISunMark[];
    /**
     * how long the sun is up, 0 to 24 hours
     */
    upMs: number;
}

/**
 * the place a sun path is drawn around: its position in the scene and the directions there
 */
export interface ISunFrame {
    cap: ISphereCapGeo;
    origin: Vector3;
    up: Vector3;
    north: Vector3;
    east: Vector3;
}

/**
 * the days worked out last, the scene and the panel ask for the same ones, in a video every frame does
 */
const days = new Map<string, ISunDay>();
const DAYS_KEPT = 64;

/**
 * the sun's course over a place: the day there, its geometry in the scene, creation and persistence
 *
 * @author deprojected
 * @since 02.01.2027
 */
export class SunPathUtil {

    /**
     * the sun's altitude at sunrise and sunset, its upper edge on the horizon with the usual refraction, as in the readout (see ReadoutUtil)
     */
    static readonly HORIZON_DEG = -0.833;
    /**
     * step between two places of the sun along its arc
     */
    static readonly STEP_MS = 5 * MINUTE_MS;
    /**
     * the distances of the arc from the place to choose from, the earth's surface for scale
     */
    static readonly RADII_KM = [500, 750, 1000, 1500, 2000, 3000];
    /**
     * the numbers of sunrise, sunset and the highest place make room for those of the sun within this angle, in degrees
     */
    static readonly CLEAR_DEG = 20;

    /**
     * opacity of a sun path at night, as a share of that by day, reached at the end of civil twilight
     */
    static readonly NIGHT_SHARE = 0.35;
    static readonly NIGHT_DEG = -6;

    /**
     * how strongly a sun path is drawn by the sun's altitude at its place: fully while the sun is up, fainter through civil twilight, so it does not switch in videos
     */
    static toDayShare(altitude: number): number {
        const t = Math.max(0, Math.min(1, (altitude - SunPathUtil.NIGHT_DEG) / (SunPathUtil.HORIZON_DEG - SunPathUtil.NIGHT_DEG)));
        return SunPathUtil.NIGHT_SHARE + (1 - SunPathUtil.NIGHT_SHARE) * t * t * (3 - 2 * t);
    }

    static toMark(instant: number, lon: number, lat: number): ISunMark {
        const { azimuth, altitude } = SUN_POSITION(new Date(instant), lat, lon);
        return { instant, azimuth: (azimuth * GeoUtil.RAD_TO_GRAD + 540) % 360, altitude: altitude * GeoUtil.RAD_TO_GRAD };
    }

    /**
     * whether the sun can be seen, with a tolerance of half a minute, as the sun climbs 0.125° in that time at most: at the minute sunrise and sunset are rounded to it is up
     */
    static isUp({ altitude }: ISunMark): boolean {
        return altitude > SunPathUtil.HORIZON_DEG - 0.13;
    }

    /**
     * the last midnight by the sun at the place, to the minute, so all instants of a day give the same one
     */
    static toMidnight(instant: number, lon: number, lat: number): number {
        let start = instant - ReadoutUtil.toSolarTime(instant, lon, lat) * HOUR_MS;
        // the sun's day is up to half a minute longer or shorter than 24 hours
        const off = ReadoutUtil.toSolarTime(start, lon, lat);
        start -= (off > 12 ? off - 24 : off) * HOUR_MS;
        return Math.round(start / MINUTE_MS) * MINUTE_MS;
    }

    /**
     * the solar day at the place that holds the instant
     */
    static toDay(instant: number, lon: number, lat: number): ISunDay {
        const start = SunPathUtil.toMidnight(instant, lon, lat);
        const key = `${lon} ${lat} ${start}`;
        const known = days.get(key);
        if (known) {
            return known;
        }
        const day = SunPathUtil.computeDay(start, lon, lat);
        if (days.size >= DAYS_KEPT) {
            days.delete(days.keys().next().value!);
        }
        days.set(key, day);
        return day;
    }

    private static computeDay(start: number, lon: number, lat: number): ISunDay {
        const toMark = (instant: number) => SunPathUtil.toMark(instant, lon, lat);
        const isAbove = (instant: number) => toMark(instant).altitude > SunPathUtil.HORIZON_DEG;
        const end = start + 24 * HOUR_MS;
        // close to noon, off by minutes near the poles only, where the sun's yearly motion counts as much as its daily one
        let a = start + 9 * HOUR_MS;
        let b = end - 9 * HOUR_MS;
        while (b - a > 1000) {
            const third = (b - a) / 3;
            if (toMark(a + third).altitude < toMark(b - third).altitude) {
                a += third;
            } else {
                b -= third;
            }
        }
        const highest = toMark((a + b) / 2);
        if (highest.altitude <= SunPathUtil.HORIZON_DEG) {
            return { highest, arc: [], upMs: 0 };
        }
        // the moment the sun crosses the horizon between one when it is below and one when it is above
        const toCrossing = (below: number, above: number): ISunMark | undefined => {
            if (isAbove(below)) {
                return undefined;
            }
            while (Math.abs(above - below) > 500) {
                const middle = (below + above) / 2;
                if (isAbove(middle)) {
                    above = middle;
                } else {
                    below = middle;
                }
            }
            return toMark(above);
        };
        const rise = toCrossing(start, highest.instant);
        const set = toCrossing(end, highest.instant);
        const from = rise?.instant ?? start;
        const to = set?.instant ?? end;
        const steps = Math.max(2, Math.ceil((to - from) / SunPathUtil.STEP_MS));
        const arc = Array.from({ length: steps + 1 }, (_v, i) => toMark(from + (to - from) * i / steps));
        return { ...(rise ? { rise } : {}), ...(set ? { set } : {}), highest, arc, upMs: to - from };
    }

    /**
     * the angle between two places of the sun in the sky, in degrees
     */
    static toAngle(a: ISunMark, b: ISunMark): number {
        return GreatCircleUtil.toAngleDeg({ lon: a.azimuth, lat: a.altitude }, { lon: b.azimuth, lat: b.altitude });
    }

    /**
     * the azimuths from sunrise to sunset on the side the sun passes, in steps, rising for a sun that goes round clockwise: the fill between them, a full circle in polar day
     */
    static toSweep({ arc, rise, set, highest }: ISunDay, stepDeg = 3): number[] {
        if (arc.length === 0) {
            return [];
        }
        const from = rise || set ? arc[0].azimuth : 0;
        const clockwise = (azimuth: number) => (azimuth - from + 360) % 360;
        const to = clockwise(arc[arc.length - 1].azimuth);
        const sweep = !rise && !set ? 360 : clockwise(highest.azimuth) <= to ? to : to - 360;
        const steps = Math.max(1, Math.ceil(Math.abs(sweep) / stepDeg));
        return Array.from({ length: steps + 1 }, (_v, i) => from + sweep * i / steps);
    }

    // ---------- geometry, in the scene's geographic frame ----------

    static toFrame(lon: number, lat: number, degS: number, rasterData: IRasterData | undefined, reliefHeight: number): ISunFrame {
        const cap = GeoUtil.toSphereCapGeo(degS, 0);
        const origin = GeoUtil.toCapPosition(lon, lat, GeoUtil.toSphereCapGeo(degS, GroundLabelUtil.toOffH(lon, lat, rasterData, reliefHeight)));
        const up = GeoUtil.toCapNormal(lon, lat, cap).normalize();
        // along the meridian, also right at the poles and on the flat disc
        const north = GeoUtil.toCapPosition(lon, lat + 0.01, cap).sub(GeoUtil.toCapPosition(lon, lat - 0.01, cap));
        north.addScaledVector(up, -north.dot(up)).normalize();
        return { cap, origin, up, north, east: north.clone().cross(up) };
    }

    /**
     * the direction the sun is seen in, a unit vector, not below the horizon
     */
    static toDirection({ up, north, east }: ISunFrame, { azimuth, altitude }: Pick<ISunMark, 'azimuth' | 'altitude'>): Vector3 {
        const azi = azimuth * GeoUtil.GRAD_TO_RAD;
        const alt = Math.max(0, altitude) * GeoUtil.GRAD_TO_RAD;
        return north.clone().multiplyScalar(Math.cos(azi)).addScaledVector(east, Math.sin(azi)).multiplyScalar(Math.cos(alt)).addScaledVector(up, Math.sin(alt));
    }

    /**
     * the place of the sun on the arc, straight from the place towards it
     */
    static toArcPosition(frame: ISunFrame, mark: ISunMark, radius: number): Vector3 {
        return SunPathUtil.toDirection(frame, mark).multiplyScalar(radius).add(frame.origin);
    }

    /**
     * a point of the horizontal plane through the place, which touches the globe there, in a direction and at a distance from it: where the sun rises and sets
     * lifted onto the ground where that is higher, i.e. in mountains, and on the flat map, where the plane does not leave the ground
     * @param lift added to the height
     */
    static toHorizonPosition(frame: ISunFrame, azimuth: number, distance: number, rasterData: IRasterData | undefined, reliefHeight: number, lift = 0): Vector3 {
        const center = new Vector3(0, frame.cap.center, 0);
        const offset = SunPathUtil.toDirection(frame, { azimuth, altitude: 0 }).multiplyScalar(distance).add(frame.origin).sub(center);
        const { lon, lat } = GeoUtil.capOffsetToDeg(offset, frame.cap);
        const ground = frame.cap.radius + GroundLabelUtil.toOffH(lon, lat, rasterData, reliefHeight);
        return offset.setLength(Math.max(offset.length(), ground) + lift).add(center);
    }

    /**
     * the surface normal below a point, and how far below the horizon of the ground there it is still seen (see LeaderLabelComponent)
     */
    static toLabelHorizon({ cap }: ISunFrame, position: Vector3): { up: Vector3, horizonDip: number } {
        const up = position.clone().sub(new Vector3(0, cap.center, 0));
        const horizonDip = Math.sqrt(Math.max(0, 1 - Math.min(1, cap.radius / up.length()) ** 2));
        return { up: up.normalize(), horizonDip };
    }

    /**
     * a distance on the earth in units of the scene, where its radius is 1
     */
    static toSceneRadius(km: number): number {
        return km / GreatCircleUtil.EARTH_RADIUS_KM;
    }

    // ---------- texts ----------

    /**
     * the minute a time is shown as, and the one "go" sets, so the clock says the same
     */
    static toMinute(instant: number): number {
        return Math.round(instant / MINUTE_MS) * MINUTE_MS;
    }

    /**
     * i.e. "07:44 UTC", the minute rounded
     */
    static formatTime(instant: number): string {
        return `${new Date(SunPathUtil.toMinute(instant)).toISOString().substring(11, 16)} UTC`;
    }

    static formatAngle(degrees: number): string {
        return `${degrees.toFixed(1)}°`;
    }

    /**
     * i.e. "day 8 h 24 min", or that the sun does not rise or set
     */
    static formatLength({ arc, rise, set, upMs }: ISunDay): string {
        if (arc.length === 0) {
            return 'sun does not rise';
        }
        if (!rise && !set) {
            return 'sun does not set';
        }
        const minutes = Math.round(upMs / MINUTE_MS);
        return `day ${Math.floor(minutes / 60)} h ${minutes % 60} min`;
    }

    // ---------- creation and storage, a sun path is a place with a name like a label ----------

    static create(lon: number, lat: number, text?: string): ISunPath {
        return GroundLabelUtil.create(lon, lat, text);
    }

    /**
     * stored sun paths, invalid entries are dropped
     */
    static load(): ISunPath[] {
        try {
            const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '[]');
            return Array.isArray(stored) ? stored.map(GroundLabelUtil.sanitize).filter((p): p is ISunPath => p !== undefined) : [];
        } catch {
            return [];
        }
    }

    /**
     * @returns false if the sun paths could not be stored (i.e. the storage quota is exceeded)
     */
    static save(paths: ISunPath[]): boolean {
        try {
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify(paths));
            return true;
        } catch (error) {
            console.warn('failed to store sun paths', error);
            return false;
        }
    }

}

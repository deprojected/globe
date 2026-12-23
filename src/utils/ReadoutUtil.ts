import { Body, HourAngle, Observer } from "astronomy-engine";
import { ElevationUtil } from "./ElevationUtil";
import { GeoUtil, SUN_POSITION } from "./GeoUtil";
import { GroundLabelUtil } from "./GroundLabelUtil";
import { IGrayImage } from "./PngUtil";

/**
 * the light of the day by the sun's altitude
 */
export type TSunPhase = 'day' | 'civil twilight' | 'nautical twilight' | 'astronomical twilight' | 'night';

/**
 * what the readout shows for a place at an instant
 */
export interface IReadout {
    lon: number;
    lat: number;
    /**
     * meters above sea level from the 16 bit elevation (see ElevationUtil), negative below it (the seafloor, land below sea level), undefined while it is not loaded
     */
    elevation?: number;
    /**
     * the local apparent solar time in hours, 0..24 (12 when the sun crosses the meridian)
     */
    solarTime: number;
    /**
     * the sun's geometric altitude in degrees (no refraction)
     */
    sunAltitude: number;
    sunPhase: TSunPhase;
}

/**
 * the altitudes of the sun's center at which the phases end, in degrees: sunrise and sunset at -0.833 (refraction and the sun's radius), civil, nautical and astronomical twilight at -6, -12 and -18
 */
const PHASE_LIMITS: [number, TSunPhase][] = [
    [-0.833, 'day'],
    [-6, 'civil twilight'],
    [-12, 'nautical twilight'],
    [-18, 'astronomical twilight'],
];

/**
 * the values shown next to the pointer over the globe (see ReadoutComponent): the place, its elevation, the local solar time and the sun's altitude there
 *
 * @author deprojected
 * @since 23.12.2026
 */
export class ReadoutUtil {

    /**
     * the local apparent solar time in hours (0..24), from the sun's hour angle at the place: 12 when the sun crosses the meridian
     */
    static toSolarTime(instant: number, lon: number, lat: number): number {
        const hourAngle = HourAngle(Body.Sun, new Date(instant), new Observer(lat, lon, 0));
        return (hourAngle + 12) % 24;
    }

    static toSunPhase(altitude: number): TSunPhase {
        return PHASE_LIMITS.find(([limit]) => altitude > limit)?.[1] ?? 'night';
    }

    static toReadout(lon: number, lat: number, instant: number, elevation?: IGrayImage): IReadout {
        const sunAltitude = SUN_POSITION(new Date(instant), lat, lon).altitude * GeoUtil.RAD_TO_GRAD;
        return {
            lon,
            lat,
            elevation: elevation ? ElevationUtil.toElevation(elevation, lon, lat) : undefined,
            solarTime: ReadoutUtil.toSolarTime(instant, lon, lat),
            sunAltitude,
            sunPhase: ReadoutUtil.toSunPhase(sunAltitude),
        };
    }

    /**
     * hours as hh:mm, the minutes rounded (23:59.7 is 00:00)
     */
    static formatTime(hours: number): string {
        const minutes = Math.round(hours * 60) % (24 * 60);
        return `${Math.floor(minutes / 60).toString().padStart(2, '0')}:${(minutes % 60).toString().padStart(2, '0')}`;
    }

    /**
     * the lines of the readout: the place, its elevation, the solar time, the sun
     * the elevation rounded to 10 m (the image's scale is good to about 30 m), negative over the sea (its floor), left out while the elevation is not loaded
     */
    static toLines(readout: IReadout): string[] {
        // no "-0 m" at the coast
        const elevation = readout.elevation !== undefined ? `${Math.round(readout.elevation / 10) * 10 || 0} m` : undefined;
        return [
            GroundLabelUtil.formatCoordinates(readout.lon, readout.lat),
            ...(elevation ? [elevation] : []),
            `solar time ${ReadoutUtil.formatTime(readout.solarTime)}`,
            `sun ${readout.sunAltitude.toFixed(1)}° · ${readout.sunPhase}`,
        ];
    }

}

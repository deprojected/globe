import { IFlightTrack } from "../components/types/IFlightTrack";
import { FlightUtil } from "./FlightUtil";
import { ObjectUtil } from "./ObjectUtil";

const GRAD_TO_RAD = Math.PI / 180;
const RAD_TO_GRAD = 180 / Math.PI;
const EARTH_RADIUS_KM = 6371;

/**
 * Vienna (LOWW) and Tokyo Haneda (RJTT), [lon, lat]
 * an overnight flight eastward, so the route runs from daylight into the night and towards the sunrise
 */
const ORIGIN: [number, number] = [16.5697, 48.1103];
const DESTINATION: [number, number] = [139.7798, 35.5523];

/**
 * takeoff time, the june solstice, 14:00 local time in Vienna
 */
const START = Date.UTC(2026, 5, 21, 12, 0, 0);

const CRUISE_SPEED_KMH = 880;
const CRUISE_ALTITUDE_M = 11000;
const CLIMB_MINUTES = 25;
const DESCENT_MINUTES = 30;
/**
 * relative speed at takeoff and landing, the speed ramps up and down over the climb and descent
 */
const GROUND_SPEED_FACTOR = 0.3;
const STEP_MINUTES = 1;

const toUnitVector = ([lon, lat]: [number, number]): [number, number, number] => {
    const radLon = lon * GRAD_TO_RAD;
    const radLat = lat * GRAD_TO_RAD;
    return [Math.cos(radLat) * Math.cos(radLon), Math.cos(radLat) * Math.sin(radLon), Math.sin(radLat)];
};

const smoothstep = (value: number): number => {
    const t = Math.min(1, Math.max(0, value));
    return t * t * (3 - 2 * t);
};

/**
 * a generated sample flight, so the flight and keyframe features can be tried without a kml file
 * follows the great circle between two airports with a simple climb, cruise and descent profile, it is not recorded data
 *
 * @author deprojected
 * @since 05.12.2026
 */
export class SampleFlightUtil {

    static readonly FILE_NAME = 'sample flight (generated)';
    static readonly NAME = 'SAMPLE';
    static readonly ROUTE = 'LOWW - RJTT';
    static readonly START = START;
    /**
     * time after takeoff to show when the sample is loaded from the welcome, the plane is over eastern europe, heading into the night
     */
    static readonly PREVIEW_OFFSET_MS = 2 * 60 * 60 * 1000;

    /**
     * great circle angle between origin and destination in radians
     */
    static getCentralAngle(): number {
        const a = toUnitVector(ORIGIN);
        const b = toUnitVector(DESTINATION);
        const dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
        return Math.acos(Math.min(1, Math.max(-1, dot)));
    }

    /**
     * point on the great circle between origin and destination, fraction 0 (origin) to 1 (destination), [lon, lat]
     */
    static interpolate(fraction: number): [number, number] {
        const angle = SampleFlightUtil.getCentralAngle();
        const a = toUnitVector(ORIGIN);
        const b = toUnitVector(DESTINATION);
        const wA = Math.sin((1 - fraction) * angle) / Math.sin(angle);
        const wB = Math.sin(fraction * angle) / Math.sin(angle);
        const x = wA * a[0] + wB * b[0];
        const y = wA * a[1] + wB * b[1];
        const z = wA * a[2] + wB * b[2];
        return [Math.atan2(y, x) * RAD_TO_GRAD, Math.atan2(z, Math.sqrt(x * x + y * y)) * RAD_TO_GRAD];
    }

    static isLoaded(flights: IFlightTrack[]): boolean {
        return flights.some(f => f.fileName === SampleFlightUtil.FILE_NAME);
    }

    /**
     * the given flights plus the sample flight (in the next free color), sorted by takeoff, unchanged if the sample is already present
     */
    static addTo(flights: IFlightTrack[]): IFlightTrack[] {
        if (SampleFlightUtil.isLoaded(flights)) {
            return flights;
        }
        return [...flights, SampleFlightUtil.create(FlightUtil.nextColor(flights))].sort((a, b) => a.start - b.start);
    }

    static create(color: number): IFlightTrack {

        const distanceKm = SampleFlightUtil.getCentralAngle() * EARTH_RADIUS_KM;

        // relative speed per step, ramping up over the climb and down over the descent
        // the duration is chosen so that the integrated speed covers the distance
        const rampMinutes = (CLIMB_MINUTES + DESCENT_MINUTES) * (1 - GROUND_SPEED_FACTOR) / 2;
        const durationMinutes = Math.round(distanceKm / CRUISE_SPEED_KMH * 60 + rampMinutes);
        const steps = Math.ceil(durationMinutes / STEP_MINUTES);

        const speedAt = (minute: number): number => {
            const climb = smoothstep(minute / CLIMB_MINUTES);
            const descent = smoothstep((durationMinutes - minute) / DESCENT_MINUTES);
            return GROUND_SPEED_FACTOR + (1 - GROUND_SPEED_FACTOR) * Math.min(climb, descent);
        };
        const altitudeAt = (minute: number): number => {
            return CRUISE_ALTITUDE_M * Math.min(smoothstep(minute / CLIMB_MINUTES), smoothstep((durationMinutes - minute) / DESCENT_MINUTES));
        };

        // cumulative distance (in relative speed units) at the start of every step
        const cumulative: number[] = [0];
        for (let step = 0; step < steps; step++) {
            const minute = step * STEP_MINUTES;
            cumulative.push(cumulative[step] + (speedAt(minute) + speedAt(Math.min(durationMinutes, minute + STEP_MINUTES))) / 2);
        }
        const totalUnits = cumulative[steps];

        const coordinates: [number, number, number][] = [];
        const times: number[] = [];
        for (let step = 0; step <= steps; step++) {
            const minute = Math.min(durationMinutes, step * STEP_MINUTES);
            const [lon, lat] = SampleFlightUtil.interpolate(cumulative[step] / totalUnits);
            coordinates.push([lon, lat, Math.round(altitudeAt(minute))]);
            times.push(START + minute * 60 * 1000);
        }

        return {
            id: ObjectUtil.createId(),
            fileName: SampleFlightUtil.FILE_NAME,
            name: SampleFlightUtil.NAME,
            route: SampleFlightUtil.ROUTE,
            coordinates,
            times,
            start: times[0],
            end: times[times.length - 1],
            color,
        };

    }

}

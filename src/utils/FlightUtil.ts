import { Vector3 } from "three";
import { IFlightLabel, IFlightTrack, ITrack } from "../components/types/IFlightTrack";
import { EclipticTiltUtil } from "./EclipticTiltUtil";
import { GeoUtil } from "./GeoUtil";
import { IKeyframe, TVec3 } from "./IKeyframe";
import { ObjectUtil } from "./ObjectUtil";

/**
 * position of a flight at a given instant
 */
export interface IFlightSample {
    /**
     * degrees, -180..180 east positive
     */
    lon: number;
    lat: number;
    /**
     * altitude as given in the kml
     */
    alt: number;
    /**
     * where the instant lies relative to the flight
     */
    phase: 'before' | 'airborne' | 'after';
    /**
     * 0 at takeoff, 1 at landing
     */
    fraction: number;
}

/**
 * position and local orientation of a flight in the scene
 */
export interface IFlightSceneFrame {
    sample: IFlightSample;
    position: Vector3;
    /**
     * surface normal at the position
     */
    up: Vector3;
    /**
     * direction of travel along the surface (perpendicular to up)
     */
    forward: Vector3;
}

/**
 * camera placement for keyframes generated from a flight
 *   behind  - camera trails the marker, rotates with the heading
 *   north   - camera south of the marker looking north, does not rotate with the heading
 *   current - every key uses the current camera (only time advances)
 */
export type TFlightCameraMode = 'behind' | 'north' | 'current';

export interface IFlightKeyframeOptions {
    /**
     * simulated minutes between keys
     */
    intervalMinutes: number;
    /**
     * frames of the whole sequence, distributed over the keys by simulated time
     */
    totalFrames: number;
    degS: number;
    cameraMode: TFlightCameraMode;
    /**
     * camera distance from the marker (scene units), for behind / north
     */
    distance: number;
    /**
     * camera angle from the surface normal in degrees (0 looks straight down), for behind / north
     */
    tilt: number;
    /**
     * camera for cameraMode current
     */
    currentView: { position: TVec3, target: TVec3 };
    /**
     * keys spaced evenly in time into this many segments, instead of one every intervalMinutes
     */
    segmentCount?: number;
    /**
     * every key at this instant instead of the track's times, for a path without times of its own (a great circle), the camera moves while the time stands
     */
    fixedInstant?: number;
    /**
     * whether the earth is shown rotating (see EclipticTiltUtil.toQuaternion), the camera following the marker is turned with the globe at each key
     */
    rotatingEarth?: boolean;
}

/**
 * unit vector of a geographic position, same convention as the great circle segments in the KmlComponent
 */
const toUnitVector = (lon: number, lat: number): Vector3 => {
    const radLat = lat * GeoUtil.GRAD_TO_RAD;
    const radLon = -lon * GeoUtil.GRAD_TO_RAD;
    return new Vector3(Math.cos(radLon) * Math.cos(radLat), Math.sin(radLat), Math.sin(radLon) * Math.cos(radLat));
};

/**
 * position along a flight track over time
 *
 * @author deprojected
 * @since 05.12.2026
 */
export class FlightUtil {

    /**
     * route colors, assigned to added flights in turn
     */
    static readonly COLORS = [0xe6c84a, 0x4ac8e6, 0xe6744a, 0x8fe64a, 0xc87ae6, 0xffffff];

    /**
     * the first palette color not used by the given flights, cycling through the palette once all are in use
     */
    static nextColor(flights: IFlightTrack[]): number {
        const unused = FlightUtil.COLORS.find(color => !flights.some(f => f.color === color));
        return unused ?? FlightUtil.COLORS[flights.length % FlightUtil.COLORS.length];
    }

    /**
     * height of routes and markers above the surface (plus the scaled altitude of each point)
     */
    static readonly ROUTE_OFF_H = 0.001;

    /**
     * opacity of the route lines (and great circles), nearly opaque, so they keep their color over a bright globe (i.e. the atlas style)
     * every pixel is blended once (see LineStencilUtil), before that the overlapping joints of the dense segments made the lines nearly opaque anyway
     */
    static readonly ROUTE_OPACITY = 0.95;

    /**
     * label settings of flights that do not set their own
     */
    static readonly DEFAULT_LABEL: IFlightLabel = { visible: true, position: 50, length: 50 };

    /**
     * the label settings of a flight, defaults where not set
     * flights with the same flight number (i.e. several days of one route) would put their labels at the same place,
     * without an own position they are spread evenly along the route in order of departure: 50% for one, 33% and 67% for two, 25%, 50%, 75% for three, ...
     */
    static labelOf(flight: IFlightTrack, flights: IFlightTrack[] = [flight]): IFlightLabel {
        const sameNumber = flights.filter(f => f.name === flight.name).sort((a, b) => a.start - b.start || a.id.localeCompare(b.id));
        const index = Math.max(0, sameNumber.findIndex(f => f.id === flight.id));
        const count = Math.max(1, sameNumber.length);
        const position = Math.round((index + 1) / (count + 1) * 100);
        return { ...FlightUtil.DEFAULT_LABEL, position, ...flight.label };
    }

    /**
     * text of a flight's label, flight number and departure date (utc)
     */
    static toLabelText(flight: IFlightTrack): string {
        return `${flight.name} ${new Date(flight.start).toISOString().substring(0, 10)}`;
    }

    /**
     * the instant the flight has covered the given fraction (0..1) of its route's length, measured along the great circle segments
     * sample() at this instant gives the position at that fraction of the distance
     */
    static instantAtDistance(flight: ITrack, fraction: number): number {
        const { coordinates, times } = flight;
        const vectors = coordinates.map(([lon, lat]) => toUnitVector(lon, lat));
        const cumulative = [0];
        for (let i = 1; i < vectors.length; i++) {
            cumulative.push(cumulative[i - 1] + vectors[i - 1].angleTo(vectors[i]));
        }
        const total = cumulative[cumulative.length - 1];
        if (total <= 0) {
            return flight.start;
        }
        const target = Math.max(0, Math.min(1, fraction)) * total;
        for (let i = 1; i < cumulative.length; i++) {
            if (cumulative[i] >= target) {
                const segment = cumulative[i] - cumulative[i - 1];
                const t = segment > 0 ? (target - cumulative[i - 1]) / segment : 0;
                return times[i - 1] + (times[i] - times[i - 1]) * t;
            }
        }
        return flight.end;
    }

    /**
     * time span before and after an instant used to derive the heading of the marker
     */
    static readonly HEADING_SPAN_MS = 60 * 1000;

    /**
     * the flight's position at the given instant
     * before takeoff the start position is returned, after landing the end position
     * between track points the position follows the great circle (matches the dashed gaps drawn for sparse data, handles the antimeridian)
     */
    static sample(flight: ITrack, instant: number): IFlightSample {

        const { times, coordinates, start, end } = flight;
        const last = times.length - 1;

        if (instant <= start) {
            const [lon, lat, alt] = coordinates[0];
            return { lon, lat, alt, phase: 'before', fraction: 0 };
        }
        if (instant >= end) {
            const [lon, lat, alt] = coordinates[last];
            return { lon, lat, alt, phase: 'after', fraction: 1 };
        }

        // binary search for the segment, times[lo] <= instant < times[hi]
        let lo = 0;
        let hi = last;
        while (hi - lo > 1) {
            const mid = (lo + hi) >> 1;
            if (times[mid] <= instant) {
                lo = mid;
            } else {
                hi = mid;
            }
        }

        const t = (instant - times[lo]) / (times[hi] - times[lo] || 1);
        const [lonA, latA, altA] = coordinates[lo];
        const [lonB, latB, altB] = coordinates[hi];

        // spherical interpolation between the two points
        const vA = toUnitVector(lonA, latA);
        const vB = toUnitVector(lonB, latB);
        const angle = vA.angleTo(vB);
        let v: Vector3;
        if (angle < 1e-9) {
            v = vA;
        } else {
            const sin = Math.sin(angle);
            v = vA.multiplyScalar(Math.sin((1 - t) * angle) / sin).add(vB.multiplyScalar(Math.sin(t * angle) / sin));
        }

        return {
            lon: -Math.atan2(v.z, v.x) * GeoUtil.RAD_TO_GRAD,
            lat: Math.asin(Math.max(-1, Math.min(1, v.y))) * GeoUtil.RAD_TO_GRAD,
            alt: altA + (altB - altA) * t,
            phase: 'airborne',
            fraction: (instant - start) / (end - start),
        };

    }

    /**
     * scene position of a flight sample, same placement as the route in the KmlComponent
     */
    static toScenePosition(sample: Pick<IFlightSample, 'lon' | 'lat' | 'alt'>, degS: number, offH: number): Vector3 {
        const sphereCapGeo = GeoUtil.toSphereCapGeo(degS, offH + sample.alt * 0.000001);
        return GeoUtil.degToSphereCapPos(sample.lon - 180, sample.lat, sphereCapGeo);
    }

    /**
     * position, surface normal and direction of travel of a flight at the given instant
     * the heading is derived from the positions headingSpanMs before and after the instant (larger spans give a smoother heading)
     * forward is the zero vector when the heading can not be derived (a track standing still)
     */
    static toSceneFrame(flight: ITrack, instant: number, degS: number, offH: number, headingSpanMs: number = FlightUtil.HEADING_SPAN_MS): IFlightSceneFrame {

        const sample = FlightUtil.sample(flight, instant);
        const position = FlightUtil.toScenePosition(sample, degS, offH);
        const up = GeoUtil.degToSphereCapNrm(sample.lon - 180, sample.lat, GeoUtil.toSphereCapGeo(degS, offH)).normalize();

        // at the ends of the track, use the first / last span
        const span = Math.min(headingSpanMs, (flight.end - flight.start) / 2);
        const clamp = (t: number) => Math.max(flight.start, Math.min(flight.end, t));
        const tA = Math.min(clamp(instant - span), flight.end - 2 * span);
        const tB = Math.max(clamp(instant + span), flight.start + 2 * span);
        const posA = FlightUtil.toScenePosition(FlightUtil.sample(flight, tA), degS, offH);
        const posB = FlightUtil.toScenePosition(FlightUtil.sample(flight, tB), degS, offH);
        const direction = posB.sub(posA);
        const forward = direction.sub(up.clone().multiplyScalar(direction.dot(up)));
        if (forward.lengthSq() > 1e-16) {
            forward.normalize();
        } else {
            forward.set(0, 0, 0);
        }

        return { sample, position, up, forward };

    }

    /**
     * keys from the start to the end of a track (takeoff to landing of a flight, or along another path, see PathUtil), so that a rendered sequence moves along it
     * the instant advances linearly within each segment, so the marker moves at the speed recorded in the track
     * the camera targets the track's position at each key, the keyframe interpolation smooths the camera between keys
     */
    static createKeyframes(flight: ITrack, options: IFlightKeyframeOptions): IKeyframe[] {

        const { intervalMinutes, totalFrames, degS, cameraMode, distance, tilt, currentView, rotatingEarth = false, fixedInstant } = options;
        const duration = flight.end - flight.start;
        const segmentCount = options.segmentCount !== undefined
            ? Math.max(1, Math.round(options.segmentCount))
            : Math.max(1, Math.round(duration / (Math.max(1, intervalMinutes) * 60000)));
        const instants = Array.from({ length: segmentCount + 1 }, (_v, i) => flight.start + duration * i / segmentCount);

        // frames per segment, rounded so they add up to the total (at least one frame per segment)
        const frameCount = Math.max(segmentCount + 1, Math.round(totalFrames));
        const boundaries = instants.map((_v, i) => Math.round((frameCount - 1) * i / segmentCount));

        const radTilt = tilt * GeoUtil.GRAD_TO_RAD;
        // a smoother heading than the marker uses (at least +-10 min), so the camera does not swing with every turn (i.e. the climb-out after takeoff)
        const cameraHeadingSpanMs = Math.max(10 * 60000, intervalMinutes * 60000 / 2);
        let lastForward = new Vector3();

        return instants.map((trackInstant, i) => {

            // the place along the track comes from its own time, the key's instant may stand still
            const instant = fixedInstant ?? trackInstant;

            let position: TVec3 = currentView.position;
            let target: TVec3 = currentView.target;

            if (cameraMode !== 'current') {
                const frame = FlightUtil.toSceneFrame(flight, trackInstant, degS, FlightUtil.ROUTE_OFF_H, cameraHeadingSpanMs);
                let forward: Vector3;
                if (cameraMode === 'north') {
                    // towards a slightly higher latitude, valid for any curvature (on a flat disc north points to the center)
                    const { lon, lat, alt } = frame.sample;
                    const toNorth = lat < 89.9
                        ? FlightUtil.toScenePosition({ lon, lat: lat + 0.1, alt }, degS, FlightUtil.ROUTE_OFF_H).sub(frame.position)
                        : new Vector3();
                    forward = toNorth.sub(frame.up.clone().multiplyScalar(toNorth.dot(frame.up)));
                } else {
                    forward = frame.forward.lengthSq() > 0 ? frame.forward.clone() : lastForward.clone();
                }
                if (forward.lengthSq() < 1e-12) { // at a pole or without heading, any direction along the surface
                    forward = new Vector3(1, 0, 0).sub(frame.up.clone().multiplyScalar(frame.up.x));
                }
                forward.normalize();
                lastForward = forward;
                const camera = frame.position.clone()
                    .add(frame.up.clone().multiplyScalar(distance * Math.cos(radTilt)))
                    .add(forward.clone().multiplyScalar(-distance * Math.sin(radTilt)));
                // the route is placed in the geographic frame, which is tilted in the scene (see EclipticTiltUtil), the camera is in the scene
                const geoFrame = EclipticTiltUtil.toQuaternion(instant, degS, rotatingEarth);
                position = camera.applyQuaternion(geoFrame).toArray() as TVec3;
                target = frame.position.clone().applyQuaternion(geoFrame).toArray() as TVec3;
            }

            return {
                id: ObjectUtil.createId(),
                instant,
                degS,
                position: [...position] as TVec3,
                target: [...target] as TVec3,
                framesToNext: i < segmentCount ? Math.max(1, boundaries[i + 1] - boundaries[i]) : 1,
                mode: 'smooth',
                flight: flight.name,
                pathId: flight.id,
            };

        });

    }

}

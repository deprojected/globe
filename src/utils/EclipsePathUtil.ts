import { Body, GeoVector, KM_PER_AU, RotateVector, Rotation_EQJ_EQD, SiderealTime } from 'astronomy-engine';
import { ITrack } from '../components/types/IFlightTrack';
import { TLonLat } from './GreatCircleUtil';

/**
 * the earth as the WGS84 ellipsoid, equatorial and polar radius
 */
const EARTH_A_KM = 6378.137;
const EARTH_B_KM = 6356.752;
const MOON_RADIUS_KM = 1737.4;
const SUN_RADIUS_KM = 696000;
/**
 * points on the outline of the shadow's footprint
 */
const OUTLINE_POINTS = 72;
/**
 * the path is traced this long before and after the peak (no central eclipse lasts longer than about 3.5 hours on the earth), in this step
 */
const PATH_HALF_SPAN_MS = 3 * 3600000;
const PATH_STEP_MS = 60000;
const RAD = Math.PI / 180;
/**
 * paths kept, by their peak, a path takes a few hundred footprints
 */
const PATH_CACHE_SIZE = 16;
const pathCache = new Map<number, IEclipsePath>();

type TVec = [number, number, number];

const sub = (a: TVec, b: TVec): TVec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: TVec, b: TVec): TVec => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a: TVec, s: number): TVec => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a: TVec, b: TVec): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: TVec, b: TVec): TVec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const length = (a: TVec): number => Math.sqrt(dot(a, a));
const normalize = (a: TVec): TVec => scale(a, 1 / length(a));
/**
 * into the space where the earth is the unit sphere (the ellipsoid's axis is z, the axis of the equator of date)
 */
const toUnitEarth = (a: TVec): TVec => [a[0] / EARTH_A_KM, a[1] / EARTH_A_KM, a[2] / EARTH_B_KM];

/**
 * where the shadow of the moon falls on the earth at an instant
 */
export interface IShadowFootprint {
    /**
     * where the shadow's axis meets the earth, undefined where it misses (the shadow then only grazes the earth)
     */
    center?: TLonLat;
    /**
     * the outline of the full shadow (umbra, or antumbra in an annular eclipse) on the ground, as far as it lies on the earth, in order around the axis
     */
    outline: TLonLat[];
    /**
     * the outline as lines to draw: one closed ring while the shadow lies on the earth as a whole, open arcs where it runs off the earth's edge, split at the date line
     */
    edges: TLonLat[][];
}

/**
 * the track of a central solar eclipse on the ground: its center line and the northern and southern limits of totality (or annularity)
 * each as runs of points, split where they cross the date line
 */
export interface IEclipsePath {
    center: TLonLat[][];
    limits: TLonLat[][];
    /**
     * the center line in one piece (not split at the date line), with the instant the shadow's axis passes each point
     */
    centerPoints: TLonLat[];
    centerTimes: number[];
}

/**
 * the path of the moon's full shadow (umbra, or antumbra) on the earth in a solar eclipse
 * the shadow is a cone touching the sun and the moon (positions from astronomy-engine), intersected with the earth as the WGS84 ellipsoid
 * the cone's radius changes linearly along its axis and passes zero at its vertex, beyond which it continues as the antumbra, so total and annular eclipses are traced alike
 *
 * @author deprojected
 * @since 09.12.2026
 */
export class EclipsePathUtil {

    /**
     * the full shadow's footprint at an instant, undefined while it misses the earth (all but central solar eclipses)
     */
    static toFootprint(instant: number): IShadowFootprint | undefined {

        const date = new Date(instant);
        const toEquatorOfDate = (body: Body): TVec => {
            const v = RotateVector(Rotation_EQJ_EQD(date), GeoVector(body, date, true));
            return [v.x * KM_PER_AU, v.y * KM_PER_AU, v.z * KM_PER_AU];
        };
        const moon = toEquatorOfDate(Body.Moon);
        const sun = toEquatorOfDate(Body.Sun);

        // the shadow's axis runs from the sun through the moon, the radius shrinks by k per kilometer behind the moon
        const axis = sub(moon, sun);
        const distance = length(axis);
        const direction = normalize(axis);
        const k = (SUN_RADIUS_KM - MOON_RADIUS_KM) / distance;

        // the earth's rotation: the greenwich apparent sidereal time turns the equator of date into longitudes
        const siderealDeg = SiderealTime(date) * 15;
        const toLonLat = (p: TVec): TLonLat => {
            let lon = Math.atan2(p[1], p[0]) / RAD - siderealDeg;
            lon = ((lon + 540) % 360) - 180;
            // geodetic latitude on the ellipsoid
            const lat = Math.atan2(p[2] * (EARTH_A_KM * EARTH_A_KM) / (EARTH_B_KM * EARTH_B_KM), Math.hypot(p[0], p[1])) / RAD;
            return [lon, lat];
        };

        // the first point where the line a + u * b (u > 0, towards the earth) meets the ellipsoid
        const intersect = (a: TVec, b: TVec): TVec | undefined => {
            const ua = toUnitEarth(a);
            const ub = toUnitEarth(b);
            const qa = dot(ub, ub);
            const qb = 2 * dot(ua, ub);
            const qc = dot(ua, ua) - 1;
            const discriminant = qb * qb - 4 * qa * qc;
            if (discriminant < 0) {
                return undefined;
            }
            const u = (-qb - Math.sqrt(discriminant)) / (2 * qa);
            return u > 0 ? add(a, scale(b, u)) : undefined;
        };

        // two directions across the axis
        const helper: TVec = Math.abs(direction[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
        const across1 = normalize(cross(direction, helper));
        const across2 = cross(direction, across1);

        // the cone's lines: from the moon's limb, leaning inwards towards the vertex
        const hits: (TLonLat | undefined)[] = [];
        for (let i = 0; i < OUTLINE_POINTS; i++) {
            const angle = i / OUTLINE_POINTS * Math.PI * 2;
            const across = add(scale(across1, Math.cos(angle)), scale(across2, Math.sin(angle)));
            const point = intersect(add(moon, scale(across, MOON_RADIUS_KM)), sub(direction, scale(across, k)));
            hits.push(point ? toLonLat(point) : undefined);
        }
        const outline = hits.filter((hit): hit is TLonLat => hit !== undefined);
        if (outline.length === 0) {
            return undefined;
        }

        // closed when complete, else the arcs between the misses, starting after a miss so no arc is cut in two
        let edges: TLonLat[][];
        if (outline.length === OUTLINE_POINTS) {
            edges = EclipsePathUtil.splitAtDateLine([...outline, outline[0]]);
        } else {
            const start = hits.findIndex(hit => hit === undefined) + 1;
            const runs: TLonLat[][] = [[]];
            for (let i = 0; i < OUTLINE_POINTS; i++) {
                const hit = hits[(start + i) % OUTLINE_POINTS];
                if (hit) {
                    runs[runs.length - 1].push(hit);
                } else if (runs[runs.length - 1].length > 0) {
                    runs.push([]);
                }
            }
            edges = runs.flatMap(run => EclipsePathUtil.splitAtDateLine(run));
        }

        const center = intersect(moon, direction);
        return { center: center ? toLonLat(center) : undefined, outline, edges };

    }

    /**
     * the path of the eclipse peaking at the given instant (see EclipseUtil), traced around the peak
     * the limits are the points of the footprints farthest to either side of the center line's direction
     */
    static toPath(peak: number): IEclipsePath {
        let path = pathCache.get(peak);
        if (!path) {
            path = EclipsePathUtil.tracePath(peak);
            if (pathCache.size >= PATH_CACHE_SIZE) {
                pathCache.delete(pathCache.keys().next().value!);
            }
            pathCache.set(peak, path);
        }
        return path;
    }

    /**
     * the center line as a track over time (see ITrack), for labels and keys along it
     */
    static toTrack(id: string, name: string, peak: number): ITrack {
        const { centerPoints, centerTimes } = EclipsePathUtil.toPath(peak);
        return {
            id,
            name,
            coordinates: centerPoints.map(([lon, lat]) => [lon, lat, 0]),
            times: centerTimes,
            start: centerTimes[0] ?? peak,
            end: centerTimes[centerTimes.length - 1] ?? peak,
        };
    }

    private static tracePath(peak: number): IEclipsePath {

        const centers: TLonLat[] = [];
        const centerTimes: number[] = [];
        const north: TLonLat[] = [];
        const south: TLonLat[] = [];
        let previous: TLonLat | undefined;
        for (let instant = peak - PATH_HALF_SPAN_MS; instant <= peak + PATH_HALF_SPAN_MS; instant += PATH_STEP_MS) {
            const footprint = EclipsePathUtil.toFootprint(instant);
            const center = footprint?.center;
            if (!footprint || !center) {
                previous = undefined;
                continue;
            }
            centers.push(center);
            centerTimes.push(instant);
            const next = EclipsePathUtil.toFootprint(instant + PATH_STEP_MS)?.center ?? previous;
            if (next) {
                // the direction the shadow moves, in kilometers east and north, the limits lie across it
                const along = EclipsePathUtil.toLocalOffset(center, next);
                const sign = next === previous ? -1 : 1;
                const across: [number, number] = [-along[1] * sign, along[0] * sign];
                let left: TLonLat | undefined;
                let right: TLonLat | undefined;
                let leftMax = -Infinity;
                let rightMin = Infinity;
                footprint.outline.forEach(point => {
                    const offset = EclipsePathUtil.toLocalOffset(center, point);
                    const side = offset[0] * across[0] + offset[1] * across[1];
                    if (side > leftMax) {
                        leftMax = side;
                        left = point;
                    }
                    if (side < rightMin) {
                        rightMin = side;
                        right = point;
                    }
                });
                // left of the direction of travel is north for the usual west to east track, the names only tell the two limits apart
                if (left && right) {
                    north.push(left);
                    south.push(right);
                }
            }
            previous = center;
        }

        return {
            center: EclipsePathUtil.splitAtDateLine(centers),
            limits: [...EclipsePathUtil.splitAtDateLine(north), ...EclipsePathUtil.splitAtDateLine(south)],
            centerPoints: centers,
            centerTimes,
        };

    }

    /**
     * the offset from a to b in kilometers east and north, on a sphere, fine for the size of a footprint
     */
    static toLocalOffset(a: TLonLat, b: TLonLat): [number, number] {
        let dLon = b[0] - a[0];
        dLon = ((dLon + 540) % 360) - 180;
        const km = EARTH_A_KM * RAD;
        return [dLon * Math.cos(a[1] * RAD) * km, (b[1] - a[1]) * km];
    }

    /**
     * the width of the footprint across the given direction of travel (in kilometers east and north), for checks against published path widths
     */
    static toWidth(footprint: IShadowFootprint, along: [number, number]): number {
        const center = footprint.center!;
        const norm = Math.hypot(along[0], along[1]);
        const across: [number, number] = [-along[1] / norm, along[0] / norm];
        const sides = footprint.outline.map(point => {
            const offset = EclipsePathUtil.toLocalOffset(center, point);
            return offset[0] * across[0] + offset[1] * across[1];
        });
        return Math.max(...sides) - Math.min(...sides);
    }

    /**
     * runs of points, a new run wherever the line jumps across the date line
     */
    static splitAtDateLine(points: TLonLat[]): TLonLat[][] {
        const runs: TLonLat[][] = [];
        let run: TLonLat[] = [];
        points.forEach((point, index) => {
            if (index > 0 && Math.abs(point[0] - points[index - 1][0]) > 180) {
                runs.push(run);
                run = [];
            }
            run.push(point);
        });
        if (run.length > 0) {
            runs.push(run);
        }
        return runs.filter(r => r.length > 1);
    }

}

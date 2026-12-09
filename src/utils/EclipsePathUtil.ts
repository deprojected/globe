import { Body, GeoVector, KM_PER_AU, RotateVector, Rotation_EQJ_EQD, SiderealTime } from 'astronomy-engine';
import { ITrack } from '../components/types/IFlightTrack';
import { GreatCircleUtil, TLonLat } from './GreatCircleUtil';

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
const UMBRA_OUTLINE_POINTS = 72;
/**
 * the path is traced this long before and after the peak (no central eclipse lasts longer than about 3.5 hours on the earth), in this step
 */
const PATH_HALF_SPAN_MS = 3 * 3600000;
const PATH_STEP_MS = 60000;
/**
 * the half shadow is searched this long before and after the peak (it touches the earth up to about 3.3 hours either side), in this step
 */
const PENUMBRA_HALF_SPAN_MS = 3.5 * 3600000;
const PENUMBRA_STEP_MS = 2 * 60000;
/**
 * points on the outline of the half shadow's footprint, which is many times larger than the full shadow's
 */
const PENUMBRA_OUTLINE_POINTS = 180;
/**
 * neighbouring points of an outline farther apart than this on the ground get a line between them, at most this many times halved
 */
const REFINE_KM = 50;
const REFINE_DEPTH = 8;
/**
 * halvings that find where an open outline reaches the earth's edge
 */
const EDGE_BISECTIONS = 20;
/**
 * the track for keys starts this long before the shadow first touches the earth and ends this long after it has left
 */
const TRACK_MARGIN_MS = 5 * 60000;
const RAD = Math.PI / 180;
/**
 * longest step of drawn lines, in degrees (see densify), half the terrain grid (0.5 degrees)
 */
const DENSIFY_STEP_DEG = 0.25;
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
     * the track keys follow (see toTrack), with the instant of each point: the center line in one piece (not split at the date line),
     * extended in time at both ends from before the shadow touches the earth to after it has left, there it stays at the center line's ends
     * (the shadow moves fastest near the earth's edge, the place closest to its axis would move back and forth there)
     */
    trackPoints: TLonLat[];
    trackTimes: number[];
    /**
     * the center line in one piece, with the instant the shadow's axis meets each point
     */
    centerPoints: TLonLat[];
    centerTimes: number[];
    /**
     * from when to when the half shadow lies on the earth (the eclipse is seen partial somewhere), undefined if it never does
     */
    penumbraStart?: number;
    penumbraEnd?: number;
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
    /**
     * the shadow's cone at an instant, in kilometers in the equator of date, and the conversions onto the earth
     */
    private static toShadowCone(instant: number) {

        const date = new Date(instant);
        const toEquatorOfDate = (body: Body): TVec => {
            const v = RotateVector(Rotation_EQJ_EQD(date), GeoVector(body, date, true));
            return [v.x * KM_PER_AU, v.y * KM_PER_AU, v.z * KM_PER_AU];
        };
        const moon = toEquatorOfDate(Body.Moon);
        const sun = toEquatorOfDate(Body.Sun);

        // the shadow's axis runs from the sun through the moon
        const axis = sub(moon, sun);
        const distance = length(axis);
        const direction = normalize(axis);
        // where the eclipse has the magnitude m (the part of the sun's diameter covered), u kilometers behind the moon, lies Rm + k(m) * u from the axis:
        // the sun and the moon seen sd = Rs / (u + D) and sm = Rm / u in radius, d = Δ * D / (u * (u + D)) apart, m = (ss + sm - d) / (2 * ss) solved for Δ
        // m = 0 is the edge of the half shadow (penumbra), m = 1 the edge of the full shadow (umbra, beyond its vertex the antumbra of an annular eclipse)
        const toLean = (magnitude: number): number => (MOON_RADIUS_KM + (1 - 2 * magnitude) * SUN_RADIUS_KM) / distance;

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

        return { moon, direction, toLean, toLonLat, intersect };

    }

    /**
     * where the eclipse has the given magnitude at an instant: 1 (default) the full shadow, where it is seen total (or annular), 0 the edge of the half shadow, where it is seen partial at all
     * undefined while the line misses the earth; the large lines of lower magnitudes reach beyond the earth's edge (where the sun rises or sets eclipsed), those parts are left out
     */
    static toFootprint(instant: number, magnitude: number = 1): IShadowFootprint | undefined {

        const { moon, direction, toLean, toLonLat, intersect } = EclipsePathUtil.toShadowCone(instant);
        // the cone's lines lean inwards by k (towards the full shadow's vertex), outwards where k is negative
        const k = -toLean(magnitude);
        const outlinePoints = magnitude >= 1 ? UMBRA_OUTLINE_POINTS : PENUMBRA_OUTLINE_POINTS;

        // two directions across the axis
        const helper: TVec = Math.abs(direction[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
        const across1 = normalize(cross(direction, helper));
        const across2 = cross(direction, across1);

        // the cone's lines: from the moon's limb, leaning inwards towards the vertex (full shadow) or outwards (lower magnitudes)
        const hitAt = (angle: number): TLonLat | undefined => {
            const across = add(scale(across1, Math.cos(angle)), scale(across2, Math.sin(angle)));
            const point = intersect(add(moon, scale(across, MOON_RADIUS_KM)), sub(direction, scale(across, k)));
            return point ? toLonLat(point) : undefined;
        };
        const step = Math.PI * 2 / outlinePoints;
        const hits = Array.from({ length: outlinePoints }, (_v, i) => hitAt(i * step));
        const outline = hits.filter((hit): hit is TLonLat => hit !== undefined);
        if (outline.length === 0) {
            return undefined;
        }

        type TSample = { angle: number, point: TLonLat };
        const distanceKm = (a: TLonLat, b: TLonLat) => Math.hypot(...EclipsePathUtil.toLocalOffset(a, b));
        // more lines between neighbours far apart on the ground: near the earth's edge the lines meet it at a glancing angle, evenly spaced lines land far apart there
        const refine = (a: TSample, b: TSample, depth: number, into: TLonLat[]) => {
            if (depth >= REFINE_DEPTH || distanceKm(a.point, b.point) <= REFINE_KM) {
                return;
            }
            const angle = (a.angle + b.angle) / 2;
            const point = hitAt(angle);
            if (!point) {
                return;
            }
            const mid = { angle, point };
            refine(a, mid, depth + 1, into);
            into.push(point);
            refine(mid, b, depth + 1, into);
        };
        // the last line that still meets the earth between one that does and one that does not, where the sun rises or sets eclipsed
        const toEdge = (hitAngle: number, missAngle: number): TSample => {
            let hit: TSample = { angle: hitAngle, point: hitAt(hitAngle)! };
            let miss = missAngle;
            for (let i = 0; i < EDGE_BISECTIONS; i++) {
                const angle = (hit.angle + miss) / 2;
                const point = hitAt(angle);
                if (point) {
                    hit = { angle, point };
                } else {
                    miss = angle;
                }
            }
            return hit;
        };
        const toRun = (samples: TSample[]): TLonLat[] => {
            const run: TLonLat[] = [];
            samples.forEach((sample, index) => {
                if (index > 0) {
                    refine(samples[index - 1], sample, 0, run);
                }
                run.push(sample.point);
            });
            return run;
        };

        // closed when complete, else the arcs between the misses, from edge to edge, starting after a miss so no arc is cut in two
        let edges: TLonLat[][];
        if (outline.length === outlinePoints) {
            const samples = hits.map((point, i) => ({ angle: i * step, point: point! }));
            edges = EclipsePathUtil.splitAtDateLine(toRun([...samples, { angle: Math.PI * 2, point: samples[0].point }]));
        } else {
            const start = hits.findIndex(hit => hit === undefined) + 1;
            const runs: TSample[][] = [];
            let run: TSample[] | undefined;
            for (let i = start; i < start + outlinePoints; i++) {
                const angle = i * step;
                const point = hits[i % outlinePoints];
                if (point) {
                    if (!run) {
                        run = [toEdge(angle, angle - step)];
                        runs.push(run);
                    }
                    run.push({ angle, point });
                    if (!hits[(i + 1) % outlinePoints]) {
                        run.push(toEdge(angle, angle + step));
                        run = undefined;
                    }
                }
            }
            edges = runs.flatMap(samples => EclipsePathUtil.splitAtDateLine(toRun(samples)));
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
     * the center line as a track over time (see ITrack), for keys along it, starting and ending with the shadow off the earth (see IEclipsePath.trackPoints)
     */
    static toTrack(id: string, name: string, peak: number): ITrack {
        const { trackPoints, trackTimes } = EclipsePathUtil.toPath(peak);
        return {
            id,
            name,
            coordinates: trackPoints.map(([lon, lat]) => [lon, lat, 0]),
            times: trackTimes,
            start: trackTimes[0] ?? peak,
            end: trackTimes[trackTimes.length - 1] ?? peak,
        };
    }

    /**
     * the center line alone as a track (where the shadow's axis meets the earth), for the label
     */
    static toCenterTrack(id: string, name: string, peak: number): ITrack {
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
        // when the shadow is first and last on the earth (any part of it)
        let firstShadow: number | undefined;
        let lastShadow: number | undefined;
        const north: TLonLat[] = [];
        const south: TLonLat[] = [];
        let previous: TLonLat | undefined;
        for (let instant = peak - PATH_HALF_SPAN_MS; instant <= peak + PATH_HALF_SPAN_MS; instant += PATH_STEP_MS) {
            const footprint = EclipsePathUtil.toFootprint(instant);
            if (footprint) {
                firstShadow ??= instant;
                lastShadow = instant;
            }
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

        // the half shadow on the earth, coarser steps suffice to show its outline while it is there
        let penumbraStart: number | undefined;
        let penumbraEnd: number | undefined;
        for (let instant = peak - PENUMBRA_HALF_SPAN_MS; instant <= peak + PENUMBRA_HALF_SPAN_MS; instant += PENUMBRA_STEP_MS) {
            if (EclipsePathUtil.toFootprint(instant, 0)) {
                penumbraStart ??= instant - PENUMBRA_STEP_MS;
                penumbraEnd = instant + PENUMBRA_STEP_MS;
            }
        }

        // the track for keys: the center line, held at its ends from before the shadow touches the earth to after it has left
        const trackPoints: TLonLat[] = [...centers];
        const trackTimes: number[] = [...centerTimes];
        if (firstShadow !== undefined && lastShadow !== undefined && centers.length > 0) {
            trackPoints.unshift(centers[0]);
            trackTimes.unshift(firstShadow - TRACK_MARGIN_MS);
            trackPoints.push(centers[centers.length - 1]);
            trackTimes.push(lastShadow + TRACK_MARGIN_MS);
        }

        return {
            center: EclipsePathUtil.splitAtDateLine(centers),
            limits: [...EclipsePathUtil.splitAtDateLine(north), ...EclipsePathUtil.splitAtDateLine(south)],
            trackPoints,
            trackTimes,
            centerPoints: centers,
            centerTimes,
            penumbraStart,
            penumbraEnd,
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
     * points added along the great circle between neighbours farther apart than maxStepDeg, so straight segments between them stay on the ground
     * near the earth's edge (seen from the sun) the shadow meets the ground at a glancing angle, neighbours of its outline lie far apart there, and so do the center line's ends (the shadow moves fastest there)
     */
    static densify(points: TLonLat[], maxStepDeg: number = DENSIFY_STEP_DEG): TLonLat[] {
        const toUnit = ([lon, lat]: TLonLat): TVec => [Math.cos(lat * RAD) * Math.cos(lon * RAD), Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD)];
        const result: TLonLat[] = [];
        points.forEach((point, index) => {
            if (index > 0) {
                const a = toUnit(points[index - 1]);
                const b = toUnit(point);
                const angle = Math.acos(Math.max(-1, Math.min(1, dot(a, b))));
                const steps = Math.ceil(angle / RAD / maxStepDeg - 1e-9);
                for (let i = 1; i < steps; i++) {
                    // spherical interpolation
                    const t = i / steps;
                    const v = add(scale(a, Math.sin((1 - t) * angle) / Math.sin(angle)), scale(b, Math.sin(t * angle) / Math.sin(angle)));
                    result.push([Math.atan2(v[1], v[0]) / RAD, Math.asin(Math.max(-1, Math.min(1, v[2]))) / RAD]);
                }
            }
            result.push(point);
        });
        return result;
    }

    /**
     * runs of points that do not jump across the date line, densified first (see densify), the crossing itself is added to both runs, so the line has no gap there
     */
    static splitAtDateLine(points: TLonLat[]): TLonLat[][] {
        return GreatCircleUtil.splitAtAntimeridian(EclipsePathUtil.densify(points));
    }

}

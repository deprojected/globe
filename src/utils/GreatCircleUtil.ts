import { Vector3 } from "three";
import { IGreatCircle, IGreatCircleEnd } from "../components/types/IGreatCircle";
import { IRasterData } from "../raster/IRasterData";
import { GeoUtil } from "./GeoUtil";
import { GroundLabelUtil } from "./GroundLabelUtil";
import { ObjectUtil } from "./ObjectUtil";

const STORAGE_KEY = 'globe.greatCircles.v1';

const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/**
 * [lon, lat] in degrees
 */
export type TLonLat = [number, number];

/**
 * the two parts of a great circle, each as runs of positions that do not cross the antimeridian (lon stays within -180..180)
 */
export interface IGreatCirclePath {
    /**
     * from one end to the other, the short way
     */
    arc: TLonLat[][];
    /**
     * the rest of the circle, from the second end around to the first
     */
    rest: TLonLat[][];
}

const sanitizeEnd = (value: any): IGreatCircleEnd | undefined => {
    if (!value || typeof value.text !== 'string' || !isFiniteNumber(value.lon) || !isFiniteNumber(value.lat)) {
        return undefined;
    }
    return {
        text: value.text,
        lon: Math.max(-180, Math.min(180, value.lon)),
        lat: Math.max(-90, Math.min(90, value.lat)),
    };
};

/**
 * validate a stored great circle, undefined if it is not usable
 */
const sanitizeCircle = (value: any): IGreatCircle | undefined => {
    const from = sanitizeEnd(value?.from);
    const to = sanitizeEnd(value?.to);
    if (!from || !to || !GreatCircleUtil.isDefined(from, to)) {
        return undefined;
    }
    return {
        id: typeof value.id === 'string' ? value.id : ObjectUtil.createId(),
        from,
        to,
        visible: typeof value.visible === 'boolean' ? value.visible : true,
    };
};

/**
 * unit vector of a geographic position (only the directions matter here, not the scene's axes)
 */
const toUnit = (lon: number, lat: number): Vector3 => {
    const radLon = lon * GeoUtil.GRAD_TO_RAD;
    const radLat = lat * GeoUtil.GRAD_TO_RAD;
    return new Vector3(Math.cos(radLat) * Math.cos(radLon), Math.cos(radLat) * Math.sin(radLon), Math.sin(radLat));
};

const toLonLat = (v: Vector3): TLonLat => [
    Math.atan2(v.y, v.x) * GeoUtil.RAD_TO_GRAD,
    Math.asin(Math.max(-1, Math.min(1, v.z))) * GeoUtil.RAD_TO_GRAD,
];

/**
 * creation, geometry and persistence of great circles
 *
 * @author deprojected
 * @since 08.12.2026
 */
export class GreatCircleUtil {

    /**
     * mean earth radius, for the distance shown in the panel
     */
    static readonly EARTH_RADIUS_KM = 6371;
    /**
     * longest step along the circle, in degrees, finer than the terrain grid (0.5 degrees), so the line follows the ground
     */
    static readonly STEP_DEG = 0.1;
    /**
     * ends closer than this (or closer than this to opposite each other), in degrees, do not define a circle
     */
    static readonly MIN_ANGLE_DEG = 0.01;
    /**
     * after the water's sun glint (2), like flight routes: lines write depth, the additive glint drawn after them would be missing under them and they would show dark on it
     */
    static readonly LINE_RENDER_ORDER = 3;
    /**
     * the rest of the circle is this much as wide as the part between the ends (the route symbol's width)
     */
    static readonly REST_WIDTH_SHARE = 1 / 3;

    static readonly toUnit = toUnit;
    static readonly toLonLat = toLonLat;

    /**
     * angle between two positions, in degrees
     */
    static toAngleDeg(a: { lon: number, lat: number }, b: { lon: number, lat: number }): number {
        return toUnit(a.lon, a.lat).angleTo(toUnit(b.lon, b.lat)) * GeoUtil.RAD_TO_GRAD;
    }

    static toDistanceKm(a: { lon: number, lat: number }, b: { lon: number, lat: number }): number {
        return GreatCircleUtil.toAngleDeg(a, b) * GeoUtil.GRAD_TO_RAD * GreatCircleUtil.EARTH_RADIUS_KM;
    }

    /**
     * false where the ends are (almost) the same or (almost) opposite places, through which there is no single great circle
     */
    static isDefined(a: { lon: number, lat: number }, b: { lon: number, lat: number }): boolean {
        const angle = GreatCircleUtil.toAngleDeg(a, b);
        return angle > GreatCircleUtil.MIN_ANGLE_DEG && angle < 180 - GreatCircleUtil.MIN_ANGLE_DEG;
    }

    /**
     * positions along the circle, the short way from a to b and the rest from b around to a, split where they cross the antimeridian
     */
    static toPath(a: { lon: number, lat: number }, b: { lon: number, lat: number }, stepDeg = GreatCircleUtil.STEP_DEG): IGreatCirclePath {
        const ua = toUnit(a.lon, a.lat);
        const ub = toUnit(b.lon, b.lat);
        const angle = ua.angleTo(ub);
        // ua and side span the plane of the circle, side points from a toward b
        const side = ub.clone().sub(ua.clone().multiplyScalar(Math.cos(angle))).normalize();
        const along = (from: number, to: number): TLonLat[] => {
            const steps = Math.max(1, Math.ceil((to - from) * GeoUtil.RAD_TO_GRAD / stepDeg));
            const positions: TLonLat[] = [];
            for (let i = 0; i <= steps; i++) {
                const t = from + (to - from) * i / steps;
                positions.push(toLonLat(ua.clone().multiplyScalar(Math.cos(t)).addScaledVector(side, Math.sin(t))));
            }
            return positions;
        };
        // the ends exactly as picked, not as computed back from the vectors
        const arc = along(0, angle);
        arc[0] = [a.lon, a.lat];
        arc[arc.length - 1] = [b.lon, b.lat];
        const rest = along(angle, Math.PI * 2);
        rest[0] = [b.lon, b.lat];
        rest[rest.length - 1] = [a.lon, a.lat];
        return { arc: GreatCircleUtil.splitAtAntimeridian(arc), rest: GreatCircleUtil.splitAtAntimeridian(rest) };
    }

    /**
     * runs of positions that do not jump across the antimeridian, the crossing itself is added to both runs (at 180 and -180)
     */
    static splitAtAntimeridian(positions: TLonLat[]): TLonLat[][] {
        const runs: TLonLat[][] = [];
        let run: TLonLat[] = [];
        for (let i = 0; i < positions.length; i++) {
            const current = positions[i];
            if (i > 0) {
                const [lonA, latA] = positions[i - 1];
                const [lonB, latB] = current;
                if (Math.abs(lonB - lonA) > 180) {
                    // crossing eastward (lon wraps from 180 to -180) or westward
                    const edge = lonA > 0 ? 180 : -180;
                    const lonBUnwrapped = lonB + (lonA > 0 ? 360 : -360);
                    const f = (edge - lonA) / (lonBUnwrapped - lonA);
                    const lat = latA + (latB - latA) * f;
                    run.push([edge, lat]);
                    runs.push(run);
                    run = [[-edge, lat]];
                }
            }
            run.push(current);
        }
        if (run.length > 1) {
            runs.push(run);
        }
        return runs.filter(r => r.length > 1);
    }

    /**
     * positions in the geographic frame, on the terrain at the height of the labels' anchors (see GroundLabelUtil.toOffH), so a line meets the dots of the labels
     */
    static toScenePoints(run: TLonLat[], degS: number, rasterData: IRasterData | undefined, reliefHeight: number): Vector3[] {
        const baseGeo = GeoUtil.toSphereCapGeo(degS, 0);
        const sphereCapGeo = { ...baseGeo };
        return run.map(([lon, lat]) => {
            sphereCapGeo.scale = (baseGeo.radius + GroundLabelUtil.toOffH(lon, lat, rasterData, reliefHeight)) / baseGeo.radius;
            return GeoUtil.degToSphereCapPos(lon - 180, lat, sphereCapGeo);
        });
    }

    static create(from: IGreatCircleEnd, to: IGreatCircleEnd): IGreatCircle {
        return {
            id: ObjectUtil.createId(),
            from,
            to,
            visible: true,
        };
    }

    /**
     * stored great circles, invalid entries are dropped
     */
    static load(): IGreatCircle[] {
        try {
            const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '[]');
            return Array.isArray(stored) ? stored.map(sanitizeCircle).filter((c): c is IGreatCircle => c !== undefined) : [];
        } catch {
            return [];
        }
    }

    /**
     * @returns false if the circles could not be stored (i.e. the storage quota is exceeded)
     */
    static save(circles: IGreatCircle[]): boolean {
        try {
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify(circles));
            return true;
        } catch (error) {
            console.warn('failed to store great circles', error);
            return false;
        }
    }

    static readonly sanitize = sanitizeCircle;
    static readonly sanitizeEnd = sanitizeEnd;

}

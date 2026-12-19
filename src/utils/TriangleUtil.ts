import { IGreatCircleEnd } from "../components/types/IGreatCircle";
import { ITriangle } from "../components/types/ITriangle";
import { GeoUtil } from "./GeoUtil";
import { GreatCircleUtil, TLonLat } from "./GreatCircleUtil";
import { ObjectUtil } from "./ObjectUtil";

const STORAGE_KEY = 'globe.triangles.v1';

/**
 * corners lie on (almost) one great circle where the sine of every angle is below this (about 0.06 degrees), a thin triangle still has two larger angles
 */
const MIN_SIN_ANGLE = 0.001;

interface ILonLat {
    lon: number;
    lat: number;
}
type TCorners = readonly [ILonLat, ILonLat, ILonLat];

/**
 * the numbers of a spherical triangle, angles in degrees
 */
export interface ITriangleMeasures {
    /**
     * the angles at A, B and C
     */
    angles: [number, number, number];
    /**
     * the lengths of the sides AB, BC and CA
     */
    sidesKm: [number, number, number];
    /**
     * the spherical excess: the sum of the angles less 180 degrees
     */
    excess: number;
    /**
     * proportional to the excess: excess (in radians) times the square of the radius
     */
    areaKm2: number;
}

/**
 * validate a stored triangle, undefined if it is not usable
 */
const sanitizeTriangle = (value: any): ITriangle | undefined => {
    const corners: (IGreatCircleEnd | undefined)[] = Array.isArray(value?.corners) && value.corners.length === 3 ? value.corners.map(GreatCircleUtil.sanitizeEnd) : [];
    const [a, b, c] = corners;
    if (!a || !b || !c || !TriangleUtil.isDefined([a, b, c])) {
        return undefined;
    }
    return {
        id: typeof value.id === 'string' ? value.id : ObjectUtil.createId(),
        corners: [a, b, c],
        visible: typeof value.visible === 'boolean' ? value.visible : true,
    };
};

/**
 * creation, measures and persistence of spherical triangles, on a sphere of the mean earth radius (like the length of great circles)
 *
 * @author deprojected
 * @since 19.12.2026
 */
export class TriangleUtil {

    /**
     * the names of the corners, and their texts where no named place was picked
     */
    static readonly CORNER_NAMES = ['A', 'B', 'C'] as const;
    static readonly SIDE_NAMES = ['AB', 'BC', 'CA'] as const;

    /**
     * the angles, sides, excess and area
     * the excess is computed from the corners' directions (Van Oosterom and Strackee), not as the small difference of the angles, so it is exact for small triangles too
     */
    static toMeasures(corners: TCorners): ITriangleMeasures {
        const [a, b, c] = corners.map(corner => GreatCircleUtil.toUnit(corner.lon, corner.lat));
        // between the planes of the two sides meeting at p
        const toAngle = (p: typeof a, q: typeof a, r: typeof a) => p.clone().cross(q).angleTo(p.clone().cross(r)) * GeoUtil.RAD_TO_GRAD;
        const triple = Math.abs(a.dot(b.clone().cross(c)));
        const excess = 2 * Math.atan2(triple, 1 + a.dot(b) + b.dot(c) + c.dot(a));
        return {
            angles: [toAngle(a, b, c), toAngle(b, c, a), toAngle(c, a, b)],
            sidesKm: [GreatCircleUtil.toDistanceKm(corners[0], corners[1]), GreatCircleUtil.toDistanceKm(corners[1], corners[2]), GreatCircleUtil.toDistanceKm(corners[2], corners[0])],
            excess: excess * GeoUtil.RAD_TO_GRAD,
            areaKm2: excess * GreatCircleUtil.EARTH_RADIUS_KM ** 2,
        };
    }

    /**
     * false where two corners are (almost) the same or opposite places, or all three lie on (almost) one great circle
     */
    static isDefined(corners: TCorners): boolean {
        const [a, b, c] = corners;
        return GreatCircleUtil.isDefined(a, b) && GreatCircleUtil.isDefined(b, c) && GreatCircleUtil.isDefined(c, a)
            && TriangleUtil.toMeasures(corners).angles.some(angle => Math.sin(angle * GeoUtil.GRAD_TO_RAD) > MIN_SIN_ANGLE);
    }

    /**
     * the middle of the triangle, always inside of it
     */
    static toCenter(corners: TCorners): TLonLat {
        const [a, b, c] = corners.map(corner => GreatCircleUtil.toUnit(corner.lon, corner.lat));
        return GreatCircleUtil.toLonLat(a.add(b).add(c).normalize());
    }

    /**
     * an excess as text, in degrees from 1 degree on, in minutes and seconds below, in seconds below 1 minute
     */
    static formatExcess(excess: number): string {
        if (excess >= 1) {
            return `${excess.toFixed(2)}°`;
        }
        const seconds = excess * 3600;
        // by the rounded seconds, so there are never 60 of them
        const rounded = Math.round(seconds);
        if (rounded >= 3600) {
            return '1.00°';
        }
        if (rounded >= 60) {
            return `${Math.floor(rounded / 60)}' ${String(rounded % 60).padStart(2, '0')}"`;
        }
        return `${seconds.toFixed(seconds >= 10 ? 1 : seconds >= 0.1 ? 2 : 4)}"`;
    }

    /**
     * the sum of the angles, with as many decimals as it takes to tell it from 180 degrees
     */
    static formatSum(excess: number): string {
        const decimals = Math.max(2, Math.min(8, 1 - Math.floor(Math.log10(excess))));
        return `${(180 + excess).toFixed(decimals)}°`;
    }

    static formatArea(areaKm2: number): string {
        if (areaKm2 >= 1e6) {
            return `${(areaKm2 / 1e6).toFixed(2)} million km²`;
        }
        return `${areaKm2 >= 100 ? Math.round(areaKm2).toLocaleString('en-US') : areaKm2.toFixed(2)} km²`;
    }

    /**
     * the corners' texts, for lists
     */
    static toListText(triangle: ITriangle): string {
        return triangle.corners.map((corner, index) => corner.text.trim() || TriangleUtil.CORNER_NAMES[index]).join(' – ');
    }

    static create(corners: ITriangle['corners']): ITriangle {
        return {
            id: ObjectUtil.createId(),
            corners,
            visible: true,
        };
    }

    /**
     * stored triangles, invalid entries are dropped
     */
    static load(): ITriangle[] {
        try {
            const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '[]');
            return Array.isArray(stored) ? stored.map(sanitizeTriangle).filter((t): t is ITriangle => t !== undefined) : [];
        } catch {
            return [];
        }
    }

    /**
     * @returns false if the triangles could not be stored (i.e. the storage quota is exceeded)
     */
    static save(triangles: ITriangle[]): boolean {
        try {
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify(triangles));
            return true;
        } catch (error) {
            console.warn('failed to store triangles', error);
            return false;
        }
    }

}

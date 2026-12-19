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

/**
 * radius of the arc that marks an angle, as a share of the shorter side at the corner, and how it varies from triangle to triangle, so the arcs of overlapping triangles stay apart
 */
const ARC_SHARE = 0.22;
const ARC_FACTORS = [1, 0.8, 1.2];
/**
 * the arc keeps at least this share of the way to the opposite side clear (at a wide angle that side is close)
 */
const ARC_MAX_SHARE = 0.5;
/**
 * corners with the same text closer than this (degrees) are the same place, labelled once
 */
const SAME_PLACE_DEG = 0.2;

interface ILonLat {
    lon: number;
    lat: number;
}
type TCorners = readonly [ILonLat, ILonLat, ILonLat];
/**
 * the corners of one triangle of a strip
 */
export type TFaceCorners = [IGreatCircleEnd, IGreatCircleEnd, IGreatCircleEnd];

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
 * the mark of the angle at a corner: an arc from side to side, as runs that do not cross the antimeridian, and the middle of the arc, the number goes beyond it (see LeaderLabelComponent)
 */
export interface IAngleMark {
    arc: TLonLat[][];
    middle: TLonLat;
}

/**
 * validate a stored triangle, undefined if it is not usable
 */
const sanitizeTriangle = (value: any): ITriangle | undefined => {
    const corners: (IGreatCircleEnd | undefined)[] = Array.isArray(value?.corners) ? value.corners.map(GreatCircleUtil.sanitizeEnd) : [];
    const [a, b, c] = corners;
    if (!a || !b || !c || !TriangleUtil.isDefined([a, b, c])) {
        return undefined;
    }
    const triangle: ITriangle = {
        id: typeof value.id === 'string' ? value.id : ObjectUtil.createId(),
        corners: [a, b, c],
        joins: [],
        arcShown: typeof value.arcShown === 'boolean' ? value.arcShown : false,
        verticalsShown: typeof value.verticalsShown === 'boolean' ? value.verticalsShown : true,
        visible: typeof value.visible === 'boolean' ? value.visible : true,
    };
    // the strip as far as it is valid: each corner joined to a side that has one triangle yet
    for (let i = 3; i < corners.length; i++) {
        const corner = corners[i];
        const join = Array.isArray(value.joins) ? value.joins[i - 3] : undefined;
        const [from, to] = Array.isArray(join) ? join : [];
        const sharing = TriangleUtil.toFaces(triangle).filter(face => from !== to && face.includes(from) && face.includes(to)).length;
        if (!corner || sharing !== 1 || !TriangleUtil.isDefined([triangle.corners[from], triangle.corners[to], corner])) {
            break;
        }
        triangle.corners.push(corner);
        triangle.joins.push([from, to]);
    }
    return triangle;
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
    static toCornerName(index: number): string {
        return String.fromCharCode(65 + index % 26) + (index >= 26 ? Math.floor(index / 26) : '');
    }

    /**
     * the triangles of the strip, as the places of their corners in the corners, the side shared with one before them first
     */
    static toFaces({ joins }: Pick<ITriangle, 'joins'>): [number, number, number][] {
        return [[0, 1, 2], ...joins.map(([from, to], i): [number, number, number] => [from, to, i + 3])];
    }

    static toFaceCorners(triangle: ITriangle): TFaceCorners[] {
        return TriangleUtil.toFaces(triangle).map(([a, b, c]) => [triangle.corners[a], triangle.corners[b], triangle.corners[c]]);
    }

    /**
     * the sides of the strip, each once, the first between the first two corners (the baseline, see TriangleStripUtil.toSurvey)
     */
    static toSides(triangle: Pick<ITriangle, 'joins'>): [number, number][] {
        return TriangleUtil.toFaces(triangle).flatMap(([a, b, c], i): [number, number][] => i === 0 ? [[a, b], [b, c], [c, a]] : [[b, c], [c, a]]);
    }

    /**
     * the excess and the area of all triangles of the strip
     */
    static toTotals(triangle: ITriangle): Pick<ITriangleMeasures, 'excess' | 'areaKm2'> {
        const measures = TriangleUtil.toFaceCorners(triangle).map(TriangleUtil.toMeasures);
        return { excess: measures.reduce((sum, m) => sum + m.excess, 0), areaKm2: measures.reduce((sum, m) => sum + m.areaKm2, 0) };
    }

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
     * the marks of the angles at the corners
     * @param index of the triangle, the radius varies with it (see ARC_FACTORS)
     */
    static toAngleMarks(corners: TCorners, index = 0): IAngleMark[] {
        const units = corners.map(corner => GreatCircleUtil.toUnit(corner.lon, corner.lat));
        return units.map((p, i) => {
            const q = units[(i + 1) % 3];
            const r = units[(i + 2) % 3];
            const opposite = q.angleTo(r);
            const across = r.clone().addScaledVector(q, -q.dot(r)).normalize();
            let clear = Infinity;
            for (let step = 0; step <= 64; step++) {
                const t = opposite * step / 64;
                clear = Math.min(clear, p.angleTo(q.clone().multiplyScalar(Math.cos(t)).addScaledVector(across, Math.sin(t))));
            }
            const radius = Math.min(ARC_SHARE * ARC_FACTORS[index % ARC_FACTORS.length] * Math.min(p.angleTo(q), p.angleTo(r)), ARC_MAX_SHARE * clear);

            // directions on the ground at the corner: toward q, and at a right angle to it on the side of r
            const along = q.clone().addScaledVector(p, -p.dot(q)).normalize();
            const towardR = r.clone().addScaledVector(p, -p.dot(r)).normalize();
            const angle = along.angleTo(towardR);
            const side = towardR.clone().addScaledVector(along, -along.dot(towardR)).normalize();
            const at = (distance: number, turn: number): TLonLat => {
                const direction = along.clone().multiplyScalar(Math.cos(turn)).addScaledVector(side, Math.sin(turn));
                return GreatCircleUtil.toLonLat(p.clone().multiplyScalar(Math.cos(distance)).addScaledVector(direction, Math.sin(distance)));
            };
            // fine enough for a smooth arc, and to follow the ground
            const steps = Math.max(24, Math.ceil(angle * Math.sin(radius) * GeoUtil.RAD_TO_GRAD / GreatCircleUtil.STEP_DEG));
            const arc = Array.from({ length: steps + 1 }, (_, step) => at(radius, angle * step / steps));
            return {
                arc: GreatCircleUtil.splitAtAntimeridian(arc),
                middle: at(radius, angle / 2),
            };
        });
    }

    /**
     * the corner closest to the middle
     */
    static toCornerNearCenter<T extends ILonLat>(corners: readonly [T, T, T]): T {
        const [lon, lat] = TriangleUtil.toCenter(corners);
        return [...corners].sort((a, b) => GreatCircleUtil.toAngleDeg(a, { lon, lat }) - GreatCircleUtil.toAngleDeg(b, { lon, lat }))[0];
    }

    /**
     * per triangle and corner, whether the place gets its label: a place shared by visible triangles is labelled by the first of them only
     */
    static toLabelled(triangles: ITriangle[]): boolean[][] {
        const labelled: IGreatCircleEnd[] = [];
        return triangles.map(({ corners, visible }) => corners.map(corner => {
            if (!visible || labelled.some(other => other.text === corner.text && GreatCircleUtil.toAngleDeg(other, corner) < SAME_PLACE_DEG)) {
                return false;
            }
            labelled.push(corner);
            return true;
        }));
    }

    /**
     * an angle in decimal degrees, as needed in a formula: two decimals, three digits that count below 1°
     */
    static formatDegrees(degrees: number): string {
        const decimals = degrees > 0 && degrees < 1 ? Math.min(12, 2 - Math.floor(Math.log10(degrees))) : 2;
        return `${degrees.toFixed(decimals)}°`;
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

    static formatKm(km: number): string {
        return `${Math.round(km).toLocaleString('en-US')} km`;
    }

    static formatArea(areaKm2: number): string {
        if (areaKm2 >= 1e6) {
            return `${(areaKm2 / 1e6).toFixed(2)} million km²`;
        }
        return `${areaKm2 >= 100 ? Math.round(areaKm2).toLocaleString('en-US') : areaKm2.toFixed(2)} km²`;
    }

    /**
     * the corners' texts, for lists, of a strip the first and the last one
     */
    static toListText({ corners, joins }: ITriangle): string {
        const texts = corners.map((corner, index) => corner.text.trim() || TriangleUtil.toCornerName(index));
        return joins.length === 0 ? texts.join(' – ') : `${texts[0]} … ${texts[texts.length - 1]} · ${joins.length + 1} triangles`;
    }

    static create(corners: TFaceCorners): ITriangle {
        return {
            id: ObjectUtil.createId(),
            corners,
            joins: [],
            arcShown: false,
            verticalsShown: true,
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

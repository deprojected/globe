import { Vector3 } from "three";
import { IGreatCircleEnd } from "../components/types/IGreatCircle";
import { ITriangle } from "../components/types/ITriangle";
import { GeoUtil } from "./GeoUtil";
import { GreatCircleUtil } from "./GreatCircleUtil";
import { ITriangleMeasures, TriangleUtil } from "./TriangleUtil";

/**
 * places closer to a plane than this (the sine of the angle) count as on it, so triangles that only touch do not overlap
 */
const EPSILON = 1e-9;

/**
 * a place closer to a corner than this share of the baseline is taken for that corner (i.e. a second click there), it would only give a sliver
 */
const SAME_CORNER_SHARE = 0.02;

/**
 * why a corner can not be added to a strip: at another corner, inside of the strip, or no side it can be joined to without overlapping the strip
 */
export type TJoinRefusal = 'corner' | 'inside' | 'overlap';

/**
 * what a survey along the strip finds out, see TriangleStripUtil.toSurvey
 */
export interface ISurvey {
    areaKm2: number;
    /**
     * the radius by the excess: the square root of area / excess
     */
    radiusKm: number;
    /**
     * the distance from the middle of the first to the middle of the last triangle, worked out through the triangles, 0 for a single one
     */
    arcKm: number;
}

/**
 * the survey of a strip as placed on the globe
 */
export interface IStripSurvey extends ISurvey {
    /**
     * the excess of all triangles, in degrees
     */
    excess: number;
    /**
     * none for a single triangle
     */
    arc?: {
        from: { lon: number, lat: number };
        to: { lon: number, lat: number };
        lengthKm: number;
        /**
         * the angle between the verticals at the ends: what the stars tell, on one meridian the difference of the latitudes
         */
        verticalsDeg: number;
        /**
         * the radius by the arc: length / angle
         */
        radiusKm: number;
    };
}

/**
 * true where the sides pq and rs cross, not where they only meet at an end
 */
const isCrossing = (p: Vector3, q: Vector3, r: Vector3, s: Vector3): boolean => {
    const pq = p.clone().cross(q);
    const rs = r.clone().cross(s);
    const meeting = pq.clone().cross(rs);
    if (meeting.length() < EPSILON) {
        return false;
    }
    meeting.normalize();
    const isWithin = (from: Vector3, to: Vector3, normal: Vector3, place: Vector3) => from.clone().cross(place).dot(normal) > EPSILON && place.clone().cross(to).dot(normal) > EPSILON;
    return [meeting, meeting.clone().negate()].some(place => isWithin(p, q, pq, place) && isWithin(r, s, rs, place));
};

/**
 * true where a place lies inside of a triangle, not on its sides
 */
const isInside = (corners: readonly Vector3[], place: Vector3): boolean => corners.every((corner, i) => {
    const normal = corner.clone().cross(corners[(i + 1) % 3]);
    return normal.dot(place) * normal.dot(corners[(i + 2) % 3]) > 0 && Math.abs(normal.dot(place)) > EPSILON;
});

/**
 * the strip of triangles a triangle grows into: where the next corner is joined, and the survey along it, which finds the radius of the earth as arc measurements did
 *
 * @author deprojected
 * @since 19.12.2026
 */
export class TriangleStripUtil {

    /**
     * the side the next corner is joined to, forming another triangle: of the outer sides where that triangle does not overlap the strip the one giving the best angles, i.e. the largest smallest angle
     */
    static toJoin(triangle: ITriangle, corner: { lon: number, lat: number }): [number, number] | TJoinRefusal {
        const { corners } = triangle;
        const sameDeg = Math.max(GreatCircleUtil.MIN_ANGLE_DEG, SAME_CORNER_SHARE * GreatCircleUtil.toAngleDeg(corners[0], corners[1]));
        if (corners.some(other => GreatCircleUtil.toAngleDeg(other, corner) < sameDeg)) {
            return 'corner';
        }
        const faces = TriangleUtil.toFaces(triangle);
        const sides = TriangleUtil.toSides(triangle);
        const units = corners.map(({ lon, lat }) => GreatCircleUtil.toUnit(lon, lat));
        const place = GreatCircleUtil.toUnit(corner.lon, corner.lat);
        if (faces.some(face => isInside(face.map(i => units[i]), place))) {
            return 'inside';
        }
        let best: { side: [number, number], smallest: number } | undefined;
        sides.forEach(([a, b]) => {
            const touching = faces.filter(face => face.includes(a) && face.includes(b));
            if (touching.length !== 1 || !TriangleUtil.isDefined([corners[a], corners[b], corner])) {
                return;
            }
            // on the other side than the triangle already there
            const normal = units[a].clone().cross(units[b]);
            const opposite = units[touching[0].find(i => i !== a && i !== b)!];
            if (normal.dot(place) * normal.dot(opposite) >= 0) {
                return;
            }
            const joined = [units[a], units[b], place];
            const overlaps = units.some((unit, i) => i !== a && i !== b && isInside(joined, unit))
                || sides.some(([r, s]) => [a, b].some(end => r !== end && s !== end && isCrossing(units[end], place, units[r], units[s])));
            const smallest = Math.min(...TriangleUtil.toMeasures([corners[a], corners[b], corner]).angles);
            if (!overlaps && (!best || smallest > best.smallest)) {
                best = { side: [a, b], smallest };
            }
        });
        return best?.side ?? 'overlap';
    }

    /**
     * the strip with another corner, joined to the given side (see toJoin)
     */
    static extend(triangle: ITriangle, corner: IGreatCircleEnd, side: [number, number]): ITriangle {
        return { ...triangle, corners: [...triangle.corners, corner], joins: [...triangle.joins, side] };
    }

    /**
     * the strip without its last corner, at least a triangle
     */
    static shorten(triangle: ITriangle): ITriangle {
        return triangle.joins.length === 0 ? triangle : { ...triangle, corners: triangle.corners.slice(0, -1), joins: triangle.joins.slice(0, -1) };
    }

    /**
     * the survey with the numbers a surveyor would measure on the globe: the baseline, the angles of the triangles, and the angle between the verticals at the ends of the arc
     */
    static toStripSurvey(triangle: ITriangle): IStripSurvey {
        const corners = TriangleUtil.toFaceCorners(triangle);
        const measures = corners.map(TriangleUtil.toMeasures);
        const survey = TriangleStripUtil.toSurvey(measures[0].sidesKm[0], TriangleUtil.toFaces(triangle), measures);
        const excess = measures.reduce((sum, m) => sum + m.excess, 0);
        const [from, to] = [corners[0], corners[corners.length - 1]].map(TriangleUtil.toCenter).map(([lon, lat]) => ({ lon, lat }));
        if (corners.length === 1 || !GreatCircleUtil.isDefined(from, to)) {
            return { ...survey, excess };
        }
        const verticalsDeg = GreatCircleUtil.toAngleDeg(from, to);
        return { ...survey, excess, arc: { from, to, lengthKm: survey.arcKm, verticalsDeg, radiusKm: survey.arcKm / (verticalsDeg * GeoUtil.GRAD_TO_RAD) } };
    }

    /**
     * a survey along the strip: nothing but the length of one side (the baseline, between the first two corners) and the angles of the triangles go in, no radius is assumed
     * the angles of a spherical triangle tell how long its sides are as seen from the center, the baseline gives the first triangle its scale, the side each further one shares hands the scale on
     */
    static toSurvey(baselineKm: number, faces: number[][], measures: Pick<ITriangleMeasures, 'angles' | 'excess'>[]): ISurvey {
        const lengths = new Map<string, number>();
        const toKey = (a: number, b: number) => `${Math.min(a, b)}-${Math.max(a, b)}`;
        lengths.set(toKey(0, 1), baselineKm);
        // the corners on a sphere of radius 1, as the angles place them
        const places: Vector3[] = [new Vector3(1, 0, 0)];

        let areaKm2 = 0;
        let excessSum = 0;
        faces.forEach((face, f) => {
            const angles = measures[f].angles.map(angle => angle * GeoUtil.GRAD_TO_RAD);
            const excess = measures[f].excess * GeoUtil.GRAD_TO_RAD;
            // the side opposite of corner i, in radians, from the three angles alone (written with the excess, which keeps it exact for small triangles)
            const sides = angles.map((angle, i) => 2 * Math.asin(Math.min(1, Math.sqrt(Math.max(0, Math.sin(excess / 2) * Math.sin(angle - excess / 2) / (Math.sin(angles[(i + 1) % 3]) * Math.sin(angles[(i + 2) % 3])))))));
            const [a, b, c] = face;
            const scaleKm = lengths.get(toKey(a, b))! / sides[2];
            lengths.set(toKey(b, c), scaleKm * sides[0]);
            lengths.set(toKey(c, a), scaleKm * sides[1]);
            areaKm2 += excess * scaleKm ** 2;
            excessSum += excess;

            if (f === 0) {
                places[b] = new Vector3(Math.cos(sides[2]), Math.sin(sides[2]), 0);
            }
            const along = places[b].clone().addScaledVector(places[a], -places[a].dot(places[b])).normalize();
            const across = places[a].clone().cross(along);
            // away from the triangle already at this side
            const before = faces.slice(0, f).find(other => other.includes(a) && other.includes(b));
            if (before && across.dot(places[before.find(i => i !== a && i !== b)!]) > 0) {
                across.negate();
            }
            const direction = along.multiplyScalar(Math.cos(angles[0])).addScaledVector(across, Math.sin(angles[0]));
            places[c] = places[a].clone().multiplyScalar(Math.cos(sides[1])).addScaledVector(direction, Math.sin(sides[1]));
        });

        const radiusKm = Math.sqrt(areaKm2 / excessSum);
        const toMiddle = (face: number[]) => face.reduce((sum, i) => sum.add(places[i]), new Vector3()).normalize();
        return { areaKm2, radiusKm, arcKm: faces.length > 1 ? radiusKm * toMiddle(faces[0]).angleTo(toMiddle(faces[faces.length - 1])) : 0 };
    }

}

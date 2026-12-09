import { Line } from '@react-three/drei';
import { invalidate } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import { Quaternion, Vector3 } from 'three';
import { EclipticTiltUtil } from '../utils/EclipticTiltUtil';
import { GeoUtil } from '../utils/GeoUtil';

export interface IAxisProps {
    instant: number;
    degS: number;
}

/**
 * the earth's axis on the globe: solid, cool white, through both poles, with the ecliptic ring and the angle between the axis and the ecliptic pole
 */
const GLOBE_COLOR = 0xcfe3ff;
/**
 * the flat disc shows no axis, only the sun's daily path around the disc center: dashed, sun yellow, with an open arrowhead in the direction the sun moves
 */
const FLAT_COLOR = 0xffd36b;
/**
 * length of the axis beyond the poles, relative to the cap radius
 */
const EXTENSION = 0.3;
/**
 * the flat style is not drawn while the sun is farther than this (it moves out to infinity towards the full globe, where the flat style is faded out anyway)
 */
const FLAT_MAX_SUN_DISTANCE = 50;
const SEGMENTS = 128;
/**
 * length of the open segment in the sun's path, just ahead of the arrowhead
 */
const PATH_GAP = 0.1;
const UP = new Vector3(0, 1, 0);

/**
 * an open arrowhead as two lines meeting at the tip, lying in the plane of direction and side
 * @param tip where the arrow points to
 * @param direction the way the arrow points, unit length
 * @param side perpendicular to direction, unit length
 * @param length how far the two lines reach back from the tip
 * @param width how far apart the two line ends are
 */
const toChevron = (tip: Vector3, direction: Vector3, side: Vector3, length: number, width: number): Vector3[] => {
    const back = tip.clone().addScaledVector(direction, -length);
    return [
        back.clone().addScaledVector(side, width / 2),
        tip.clone(),
        back.clone().addScaledVector(side, -width / 2),
    ];
};

/**
 * a circle around an axis through a center
 */
const toCircle = (center: Vector3, normal: Vector3, radius: number): Vector3[] => {
    const u = new Vector3().crossVectors(normal, Math.abs(normal.x) < 0.9 ? new Vector3(1, 0, 0) : new Vector3(0, 0, 1)).normalize().multiplyScalar(radius);
    const v = new Vector3().crossVectors(normal, u);
    const points: Vector3[] = [];
    for (let i = 0; i <= SEGMENTS; i++) {
        const a = i / SEGMENTS * Math.PI * 2;
        points.push(center.clone().addScaledVector(u, Math.cos(a)).addScaledVector(v, Math.sin(a)));
    }
    return points;
};

/**
 * the axis of the geographic frame (its y axis, through the north pole and the center of the sphere cap), drawn in the frame of the globe
 * placed inside the tilted group of the scene, so it leans with the globe (see EclipticTiltUtil)
 *
 * @author deprojected
 * @since 08.12.2026
 */
function AxisComponent(props: IAxisProps) {

    const { instant, degS } = props;

    const globeShare = GeoUtil.toGlobeShare(degS);
    const flatShare = 1 - globeShare;

    const globe = useMemo(() => {
        if (globeShare <= 0) {
            return undefined;
        }
        const sphereCapGeo = GeoUtil.toSphereCapGeo(degS, 0);
        const extension = sphereCapGeo.radius * EXTENSION;
        const center = new Vector3(0, sphereCapGeo.center, 0);
        const northY = GeoUtil.degToSphereCapPos(0, 90, sphereCapGeo).y;
        // the south pole on the full globe, the center of the opening of a partial cap
        const southY = GeoUtil.degToSphereCapPos(0, -90, sphereCapGeo).y;
        const top = new Vector3(0, northY + extension, 0);
        const bottom = new Vector3(0, southY - extension, 0);

        const pole = GeoUtil.getEclipticPole(instant);
        const ringRadius = sphereCapGeo.radius * (1 + EXTENSION * 0.5);
        const ring = toCircle(center, pole, ringRadius);
        // the ecliptic pole, as a short stub beyond the ring's height, and the angle between it and the axis
        const arcRadius = sphereCapGeo.radius * (1 + EXTENSION * 0.7);
        const stub = [center.clone().addScaledVector(pole, sphereCapGeo.radius), center.clone().addScaledVector(pole, sphereCapGeo.radius + extension)];
        const arc: Vector3[] = [];
        const turn = new Quaternion().setFromUnitVectors(UP, pole);
        for (let i = 0; i <= 16; i++) {
            const step = new Quaternion().slerp(turn, i / 16);
            arc.push(center.clone().addScaledVector(UP.clone().applyQuaternion(step), arcRadius));
        }

        // the vertical plane through the axis, as its line in the ecliptic, and the angle from it to the sun (see EclipticTiltUtil.toAxisPlane)
        const { lean, sun } = EclipticTiltUtil.toAxisPlane(instant);
        // the half of the line nearer the sun, the angle is measured from there to the sun
        const from = sun.dot(lean) >= 0 ? lean.clone() : lean.clone().negate();
        // the line and the sun ray both run from the surface to just beyond the ring
        const toRay = (direction: Vector3) => [center.clone().addScaledVector(direction, sphereCapGeo.radius), center.clone().addScaledVector(direction, ringRadius * 1.08)];
        const leanLine = toRay(from);
        const sunRay = toRay(sun);
        const sunArc: Vector3[] = [];
        const sweep = new Quaternion().setFromUnitVectors(from, sun);
        for (let i = 0; i <= 32; i++) {
            const step = new Quaternion().slerp(sweep, i / 32);
            sunArc.push(center.clone().addScaledVector(from.clone().applyQuaternion(step), ringRadius));
        }

        // the arrowhead at the north end, in the vertical plane through the axis (spanned by the axis and the lean line)
        const side = lean.clone().addScaledVector(UP, -lean.dot(UP));
        if (side.lengthSq() < 1e-8) {
            side.set(1, 0, 0);
        }
        const tipSize = sphereCapGeo.radius * 0.06;
        const tip = toChevron(top, UP, side.normalize(), tipSize, tipSize);

        return { axis: [bottom, top], tip, ring, stub, arc, leanLine, sunRay, sunArc };
    }, [instant, degS, globeShare > 0]);

    const flat = useMemo(() => {
        if (flatShare <= 0) {
            return undefined;
        }
        const sun = GeoUtil.toSunFePosition(instant, degS);
        if (!Number.isFinite(sun.length()) || sun.length() > FLAT_MAX_SUN_DISTANCE) {
            return undefined;
        }

        // the sun circles the axis once a day at its current height (the construction of the sun position is symmetric around the axis)
        const pathRadius = Math.hypot(sun.x, sun.z);

        // an arrowhead opposite the sun, pointing the way the sun moves, lying in the plane of the path
        const later = GeoUtil.toSunFePosition(instant + 600000, degS);
        const sense = Math.sign(new Vector3().crossVectors(sun, later).y) || 1;
        const arrowPos = new Vector3(-sun.x, sun.y, -sun.z);
        const tangent = new Vector3().crossVectors(UP, arrowPos).normalize().multiplyScalar(sense);
        const radial = new Vector3(arrowPos.x, 0, arrowPos.z).normalize();
        const arrow = toChevron(arrowPos, tangent, radial, 0.06, 0.06);

        // the path ends at the arrowhead and starts a short gap ahead of it, like a circular arrow
        // the angle grows against the direction of UP x position, so the sun moves towards smaller angles when sense is positive
        const step = -sense;
        const arrowAngle = Math.atan2(arrowPos.z, arrowPos.x);
        const gapAngle = Math.min(Math.PI / 4, PATH_GAP / pathRadius);
        // from the start of the path, a gap ahead of the arrowhead, once around in the sun's direction to the arrowhead
        const path: Vector3[] = [];
        for (let i = 0; i <= SEGMENTS; i++) {
            const a = arrowAngle + step * (gapAngle + i / SEGMENTS * (Math.PI * 2 - gapAngle));
            path.push(new Vector3(Math.cos(a) * pathRadius, sun.y, Math.sin(a) * pathRadius));
        }
        return { path, arrow, pathRadius };
    }, [instant, degS, flatShare > 0]);

    // the canvas renders on demand
    useEffect(() => {
        invalidate();
    }, [globe, flat, globeShare]);

    return (
        <group frustumCulled={false}>
            {
                globe ? <group>
                    <Line points={globe.axis} color={GLOBE_COLOR} lineWidth={2} transparent={true} opacity={0.9 * globeShare} renderOrder={3} />
                    <Line points={globe.tip} color={GLOBE_COLOR} lineWidth={2} transparent={true} opacity={0.9 * globeShare} renderOrder={3} />
                    <Line points={globe.ring} color={GLOBE_COLOR} lineWidth={1} transparent={true} opacity={0.35 * globeShare} dashed={true} dashSize={0.03} gapSize={0.03} renderOrder={3} />
                    <Line points={globe.stub} color={GLOBE_COLOR} lineWidth={1} transparent={true} opacity={0.5 * globeShare} dashed={true} dashSize={0.02} gapSize={0.02} renderOrder={3} />
                    <Line points={globe.arc} color={GLOBE_COLOR} lineWidth={1} transparent={true} opacity={0.6 * globeShare} renderOrder={3} />
                    <Line points={globe.leanLine} color={GLOBE_COLOR} lineWidth={1} transparent={true} opacity={0.9 * globeShare} renderOrder={3} />
                    <Line points={globe.sunRay} color={GLOBE_COLOR} lineWidth={1} transparent={true} opacity={0.5 * globeShare} dashed={true} dashSize={0.02} gapSize={0.02} renderOrder={3} />
                    <Line points={globe.sunArc} color={GLOBE_COLOR} lineWidth={1} transparent={true} opacity={0.6 * globeShare} renderOrder={3} />
                </group> : null
            }
            {
                flat ? <group>
                    <Line points={flat.path} color={FLAT_COLOR} lineWidth={1} transparent={true} opacity={0.35 * flatShare} dashed={true} dashSize={0.03} gapSize={0.03} renderOrder={3} />
                    <Line points={flat.arrow} color={FLAT_COLOR} lineWidth={1} transparent={true} opacity={0.35 * flatShare} renderOrder={3} />
                </group> : null
            }
        </group>
    );

}

export default AxisComponent;

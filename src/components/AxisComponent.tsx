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
 * the flat disc shows no axis, only the sun's daily path around the disc center: dashed, sun yellow, with an arrow in the direction the sun moves
 */
const FLAT_COLOR = 0xffd36b;
/**
 * curvature range in which the globe style fades in (and the flat style out), there is no physical breakpoint in between
 */
const FADE_DEG_S_A = 60;
const FADE_DEG_S_B = 120;
/**
 * length of the axis beyond the poles, relative to the cap radius
 */
const EXTENSION = 0.3;
/**
 * the flat style is not drawn while the sun is farther than this (it moves out to infinity towards the full globe, where the flat style is faded out anyway)
 */
const FLAT_MAX_SUN_DISTANCE = 50;
const SEGMENTS = 128;
const UP = new Vector3(0, 1, 0);

/**
 * share of the globe style at a curvature, 0 up to FADE_DEG_S_A, 1 from FADE_DEG_S_B
 */
const toGlobeShare = (degS: number): number => {
    const t = Math.min(1, Math.max(0, (Math.abs(degS) - FADE_DEG_S_A) / (FADE_DEG_S_B - FADE_DEG_S_A)));
    return t * t * (3 - 2 * t);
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

    const globeShare = toGlobeShare(degS);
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

        return { axis: [bottom, top], tip: top, ring, stub, arc, tipSize: sphereCapGeo.radius * 0.04, leanLine, sunRay, sunArc };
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
        const path = toCircle(new Vector3(0, sun.y, 0), UP, pathRadius);

        // an arrow opposite the sun, pointing the way the sun moves
        const later = GeoUtil.toSunFePosition(instant + 600000, degS);
        const sense = Math.sign(new Vector3().crossVectors(sun, later).y) || 1;
        const arrowPos = new Vector3(-sun.x, sun.y, -sun.z);
        const tangent = new Vector3().crossVectors(UP, arrowPos).normalize().multiplyScalar(sense);
        const arrowRotation = new Quaternion().setFromUnitVectors(UP, tangent);
        return { path, arrowPos, arrowRotation, pathRadius };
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
                    <mesh position={globe.tip} renderOrder={3}>
                        <coneGeometry args={[globe.tipSize * 0.4, globe.tipSize, 16]} />
                        <meshBasicMaterial color={GLOBE_COLOR} transparent={true} opacity={0.9 * globeShare} />
                    </mesh>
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
                    <mesh position={flat.arrowPos} quaternion={flat.arrowRotation} renderOrder={3}>
                        <coneGeometry args={[0.015, 0.05, 16]} />
                        <meshBasicMaterial color={FLAT_COLOR} transparent={true} opacity={0.8 * flatShare} />
                    </mesh>
                </group> : null
            }
        </group>
    );

}

export default AxisComponent;

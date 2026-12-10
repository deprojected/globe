import { Line } from '@react-three/drei';
import { invalidate, useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { CanvasTexture, LinearFilter, Mesh, PerspectiveCamera, SRGBColorSpace, Vector3 } from 'three';
import { FONT_FAMILY } from '../utils/FontUtil';
import { GeoUtil } from '../utils/GeoUtil';
import { LineShapeUtil } from '../utils/LineShapeUtil';

export interface IAxisProps {
    instant: number;
    degS: number;
}

/**
 * the earth's axis on the globe: solid, cool white, through both poles, labeled N and S at its ends, with the ecliptic ring and the ecliptic pole
 */
const GLOBE_COLOR = 0xcfe3ff;
/**
 * the letters at the ends of the axis keep this size on screen, a share of the view's height
 */
const LABEL_SCALE = 0.03;
/**
 * the letters sit this far beyond the ends of the axis, relative to the cap radius
 */
const LABEL_OFFSET = 0.05;
/**
 * sun yellow: the sun's direction line on the globe (dashed like the moon's, see MoonComponent)
 * and the sun's daily path around the disc center on the flat disc, which shows no axis (dashed, with an open arrowhead in the direction the sun moves)
 */
const SUN_COLOR = 0xffd36b;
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
 * a letter drawn onto a square canvas, in the color of the axis with a soft shadow, readable on the day and the night side
 */
const createLetterTexture = (letter: string): CanvasTexture => {
    const size = 64;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext('2d')!;
    context.font = `${size * 0.7}px ${FONT_FAMILY}`;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillStyle = `#${GLOBE_COLOR.toString(16).padStart(6, '0')}`;
    context.shadowColor = 'rgba(0, 0, 0, 0.8)';
    context.shadowBlur = 6;
    context.fillText(letter, size / 2, size / 2);
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.minFilter = LinearFilter;
    texture.generateMipmaps = false;
    return texture;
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
        // the ecliptic pole, as a short stub beyond the ring's height
        const stub = [center.clone().addScaledVector(pole, sphereCapGeo.radius), center.clone().addScaledVector(pole, sphereCapGeo.radius + extension)];

        // the sun's direction, like the moon's (see MoonComponent): from the point where the sun is in zenith to its constructed position, at most GeoUtil.DIRECTION_LINE_MAX_DISTANCE long
        const [lon, lat] = GeoUtil.getSubsolarPoint(instant);
        const sunLine = [GeoUtil.degToSphereCapPos(lon - 180, lat, sphereCapGeo), GeoUtil.toSunScenePosition(instant, degS)];

        // the letters just beyond the ends of the axis
        const labelOffset = sphereCapGeo.radius * LABEL_OFFSET;
        const north = top.clone().addScaledVector(UP, labelOffset);
        const south = bottom.clone().addScaledVector(UP, -labelOffset);

        return { axis: [bottom, top], north, south, ring, stub, sunLine };
    }, [instant, degS, globeShare > 0]);

    const letters = useMemo(() => ({ north: createLetterTexture('N'), south: createLetterTexture('S') }), []);
    useEffect(() => () => {
        letters.north.dispose();
        letters.south.dispose();
    }, [letters]);

    const northRef = useRef<Mesh>(null);
    const southRef = useRef<Mesh>(null);
    const cameraPosition = useMemo(() => new Vector3(), []);
    const viewDirection = useMemo(() => new Vector3(), []);

    // every frame: keep the letters' size on screen, and turn them around the axis towards the camera, upright along the axis
    useFrame(({ camera }) => {
        if (!globe) {
            return;
        }
        camera.getWorldDirection(viewDirection);
        const perspective = camera as PerspectiveCamera;
        [northRef.current, southRef.current].forEach(letter => {
            if (!letter?.parent) {
                return;
            }
            // the camera in the frame of the globe (the tilted group of the scene)
            letter.parent.updateWorldMatrix(true, false);
            letter.parent.worldToLocal(cameraPosition.copy(camera.position));
            letter.rotation.set(0, Math.atan2(cameraPosition.x - letter.position.x, cameraPosition.z - letter.position.z), 0);
            // the depth along the view direction, measured in world space
            letter.getWorldPosition(cameraPosition).sub(camera.position);
            const depth = Math.max(cameraPosition.dot(viewDirection), 1e-6);
            letter.scale.setScalar(2 * depth * Math.tan(perspective.fov * GeoUtil.GRAD_TO_RAD / 2) / (perspective.zoom || 1) * LABEL_SCALE);
        });
    });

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
        const arrow = LineShapeUtil.toChevron(arrowPos, tangent, radial, 0.06, 0.06);

        // the path ends at the arrowhead and starts a short gap ahead of it, like a circular arrow
        // the angle grows against the direction of UP x position, so the sun moves towards smaller angles when sense is positive
        const step = -sense;
        const arrowAngle = Math.atan2(arrowPos.z, arrowPos.x);
        const gapAngle = Math.min(Math.PI / 4, LineShapeUtil.PATH_GAP / pathRadius);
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
                    <Line points={globe.axis} color={GLOBE_COLOR} lineWidth={1.25} transparent={true} opacity={0.9 * globeShare} renderOrder={3} />
                    <mesh ref={northRef} position={globe.north} renderOrder={3} frustumCulled={false}>
                        <planeGeometry args={[1, 1]} />
                        <meshBasicMaterial map={letters.north} transparent={true} opacity={0.9 * globeShare} depthWrite={false} toneMapped={false} />
                    </mesh>
                    <mesh ref={southRef} position={globe.south} renderOrder={3} frustumCulled={false}>
                        <planeGeometry args={[1, 1]} />
                        <meshBasicMaterial map={letters.south} transparent={true} opacity={0.9 * globeShare} depthWrite={false} toneMapped={false} />
                    </mesh>
                    <Line points={globe.ring} color={GLOBE_COLOR} lineWidth={1} transparent={true} opacity={0.35 * globeShare} dashed={true} dashSize={0.03} gapSize={0.03} renderOrder={3} />
                    <Line points={globe.stub} color={GLOBE_COLOR} lineWidth={1} transparent={true} opacity={0.5 * globeShare} dashed={true} dashSize={0.02} gapSize={0.02} renderOrder={3} />
                    <Line points={globe.sunLine} color={SUN_COLOR} lineWidth={1} transparent={true} opacity={0.5 * globeShare} dashed={true} dashSize={0.02} gapSize={0.02} renderOrder={3} />
                </group> : null
            }
            {
                flat ? <group>
                    <Line points={flat.path} color={SUN_COLOR} lineWidth={1} transparent={true} opacity={0.35 * flatShare} dashed={true} dashSize={0.03} gapSize={0.03} renderOrder={3} />
                    <Line points={flat.arrow} color={SUN_COLOR} lineWidth={1} transparent={true} opacity={0.35 * flatShare} renderOrder={3} />
                </group> : null
            }
        </group>
    );

}

export default AxisComponent;

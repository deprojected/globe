import { useThree } from '@react-three/fiber';
import { JSX, useEffect, useState } from 'react';
import { BufferGeometry, PlaneHelper, Vector3, Plane, CubicBezierCurve3 } from 'three';
import { GeoUtil, SUN_POSITION } from '../utils/GeoUtil';
import { ObjectUtil } from '../utils/ObjectUtil';
import { ISunVirtualProps } from './types/ISunVirtualProps';

/**
 * line segments of the curve from the observer to the sun
 */
const CURVE_SEGMENTS = 64;
/**
 * the straight part along the line of sight, and the length of the curve's tangents, as shares of the distance from the observer to the sun
 */
const CURVE_STRAIGHT_SHARE = 0.25;
const CURVE_TANGENT_SHARE = 0.5;
/**
 * the drawings on the ground around each observer: the base circle, the azimuth and altitude arcs and the north and azimuth spokes
 */
const SHOW_GROUND_ANGLES = false;
/**
 * opacity of the lines, and the sun's altitude (degrees) at which they are fully shown: they fade in from the terminator (altitude 0), where they are invisible
 */
const LINE_OPACITY = 0.50;
/**
 * the dot on each observer, where its line starts: size in pixels and opacity (faded like the line)
 */
const ORIGIN_DOT_SIZE = 2;
const ORIGIN_DOT_OPACITY = 0.8;
const FADE_ALTITUDE_DEG = 10;


function SunVirtualComponent(props: ISunVirtualProps) {

    const { invalidate } = useThree();

    const { instant, degS, latGrad, lonGrad } = props;
    const [lineSegments, setLineSegments] = useState<JSX.Element>();

    const recalculateLineSegments = () => {

        const sphereCapGeo = GeoUtil.toSphereCapGeo(degS, 0.007);

        const position00 = SUN_POSITION(new Date(instant), GeoUtil.LATITUDE, GeoUtil.LONGITUDE);
        const radLon00 = position00.azimuth;

        const sunVirtualPosition = GeoUtil.toSunVirtualPositions(instant, latGrad, lonGrad + radLon00 * GeoUtil.RAD_TO_GRAD, sphereCapGeo);

        const sphereCapGeo180 = GeoUtil.toSphereCapGeo(179.9, 0.007);
        const sunVirtualPosition180 = GeoUtil.toSunVirtualPositions(instant, latGrad, lonGrad + radLon00 * GeoUtil.RAD_TO_GRAD, sphereCapGeo180);

        const plane180 = new Plane(sunVirtualPosition180.virtual.clone().sub(sunVirtualPosition180.surface), 0);
        // scene.add(new PlaneHelper(plane180));

        const normalNorth = sunVirtualPosition.normalLon.clone().cross(sunVirtualPosition.normalLat.clone());

        const points: Vector3[] = [];

        // const y = Math.sin(-latGrad * GeoUtil.GRAD_TO_RAD);
        // const z = Math.sin(-lonGrad * GeoUtil.GRAD_TO_RAD) * Math.cos(-latGrad * GeoUtil.GRAD_TO_RAD);
        // const x = Math.cos(-lonGrad * GeoUtil.GRAD_TO_RAD) * Math.cos(-latGrad * GeoUtil.GRAD_TO_RAD);
        const v = sunVirtualPosition180.surface.clone();
        // const t = 0;
        if (plane180.distanceToPoint(v) > 0) {

            const debug = true;
            if (debug) {

                // points.push(sunVirtualPosition.surface.clone().add(sunVirtualPosition.normalLat.clone().multiplyScalar(0.5)));
                // points.push(sunVirtualPosition.surface);
                // points.push(sunVirtualPosition.surface.clone().add(sunVirtualPosition.normalLon.clone().multiplyScalar(0.5)));
                // points.push(sunVirtualPosition.surface);
                // points.push(sunVirtualPosition.surface.clone().add(normalNorth.clone().multiplyScalar(0.5)));
                // points.push(sunVirtualPosition.surface);

                // points.push(sunVirtualPosition180.surface.clone());
                // points.push(new Vector3());

            }

            if (SHOW_GROUND_ANGLES) {

                const aziScl = 0.8;
                const aziInc = 1.0;
                let aziR = 0.06 * aziScl;
                for (let degAzi = 0; degAzi < sunVirtualPosition.azimDeg; degAzi += aziInc) {
                    const aziA = normalNorth.clone().applyAxisAngle(sunVirtualPosition.normalLon, - degAzi * GeoUtil.GRAD_TO_RAD).multiplyScalar(aziR).add(sunVirtualPosition.surface.clone());
                    const aziB = normalNorth.clone().applyAxisAngle(sunVirtualPosition.normalLon, - (degAzi + aziInc) * GeoUtil.GRAD_TO_RAD).multiplyScalar(aziR).add(sunVirtualPosition.surface.clone());
                    points.push(aziA, aziB);
                }

                const altInc = 1.0;
                for (let degAlt = 0; degAlt < sunVirtualPosition.altiDeg; degAlt += altInc) {
                    const altA = normalNorth.clone().applyAxisAngle(sunVirtualPosition.normalLat, degAlt * GeoUtil.GRAD_TO_RAD).applyAxisAngle(sunVirtualPosition.normalLon, - sunVirtualPosition.azimDeg * GeoUtil.GRAD_TO_RAD).multiplyScalar(aziR).add(sunVirtualPosition.surface.clone());
                    const altB = normalNorth.clone().applyAxisAngle(sunVirtualPosition.normalLat, (degAlt + altInc) * GeoUtil.GRAD_TO_RAD).applyAxisAngle(sunVirtualPosition.normalLon, - sunVirtualPosition.azimDeg * GeoUtil.GRAD_TO_RAD).multiplyScalar(aziR).add(sunVirtualPosition.surface.clone());
                    points.push(altA, altB);
                }

                aziR = 0.07 * aziScl;
                for (let degAzi = 0; degAzi < 360; degAzi += aziInc) {
                    const aziA = normalNorth.clone().applyAxisAngle(sunVirtualPosition.normalLon, - degAzi * GeoUtil.GRAD_TO_RAD).multiplyScalar(aziR).add(sunVirtualPosition.surface.clone());
                    const aziB = normalNorth.clone().applyAxisAngle(sunVirtualPosition.normalLon, - (degAzi + aziInc) * GeoUtil.GRAD_TO_RAD).multiplyScalar(aziR).add(sunVirtualPosition.surface.clone());
                    points.push(aziA, aziB);
                }

                aziR = 0.09 * aziScl;
                const aziA = sunVirtualPosition.surface.clone();
                const aziB = normalNorth.clone().applyAxisAngle(sunVirtualPosition.normalLon, 0).multiplyScalar(aziR).add(sunVirtualPosition.surface.clone());
                const aziC = sunVirtualPosition.surface.clone();
                const aziD = normalNorth.clone().applyAxisAngle(sunVirtualPosition.normalLon, - sunVirtualPosition.azimDeg * GeoUtil.GRAD_TO_RAD).multiplyScalar(aziR).add(sunVirtualPosition.surface.clone());
                points.push(aziA, aziB, aziC, aziD);

            }


            // a line from the observer towards the sun's constructed position (see SunCompoment), at most GeoUtil.DIRECTION_LINE_MAX_DISTANCE long like the direction lines of the sun and the moon
            // where the sun is farther, the line ends early on the way to it, so every observer's line still points at the sun's actual position
            // it starts straight along the line of sight (the direction the sun is seen in), then bends towards the sun in a cubic bezier
            // the bezier continues the straight part's direction with a long tangent, and arrives heading straight for the sun
            const sunPosL = GeoUtil.toSunFePosition(instant, degS);
            const start = sunVirtualPosition.surface.clone();
            const sunDir = sunPosL.clone().sub(start).normalize();
            const distance = Math.min(start.distanceTo(sunPosL), GeoUtil.DIRECTION_LINE_MAX_DISTANCE);
            const end = start.clone().addScaledVector(sunDir, distance);
            const sightDir = sunVirtualPosition.virtual.clone().sub(start).normalize();
            const bend = start.clone().addScaledVector(sightDir, distance * CURVE_STRAIGHT_SHARE);
            const controlA = bend.clone().addScaledVector(sightDir, distance * CURVE_TANGENT_SHARE);
            const controlB = end.clone().addScaledVector(sunDir, -distance * CURVE_TANGENT_SHARE * 0.5);
            points.push(start, bend);
            const curve = new CubicBezierCurve3(bend, controlA, controlB, end);
            const curvePoints = curve.getPoints(CURVE_SEGMENTS);
            for (let i = 0; i < curvePoints.length - 1; i++) {
                points.push(curvePoints[i], curvePoints[i + 1]);
            }

        }

        if (true) {



        } else {



        }

        // fade in with the sun's altitude, eased at both ends, so the lines appear and disappear smoothly at the terminator
        const t = Math.max(0, Math.min(1, sunVirtualPosition.altiDeg / FADE_ALTITUDE_DEG));
        const fade = Number.isFinite(t) ? t * t * (3 - 2 * t) : 0;

        // thin webgl lines (one pixel), the points are pairs of segment ends
        const _bufferGeometry = new BufferGeometry().setFromPoints(points);
        // a small dot on the observer, where the line starts, as many pixels wide at any distance
        const _originGeometry = new BufferGeometry().setFromPoints([sunVirtualPosition.surface]);
        const key = ObjectUtil.createId();
        setLineSegments(
            <group key={key} visible={fade > 0}>
                <lineSegments renderOrder={3} geometry={_bufferGeometry} frustumCulled={false}>
                    <lineBasicMaterial color={0xffff00} transparent={true} opacity={LINE_OPACITY * fade} depthTest={true} depthWrite={false} />
                </lineSegments>
                <points renderOrder={3} geometry={_originGeometry} frustumCulled={false}>
                    <pointsMaterial color={0xffff00} size={ORIGIN_DOT_SIZE} sizeAttenuation={false} transparent={true} opacity={ORIGIN_DOT_OPACITY * fade} depthTest={true} depthWrite={false} />
                </points>
            </group>
        );


        invalidate();

    }

    useEffect(() => {

        console.debug('✨ building geojson component (props)', props);

        recalculateLineSegments();

        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {

        console.debug('⚙ updating geojson component (degS)', degS);

        recalculateLineSegments();

        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [degS, instant]);


    return (
        <group frustumCulled={false}>
            {lineSegments}
        </group>
    );

};

export default SunVirtualComponent;

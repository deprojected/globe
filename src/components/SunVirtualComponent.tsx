import { useThree } from '@react-three/fiber';
import { JSX, useEffect, useRef, useState } from 'react';
import { ArrowHelper, BufferGeometry, PlaneHelper, Vector3, Plane } from 'three';
import { GeoUtil, SUN_POSITION } from '../utils/GeoUtil';
import { ObjectUtil } from '../utils/ObjectUtil';
import { ISunVirtualProps } from './types/ISunVirtualProps';


function SunVirtualComponent(props: ISunVirtualProps) {

    const { invalidate } = useThree();

    const { instant, degS, latGrad, lonGrad } = props;
    const [lineSegments, setLineSegments] = useState<JSX.Element>();

    // measureable sun position
    const arrowHelperARef = useRef<ArrowHelper>(new ArrowHelper());

    // claimed sun position
    const arrowHelperBRef = useRef<ArrowHelper>(new ArrowHelper());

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

            const aziScl = 5;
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


            arrowHelperARef.current.position.set(sunVirtualPosition.surface.x, sunVirtualPosition.surface.y, sunVirtualPosition.surface.z);
            arrowHelperARef.current.setDirection(sunVirtualPosition.virtual.clone().sub(sunVirtualPosition.surface.clone()));
            arrowHelperARef.current.scale.set(1, 1, 1);
            arrowHelperARef.current.setColor(0xaaaa00);
            // arrowHelperRef.current.visible = true;

            const sunPosL = GeoUtil.toSunFePosition(instant, degS);
            arrowHelperBRef.current.position.set(sunVirtualPosition.surface.x, sunVirtualPosition.surface.y, sunVirtualPosition.surface.z);
            console.log(sunVirtualPosition.surface.length(), sunPosL.length());
            arrowHelperBRef.current.setDirection(sunPosL.clone().sub(sunVirtualPosition.surface).normalize());
            arrowHelperBRef.current.scale.set(0.8, 0.8, 0.8);
            arrowHelperBRef.current.setColor(0xff0000);

            // surface to remote (as seen from the respective location)
            points.push(sunVirtualPosition.surface);
            points.push(sunVirtualPosition.virtual);

            // arrowHelperRef.current.position.set(sunVirtualPosition.surface.x, sunVirtualPosition.surface.y, sunVirtualPosition.surface.z);
            // arrowHelperRef.current.setDirection(sunVirtualPosition.virtual.clone().sub(sunVirtualPosition.surface));
            arrowHelperARef.current.visible = true;

        } else {

            arrowHelperARef.current.visible = false;

        }

        if (true) {



        } else {



        }

        const _bufferGeometry = new BufferGeometry().setFromPoints(points);
        const _lineSegments: JSX.Element = <lineSegments renderOrder={3} geometry={_bufferGeometry} key={ObjectUtil.createId()} frustumCulled={false}>
            <lineBasicMaterial color={0xffff00} transparent={true} opacity={0.9} depthTest={true} />
        </lineSegments>

        setLineSegments(_lineSegments);


        invalidate();

    }

    useEffect(() => {

        console.debug('✨ building geojson component (props)', props);

        // the arrows are children of the returned group (in the geographic frame), not of the scene, which is not turned with the globe (see EclipticTiltUtil)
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
            <primitive object={arrowHelperARef.current} />
            {/* <primitive object={arrowHelperBRef.current} /> */}
        </group>
    );

};

export default SunVirtualComponent;

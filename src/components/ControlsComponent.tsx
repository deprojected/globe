import { OrbitControls, OrbitControlsChangeEvent } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { ComponentRef, useEffect, useLayoutEffect, useRef } from 'react';
import { Matrix4, Object3D, PerspectiveCamera, Raycaster, Vector2, Vector3 } from 'three';
import { CameraHeightUtil } from '../utils/CameraHeightUtil';
import { GeoUtil } from '../utils/GeoUtil';
import { CenterViewUtil } from '../utils/CenterViewUtil';
import { EclipticTiltUtil } from '../utils/EclipticTiltUtil';
import { GroundLabelUtil } from '../utils/GroundLabelUtil';
import { ScreenshotUtil } from '../utils/ScreenshotUtil';
import { useElevationRaster } from '../utils/useElevationRaster';
import { IControlsProps } from './types/IControlsProps';
import { CaptureFrameUtil } from '../utils/CaptureFrameUtil';
import { useCaptureSize } from '../utils/useCaptureSize';

/**
 * component handling map controls (no actualy contribution to the dom)
 *
 * @author deprojected
 * @since 05.02.2022
 */
function ControlsComponent(props: IControlsProps) {

    const { action, instant, handleScreenshotCompleted, viewApiRef, degS = 180, reliefHeight = 1, fov = 40 } = { ...props };
    const { gl, scene, camera, invalidate, size } = useThree();
    const controlsRef = useRef<ComponentRef<typeof OrbitControls>>(null);
    const rasterData = useElevationRaster();
    const captureSize = useCaptureSize();
    // for setView, which is created once
    const captureSizeRef = useRef(captureSize);
    captureSizeRef.current = captureSize;

    /**
     * what the camera's height depends on, for the handlers of the controls
     */
    const surfaceRef = useRef({ degS, reliefHeight, rasterData });
    surfaceRef.current = { degS, reliefHeight, rasterData };

    /**
     * the camera's height over the surface when last seen, undefined before; the camera is kept above the surface only when it was above it (a flattened globe may be looked at from below)
     */
    const lastHeightRef = useRef<number | undefined>(undefined);

    /**
     * the field of view applied last, undefined before the first (the stored one, applied as it is, the stored view was taken with it), or set with a view (see setView)
     */
    const fovRef = useRef<number | undefined>(undefined);

    /**
     * world matrix of the geographic frame (the tilted group holding the globe), the identity before it is mounted
     */
    const getGeoMatrix = (): Matrix4 => {
        const geoFrame: Object3D | undefined = scene.getObjectByName(EclipticTiltUtil.GEO_FRAME_NAME);
        if (!geoFrame) {
            return new Matrix4();
        }
        geoFrame.updateWorldMatrix(true, false);
        return geoFrame.matrixWorld.clone();
    };

    /**
     * expose camera origin and target to the user interface (outside the canvas)
     */
    useEffect(() => {

        if (!viewApiRef) {
            return;
        }

        viewApiRef.current = {
            getView: () => {
                const controls = controlsRef.current!;
                return {
                    position: [camera.position.x, camera.position.y, camera.position.z],
                    target: [controls.target.x, controls.target.y, controls.target.z],
                };
            },
            setView: ({ position, target, fov }) => {
                const controls = controlsRef.current!;
                const perspective = camera as PerspectiveCamera;
                if (fov !== undefined && perspective.isPerspectiveCamera) {
                    // the prop follows with the same value, so the camera is not moved for it (see the effect on fov)
                    fovRef.current = fov;
                    const cameraFov = CaptureFrameUtil.toCameraFov(fov, perspective.aspect, captureSizeRef.current);
                    if (perspective.fov !== cameraFov) {
                        perspective.fov = cameraFov;
                        perspective.updateProjectionMatrix();
                    }
                }
                controls.target.set(target[0], target[1], target[2]);
                camera.position.set(position[0], position[1], position[2]);
                controls.update();
                invalidate();
            },
            setInteractive: (interactive: boolean) => {
                const controls = controlsRef.current!;
                controls.enabled = interactive;
            },
            subscribe: (listener: () => void) => {
                const controls = controlsRef.current!;
                controls.addEventListener('change', listener);
                return () => controls.removeEventListener('change', listener);
            },
            getCanvas: () => gl.domElement,
            getRay: (clientX: number, clientY: number) => {
                const rect = gl.domElement.getBoundingClientRect();
                const pointer = new Vector2(
                    (clientX - rect.left) / rect.width * 2 - 1,
                    -((clientY - rect.top) / rect.height) * 2 + 1,
                );
                const raycaster = new Raycaster();
                // the camera may have been moved since the last frame (setView), its matrix follows only when drawn
                camera.updateMatrixWorld();
                raycaster.setFromCamera(pointer, camera);
                const ray = raycaster.ray.clone().applyMatrix4(getGeoMatrix().invert());
                const { origin, direction } = ray;
                return {
                    origin: [origin.x, origin.y, origin.z],
                    direction: [direction.x, direction.y, direction.z],
                };
            },
            getGeoCamera: () => {
                const origin = camera.position.clone().applyMatrix4(getGeoMatrix().invert());
                return [origin.x, origin.y, origin.z];
            },
            getProjector: () => {
                const rect = gl.domElement.getBoundingClientRect();
                camera.updateMatrixWorld();
                const viewProjection = new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(getGeoMatrix());
                const v = new Vector3();
                return (x: number, y: number, z: number) => {
                    v.set(x, y, z).applyMatrix4(viewProjection);
                    if (v.z < -1 || v.z > 1) {
                        return undefined;
                    }
                    return { x: rect.left + (v.x + 1) / 2 * rect.width, y: rect.top + (1 - v.y) / 2 * rect.height };
                };
            },
        };

        return () => {
            viewApiRef.current = undefined;
        };

    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [camera, gl, scene, invalidate, viewApiRef]);


    const resetAngleConstraints = () => {

        const controls = controlsRef.current!;
        controls.minAzimuthAngle = Number.POSITIVE_INFINITY;
        controls.maxAzimuthAngle = Number.POSITIVE_INFINITY;
        controls.minPolarAngle = 0;
        controls.maxPolarAngle = Math.PI;
        controls.update();

    }

    useEffect(() => {

        console.log('✨ building controls component (props)', props);

        camera.position.set(-2.992298147113632, 2.1709263936220955, -2.0413587367693737);

        const controls = controlsRef.current!;
        controls.addEventListener('change', () => {

            // console.log(`camera.position.set(${camera.position.x}, ${camera.position.y}, ${camera.position.z});`, controls.getPolarAngle());

        });

        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {

        if (action.stamp !== '') {

            if (action.key === 'e') {

                // capture and download immediately as the next numbered png (globe_<date-time>_0000.png, ...), nothing is kept in memory
                // completion is reported once the png is encoded and handed to the browser, the screenshot loop continues from there
                console.log('⚙ updating controls component (action, instant)', action, instant);
                ScreenshotUtil.getInstance().captureToSequence(gl, scene, camera, instant).then(handleScreenshotCompleted);

            } else if (action.key === 'p') {

                console.log('⚙ updating controls component (action, instant)', action, instant);
                ScreenshotUtil.getInstance().exportToPng(gl, scene, camera, instant);
                handleScreenshotCompleted();

            } else if (action.key === 'a' || action.key === 'd') {

                const controls = controlsRef.current!;
                const angleIncrement = 0.01;
                const azimuthAngle = action.key === 'a' ? controls.getAzimuthalAngle() + angleIncrement : controls.getAzimuthalAngle() - angleIncrement;
                controls.minAzimuthAngle = azimuthAngle;
                controls.maxAzimuthAngle = azimuthAngle;
                controls.update();
                resetAngleConstraints();

            }

        }

        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [action, instant]);

    /**
     * the camera's height over the surface below it (see CameraHeightUtil.toHeight)
     */
    const toCameraHeight = () => {
        const { degS, reliefHeight, rasterData } = surfaceRef.current;
        const geoInverse = getGeoMatrix().invert();
        const geoPosition = camera.position.clone().applyMatrix4(geoInverse);
        return { geoPosition, geoInverse, ...CameraHeightUtil.toHeight(geoPosition, degS, rasterData, reliefHeight) };
    };

    const handleControlsChange = (e: OrbitControlsChangeEvent) => {

        const controls = e.target;
        const { geoPosition, geoInverse, height, overCap, distance } = toCameraHeight();
        const lastHeight = lastHeightRef.current;
        let currentHeight = height;
        let currentDistance = distance;
        if (overCap && height < CameraHeightUtil.MIN_HEIGHT && lastHeight !== undefined && lastHeight >= CameraHeightUtil.MIN_HEIGHT - 1e-6) {
            // the camera would go below the lowest height: lift it there, away from the middle of the globe
            const center = new Vector3(0, GeoUtil.toSphereCapGeo(surfaceRef.current.degS, 0).center, 0);
            const offset = geoPosition.clone().sub(center);
            offset.setLength(offset.length() + CameraHeightUtil.MIN_HEIGHT - height);
            camera.position.copy(center.add(offset).applyMatrix4(geoInverse.invert()));
            camera.lookAt(controls.target);
            currentHeight = CameraHeightUtil.MIN_HEIGHT;
            currentDistance = CameraHeightUtil.MIN_HEIGHT;
        }
        lastHeightRef.current = currentHeight;

        // closer to the surface the steps get smaller, so the ground keeps up with the pointer and the wheel (by the distance to the drawn surface, see CameraHeightUtil.toHeight)
        const targetDistance = camera.position.distanceTo(controls.target);
        controls.rotateSpeed = CameraHeightUtil.toRotateSpeed(currentDistance, camera.position.length());
        controls.zoomSpeed = CameraHeightUtil.toZoomSpeed(currentDistance, targetDistance);

    }


    /**
     * the field of view, before the frame is drawn; when it changes the camera moves along its line of sight so the globe keeps its size on screen and only the perspective changes (see CenterViewUtil.toViewAtFov)
     * the field of view set spans the capture frame's shorter side, on a view narrower than the frame (a band) and around an upright frame the camera's is wider (see CaptureFrameUtil.toCameraFov), a new size of the view or the frame only changes the camera's
     */
    useLayoutEffect(() => {
        const perspective = camera as PerspectiveCamera;
        const controls = controlsRef.current;
        const fovFrom = fovRef.current;
        fovRef.current = fov;
        const cameraFov = CaptureFrameUtil.toCameraFov(fov, size.height > 0 ? size.width / size.height : perspective.aspect, captureSize);
        if (!perspective.isPerspectiveCamera || perspective.fov === cameraFov) {
            return;
        }
        if (controls && fovFrom !== undefined && fovFrom !== fov) {
            const geoMatrix = getGeoMatrix();
            const geoInverse = geoMatrix.clone().invert();
            const position = camera.position.clone().applyMatrix4(geoInverse);
            const target = controls.target.clone().applyMatrix4(geoInverse);
            const { degS, reliefHeight, rasterData } = surfaceRef.current;
            // the ground in the middle of the view, on the terrain as drawn
            const direction = target.clone().sub(position).normalize();
            const ground = GroundLabelUtil.intersectSurface(position, direction, degS, rasterData, reliefHeight);
            const groundDistance = ground ? GeoUtil.toCapPosition(ground.lon, ground.lat, GeoUtil.toSphereCapGeo(degS, GroundLabelUtil.toOffH(ground.lon, ground.lat, rasterData, reliefHeight))).distanceTo(position) : undefined;
            const view = CenterViewUtil.toViewAtFov({ position: position.toArray(), target: target.toArray() }, degS, fovFrom, fov, groundDistance);
            camera.position.set(...view.position).applyMatrix4(geoMatrix);
            controls.target.set(...view.target).applyMatrix4(geoMatrix);
        }
        perspective.fov = cameraFov;
        perspective.updateProjectionMatrix();
        controls?.update();
        invalidate();
    }, [camera, fov, captureSize, size.width, size.height, invalidate]);

    useFrame(({ gl, scene, camera }) => {

        // the near plane follows the camera's distance to the surface, so the surface below stays in view however close the camera gets
        const { height, distance } = toCameraHeight();
        lastHeightRef.current = height;
        const near = CameraHeightUtil.toNear(distance);
        if (camera.near !== near) {
            camera.near = near;
            camera.updateProjectionMatrix();
        }

        // render clears color, depth and stencil itself (autoClear), so no separate clear is needed
        gl.render(scene, camera);

    }, 10);

    return (
        <OrbitControls ref={controlsRef} enableRotate={true} enablePan={true} dampingFactor={1.05} rotateSpeed={0.01} zoomSpeed={CameraHeightUtil.ZOOM_SPEED} onChange={handleControlsChange} minDistance={0.0001} />
    );

};

export default ControlsComponent;
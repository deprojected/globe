import { OrbitControls, OrbitControlsChangeEvent } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { ComponentRef, useEffect, useRef } from 'react';
import { Matrix4, Object3D, Raycaster, Vector2, Vector3 } from 'three';
import { EclipticTiltUtil } from '../utils/EclipticTiltUtil';
import { ScreenshotUtil } from '../utils/ScreenshotUtil';
import { IControlsProps } from './types/IControlsProps';

/**
 * component handling map controls (no actualy contribution to the dom)
 *
 * @author deprojected
 * @since 05.02.2022
 */
function ControlsComponent(props: IControlsProps) {

    const { action, instant, handleScreenshotCompleted, viewApiRef } = { ...props };
    const { gl, scene, camera, invalidate } = useThree();
    const controlsRef = useRef<ComponentRef<typeof OrbitControls>>(null);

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
            setView: ({ position, target }) => {
                const controls = controlsRef.current!;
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
        controls.minDistance = 0.1;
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

    const handleControlsChange = (e: OrbitControlsChangeEvent) => {

        e.target.rotateSpeed = camera.position.length() / 15;

    }

    useFrame(({ gl, scene, camera }) => {

        // render clears color, depth and stencil itself (autoClear), so no separate clear is needed
        gl.render(scene, camera);

    }, 10);

    return (
        <OrbitControls ref={controlsRef} enableRotate={true} enablePan={true} dampingFactor={1.05} rotateSpeed={0.01} zoomSpeed={2} onChange={handleControlsChange} minDistance={1.05} />
    );

};

export default ControlsComponent;
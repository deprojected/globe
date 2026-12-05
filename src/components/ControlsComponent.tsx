import { OrbitControls, OrbitControlsChangeEvent } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { ComponentRef, useEffect, useRef } from 'react';
import { ScreenshotUtil } from '../utils/ScreenshotUtil';
import { IControlsProps } from './types/IControlsProps';
import { GeoUtil } from '../utils/GeoUtil';
import { Vector3 } from 'three';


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
        };

        return () => {
            viewApiRef.current = undefined;
        };

    }, [camera, invalidate, viewApiRef]);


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

            // console.log('polar angle', controls.getPolarAngle(), camera.position, controls.target, controls.getPolarAngle(), controls.getAzimuthalAngle());
            console.log(`camera.position.set(${camera.position.x}, ${camera.position.y}, ${camera.position.z});`, controls.getPolarAngle());

        });

        // camera.setViewOffset(window.innerWidth, window.innerHeight, 320, 25, window.innerWidth, window.innerHeight);

        // const helper = new CameraHelper(camera);
        // scene.add(helper);

        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {

        if (action.stamp !== '') {

            if (action.key === 'e') {

                // capture and download immediately as the next numbered png (export_0000.png, ...), nothing is kept in memory
                // completion is reported once the png is encoded and handed to the browser, the screenshot loop continues from there
                console.log('⚙ updating controls component (action, instant)', action, instant);
                ScreenshotUtil.getInstance().captureToSequence(gl, scene, camera, instant).then(handleScreenshotCompleted);

            } else if (action.key === 'p') {

                console.log('⚙ updating controls component (action, instant)', action, instant);
                ScreenshotUtil.getInstance().renderToFrame(gl, scene, camera, instant);
                if (ScreenshotUtil.getInstance().getFrameCount() === 1) {
                    ScreenshotUtil.getInstance().exportToPng();
                } else {
                    ScreenshotUtil.getInstance().exportToGif();
                }
                // start the next recording from scratch (previously only the first frame was removed, so frames accumulated across exports)
                console.log(`🗑 clearing ${ScreenshotUtil.getInstance().getFrameCount()} frames after export`);
                ScreenshotUtil.getInstance().clearFrames();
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
     * appears to be called only once
     */
    // useEffect(() => {

    //     console.debug('⚙ updating controls component (camera, gl)', camera, gl);

    //     // eslint-disable-next-line react-hooks/exhaustive-deps
    // }, [camera, gl]);

    const handleControlsChange = (e: OrbitControlsChangeEvent) => {

        e.target.rotateSpeed = camera.position.length() / 15;

    }


    useFrame(({ gl, scene, camera }) => {

        // render clears color, depth and stencil itself (autoClear), so no separate clear is needed
        gl.render(scene, camera);

        // const composer = new EffectComposer(gl);
        // composer.addPass(new RenderPass(scene, camera));
        // composer.addPass(new EffectPass(camera, new BloomEffect()));
        // composer.render();



    }, 10);

    //  enablePan={false}

    return (
        <OrbitControls ref={controlsRef} enableRotate={true} enablePan={true} dampingFactor={1.05} rotateSpeed={0.01} zoomSpeed={2} onChange={handleControlsChange} minDistance={1.05} />
    );

};

export default ControlsComponent;
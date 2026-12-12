import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import { DirectionalLight, Object3D, Vector3 } from "three";

export interface IViewLightProps {
    /**
     * lights the scene while on, used while day and night are off (see ILayerSettings.dayNight)
     */
    on: boolean;
}

/**
 * light from the front, a share of it coming from everywhere, so the whole visible side of the globe is lit like a globe on a desk
 * the rest of it from a lamp above and to the left, to the side (about 43° from the view, 57° was too much, 30° shaded too little), so the relief is shaded: slopes towards the lamp lighter, away from it darker
 * a lamp close to the view barely shaded the relief (light falling straight onto a surface hardly changes with its tilt), the share from everywhere none at all
 * at the middle of the globe about as bright as before with the lamp near the view (about 25 % of the sun, SunComponent, 5.0), the side towards the lamp brighter, the far side down to the share from everywhere
 */
const AMBIENT_INTENSITY = 0.4;
const LAMP_INTENSITY = 1.0;
/**
 * the lamp's direction from the viewer, in the camera's frame (x right, y up, z towards the viewer)
 */
const LAMP_DIRECTION = new Vector3(-0.45, 0.6, 0.8).normalize();

const lampPosition = new Vector3();

/**
 * even lighting for day and night switched off: an ambient light and a lamp moving with the camera
 * outside the tilted geographic frame, in the scene's own frame, as the camera
 *
 * @author deprojected
 * @since 12.12.2026
 */
function ViewLightComponent(props: IViewLightProps) {

    const { on } = props;
    const { camera, invalidate } = useThree();

    const lamp = useMemo(() => {
        const light = new DirectionalLight(0xffffff, 0);
        light.castShadow = false;
        return light;
    }, []);
    const target = useMemo(() => new Object3D(), []);

    useEffect(() => {
        lamp.target = target;
    }, [lamp, target]);

    useEffect(() => {
        lamp.intensity = on ? LAMP_INTENSITY : 0;
        invalidate();
    }, [on, lamp, invalidate]);

    // the lamp follows the camera, rendering is on demand, so this runs with every frame drawn
    useFrame(() => {
        if (!on) {
            return;
        }
        lampPosition.copy(LAMP_DIRECTION).applyQuaternion(camera.quaternion).add(camera.position);
        lamp.position.copy(lampPosition);
        target.position.copy(camera.position);
        target.updateMatrixWorld();
    });

    return (
        <>
            <ambientLight intensity={on ? AMBIENT_INTENSITY : 0} />
            <primitive object={lamp} />
            <primitive object={target} />
        </>
    );

}

export default ViewLightComponent;

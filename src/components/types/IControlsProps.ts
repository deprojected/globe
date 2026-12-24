import { RefObject } from "react";
import { TVec3 } from "../../utils/IKeyframe";

export interface IControlsAction {
    key: string,
    stamp: string
}

/**
 * camera origin and orbit controls target
 */
export interface IViewState {
    position: TVec3;
    target: TVec3;
    /**
     * the field of view in degrees, set with the position as it is (a key's camera was taken with it), the globe is not kept at its size as when the slider moves; unchanged where undefined (getView leaves it out)
     */
    fov?: number;
}

/**
 * imperative access to the camera from outside the canvas
 */
export interface IViewApi {
    getView(): IViewState;
    /**
     * set camera origin and target synchronously (and request a render)
     */
    setView(view: IViewState): void;
    /**
     * enable / disable user input on the orbit controls (i.e. while rendering a sequence)
     */
    setInteractive(interactive: boolean): void;
    /**
     * get notified whenever the camera changes (mouse, setView), returns a function that unsubscribes
     */
    subscribe(listener: () => void): () => void;
    /**
     * the canvas the scene is drawn into, for pointer input on the scene
     */
    getCanvas(): HTMLCanvasElement;
    /**
     * ray from the camera through a point of the canvas, given in client (css pixel) coordinates
     * in the geographic frame (the tilted group holding the globe, see EclipticTiltUtil), so it can be intersected with the sphere cap directly
     */
    getRay(clientX: number, clientY: number): { origin: TVec3, direction: TVec3 };
    /**
     * camera origin in the geographic frame (see getRay)
     */
    getGeoCamera(): TVec3;
    /**
     * a function giving the client (css pixel) position of a position in the geographic frame (see getRay) for the current camera, undefined outside the camera's depth range
     * the canvas position and camera are read once, when the function is created, so it is cheap to call for many positions
     */
    getProjector(): (x: number, y: number, z: number) => { x: number, y: number } | undefined;
}

/**
 * definition of properties for the ControlsCompoment
 *
 * @author deprojected
 * @since 11.12.2021
 */
export interface IControlsProps {

    id: string;
    action: IControlsAction;
    instant: number;
    handleScreenshotCompleted: () => void;
    /**
     * filled by the controls component once mounted
     */
    viewApiRef?: RefObject<IViewApi | undefined>;
    /**
     * the curvature of the globe and the scale of its relief, the camera is kept above the surface they give (see CameraHeightUtil)
     */
    degS?: number;
    reliefHeight?: number;
    /**
     * the camera's vertical field of view in degrees
     */
    fov?: number;

}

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

}

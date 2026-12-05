import { Vector3 } from "three";
import { IControlsProps } from "./IControlsProps";
import { ILayerSettings } from "./ILayerSettings";

/**
 * definition of properties for the MapComponent
 *
 * @author deprojected
 * @since 11.12.2021
 */
export interface ISceneProps {

    instant: number;
    degS: number;

    controlsProps: IControlsProps;

    /**
     * visibility of toggleable layers
     */
    layers: ILayerSettings;

    style?: React.CSSProperties;

}
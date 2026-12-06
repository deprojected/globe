import { Vector3 } from "three";
import { IControlsProps } from "./IControlsProps";
import { IFlightTrack } from "./IFlightTrack";
import { IGroundLabel } from "./IGroundLabel";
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

    /**
     * flights uploaded as kml, shown as routes on the globe
     */
    flights?: IFlightTrack[];

    /**
     * labels placed on the ground
     */
    groundLabels?: IGroundLabel[];

    style?: React.CSSProperties;

}
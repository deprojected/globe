import { Vector3 } from "three";
import { IControlsProps } from "./IControlsProps";
import { IEclipseItem } from "./IEclipseItem";
import { IFlightTrack } from "./IFlightTrack";
import { IGeoJsonLayer } from "./IGeoJsonLayer";
import { IGreatCircle } from "./IGreatCircle";
import { IGroundLabel } from "./IGroundLabel";
import { TLabelStyles } from "./ILabelSymbol";
import { TRouteStyles } from "./IRouteSymbol";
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
     * geojson files uploaded through the layers panel
     */
    geoJsonLayers?: IGeoJsonLayer[];

    /**
     * labels placed on the ground
     */
    groundLabels?: IGroundLabel[];

    /**
     * great circles through two places picked on the globe
     */
    greatCircles?: IGreatCircle[];
    /**
     * eclipses added through the layers panel
     */
    eclipses?: IEclipseItem[];
    /**
     * base symbols of the labels per kind, each label may change them (see LabelSymbolUtil)
     */
    labelStyles: TLabelStyles;
    /**
     * base symbols of the routes of flights and great circles, each may change them (see RouteSymbolUtil)
     */
    routeStyles: TRouteStyles;

    style?: React.CSSProperties;

}
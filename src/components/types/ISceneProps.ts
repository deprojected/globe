import { IBuffer } from "./IBuffer";
import { ISunPath } from "./ISunPath";
import { IControlsProps } from "./IControlsProps";
import { IEclipseItem } from "./IEclipseItem";
import { IFlightTrack } from "./IFlightTrack";
import { IGeoJsonLayer } from "./IGeoJsonLayer";
import { IGreatCircle } from "./IGreatCircle";
import { ITriangle } from "./ITriangle";
import { IGroundPlace } from "./IGroundPrint";
import { ISymbology } from "./ISymbology";
import { IRubberband } from "../../utils/RubberbandUtil";
import { ICreature } from "./ICreature";
import { ISceneSelection } from "../../utils/SceneSelectUtil";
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
    /**
     * the frame of the key sequence the state was sampled for (rendering or previewing keys), undefined when it was set otherwise
     * the wind moves on by one step from one frame to the next, otherwise it is drawn as a still for the instant (see WindComponent)
     */
    frame?: number;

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
     * spherical triangles through three places picked on the globe
     */
    triangles?: ITriangle[];
    /**
     * geodetic buffers around features picked on the globe
     */
    buffers?: IBuffer[];
    /**
     * the course of the sun over places picked on the globe
     */
    sunPaths?: ISunPath[];
    /**
     * the lines to the mouse while a great circle, a triangle or a buffer is placed, or a line or polygon is drawn
     */
    rubberband?: IRubberband;
    /**
     * eclipses added through the layers panel
     */
    eclipses?: IEclipseItem[];
    /**
     * how the items above and the levels of the wind look (see ISymbology), part of the style
     */
    symbology: ISymbology;
    /**
     * where the scale bar lies on the ground
     */
    scaleBar?: IGroundPlace;
    /**
     * the same of the key of the tints
     */
    tintKey?: IGroundPlace;
    compassRose?: IGroundPlace;
    /**
     * the ships and sea creatures, where each is
     */
    creatures?: ICreature[];
    /**
     * called when a flight, label, great circle, triangle, buffer, sun path, eclipse, ship or creature is clicked on the globe, to select it in the layers panel, none while nothing can be selected (i.e. while placing a label)
     */
    onSelectElement?: (selection: ISceneSelection) => void;
    /**
     * called on a click on the canvas that hits none of the objects that can be clicked, drawn elements are looked for then (see useDrawingSelect)
     */
    onClickMissed?: (e: MouseEvent) => void;

    style?: React.CSSProperties;

}
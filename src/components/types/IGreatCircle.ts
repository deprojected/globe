import { ILabelOverride } from "./ILabelSymbol";
import { IRouteOverride } from "./IRouteSymbol";

/**
 * one end of a great circle, labelled like a label on the ground
 */
export interface IGreatCircleEnd {
    text: string;
    /**
     * degrees, lon -180..180 east positive
     */
    lon: number;
    lat: number;
}

/**
 * a great circle through two places picked on the globe
 * the part between them (the short way) is drawn like a flight route, the rest of the circle as a thin line in the same color
 *
 * @author deprojected
 * @since 08.12.2026
 */
export interface IGreatCircle {
    id: string;
    from: IGreatCircleEnd;
    to: IGreatCircleEnd;
    color: number;
    visible: boolean;
    /**
     * the labels at both ends shown
     */
    labelsVisible: boolean;
    /**
     * length of the leader lines of both labels in output pixels (see IGroundLabel)
     */
    length: number;
    /**
     * what both labels change on the base symbols of great circles (see LabelSymbolUtil), not part of saved styles
     */
    labelSymbol?: ILabelOverride;
    /**
     * what this route changes on the base route symbol of its kind (see RouteSymbolUtil), not part of saved styles
     */
    routeSymbol?: IRouteOverride;
}

/**
 * what the next click on the globe does: place a label, or the start or the end of a great circle
 */
export type TPickMode = 'label' | 'circleFrom' | 'circleTo';

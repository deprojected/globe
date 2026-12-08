
/**
 * definition of properties for the GlobeComponent
 *
 * @author deprojected
 * @since 26.08.2023
 */
import { IGeoJsonLayer } from "./IGeoJsonLayer";

export interface IGlobeProps {
    instant: number;
    degS: number;
    /**
     * visibility of the atmosphere layer
     */
    atmosphere: boolean;
    /**
     * the geojson layers, their polygon fills are drawn onto the ground (see GroundFillUtil)
     */
    fillLayers?: IGeoJsonLayer[];
    completeCallback: (canvas?: HTMLCanvasElement) => void;
}
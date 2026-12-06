
/**
 * definition of properties for the GlobeComponent
 *
 * @author deprojected
 * @since 26.08.2023
 */
export interface IGlobeProps {
    instant: number;
    degS: number;
    /**
     * visibility of the atmosphere layer
     */
    atmosphere: boolean;
    completeCallback: (canvas?: HTMLCanvasElement) => void;
}
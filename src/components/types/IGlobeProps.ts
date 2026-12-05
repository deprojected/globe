
/**
 * definition of properties for the GlobeComponent
 *
 * @author deprojected
 * @since 26.08.2023
 */
export interface IGlobeProps {
    instant: number;
    degS: number;
    completeCallback: (canvas?: HTMLCanvasElement) => void;
}
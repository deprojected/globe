/**
 * a label placed on the ground, attached to its position by a leader line
 * the leader line points away from the surface, the label faces the camera, sizes are in output pixels (ScreenshotUtil.OUTPUT_DIM_Y high), like flight labels
 * how labels look and the length of their leader lines are part of the style (see ISymbology)
 *
 * @author deprojected
 * @since 06.12.2026
 */
export interface IGroundLabel {
    id: string;
    text: string;
    /**
     * degrees, lon -180..180 east positive
     */
    lon: number;
    lat: number;
    visible: boolean;
}

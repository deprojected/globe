import { ILabelOverride } from "./ILabelSymbol";

/**
 * a label placed on the ground, attached to its position by a leader line
 * the leader line points away from the surface, the label faces the camera, sizes are in output pixels (ScreenshotUtil.OUTPUT_DIM_Y high), like flight labels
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
    /**
     * length of the leader line in output pixels, seen from the side (it points away from the surface)
     */
    length: number;
    /**
     * what this label changes on the base symbols of its kind (see LabelSymbolUtil), not part of saved styles
     */
    labelSymbol?: ILabelOverride;
}

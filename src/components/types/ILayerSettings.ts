/**
 * display settings of the view panel (shown as "display", the name ILayerSettings and its storage key are kept so stored settings stay valid)
 * countries and graticule are built-in geojson layers (see GeoJsonLayerUtil.BUILT_IN), toggled in the layers panel
 *
 * @author deprojected
 * @since 05.12.2026
 */
export interface ILayerSettings {
    terminator: boolean;
    atmosphere: boolean;
    /**
     * the earth's axis on the globe, the sun's daily path on the flat disc (see AxisComponent), off until turned on
     */
    axis: boolean;
    /**
     * show the earth rotating under a resting sun instead of the sun circling a resting earth (see EclipticTiltUtil.toQuaternion)
     */
    rotation: boolean;
    /**
     * the moon's phase in the top right corner, on screen and in captured frames (see MoonPhaseUtil)
     */
    moon: boolean;
}

export type TLayerKey = keyof ILayerSettings;

export const DEFAULT_LAYER_SETTINGS: ILayerSettings = {
    terminator: true,
    atmosphere: true,
    axis: false,
    rotation: false,
    moon: true,
};

/**
 * display settings of the view panel (shown as "display", the name ILayerSettings and its storage key are kept so stored settings stay valid)
 * countries, tropics and polar circles and graticule are built-in geojson layers (see GeoJsonLayerUtil.BUILT_IN), toggled in the layers panel
 *
 * @author deprojected
 * @since 05.12.2026
 */
export interface ILayerSettings {
    terminator: boolean;
    /**
     * day and night on the ground (twilight, night lights, the sun's light and shadows), off for daylight everywhere, lit evenly from the viewer's side (see ViewLightComponent)
     */
    dayNight: boolean;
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
     * 0..1, share of the terrain's relief (height), scaled around sea level, see GeoUtil.toTerrainHeight
     */
    reliefHeight: number;
    /**
     * 0..1, strength of the shading of slopes
     */
    reliefShading: number;
    /**
     * 0..1, the color image washed out towards a faint, bright base (see BaseStyleShaderUtil)
     */
    wash: number;
}

/**
 * the settings switched by a checkbox
 */
export type TLayerKey = { [K in keyof ILayerSettings]: ILayerSettings[K] extends boolean ? K : never }[keyof ILayerSettings];
/**
 * the settings set by a slider, 0..1
 */
export type TLayerAmountKey = { [K in keyof ILayerSettings]: ILayerSettings[K] extends number ? K : never }[keyof ILayerSettings];

export const DEFAULT_LAYER_SETTINGS: ILayerSettings = {
    terminator: true,
    dayNight: true,
    atmosphere: true,
    axis: false,
    rotation: true,
    reliefHeight: 1,
    reliefShading: 1,
    wash: 0,
};

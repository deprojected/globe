/**
 * visibility of the toggleable scene layers
 * countries are a built-in geojson layer (see GeoJsonLayerUtil.BUILT_IN), toggled in the features panel
 *
 * @author deprojected
 * @since 05.12.2026
 */
export interface ILayerSettings {
    graticule: boolean;
    terminator: boolean;
    atmosphere: boolean;
}

export type TLayerKey = keyof ILayerSettings;

export const DEFAULT_LAYER_SETTINGS: ILayerSettings = {
    graticule: true,
    terminator: true,
    atmosphere: true,
};

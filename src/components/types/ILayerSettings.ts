/**
 * visibility of the toggleable scene layers
 * countries and graticule are built-in geojson layers (see GeoJsonLayerUtil.BUILT_IN), toggled in the features panel
 *
 * @author deprojected
 * @since 05.12.2026
 */
export interface ILayerSettings {
    terminator: boolean;
    atmosphere: boolean;
}

export type TLayerKey = keyof ILayerSettings;

export const DEFAULT_LAYER_SETTINGS: ILayerSettings = {
    terminator: true,
    atmosphere: true,
};

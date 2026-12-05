/**
 * visibility of the toggleable scene layers
 *
 * @author deprojected
 * @since 05.12.2026
 */
export interface ILayerSettings {
    borders: boolean;
    graticule: boolean;
    terminator: boolean;
    /**
     * timestamp, flight and signature drawn onto captured frames
     */
    frameInfo: boolean;
}

export type TLayerKey = keyof ILayerSettings;

export const DEFAULT_LAYER_SETTINGS: ILayerSettings = {
    borders: true,
    graticule: true,
    terminator: true,
    frameInfo: true,
};

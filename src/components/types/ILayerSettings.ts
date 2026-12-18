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
     * storms as on a radar map, where the wind was fetched with the reflectivity (see StormComponent), not part of styles, off until turned on
     */
    storms: boolean;
    /**
     * the particles of the wind, wherever it was fetched locally for the instant (all its time ranges, each level as the style sets it, see WindUtil), part of styles
     * replaced the ranges shown one by one (globe.windRanges.v1): settings stored before count as on if any range was shown
     */
    wind: boolean;
    /**
     * show the earth rotating under a resting sun instead of the sun circling a resting, tilted globe (see EclipticTiltUtil.toQuaternion)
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
    /**
     * the color the image is washed out towards (0xrrggbb), white for a faint, bright base, dark for a dark one
     */
    washColor: number;
}

/**
 * the settings switched by a checkbox
 */
export type TLayerKey = { [K in keyof ILayerSettings]: ILayerSettings[K] extends boolean ? K : never }[keyof ILayerSettings];
/**
 * the settings that are a color (0xrrggbb)
 */
export type TLayerColorKey = 'washColor';
/**
 * the settings set by a slider, 0..1
 */
export type TLayerAmountKey = Exclude<{ [K in keyof ILayerSettings]: ILayerSettings[K] extends number ? K : never }[keyof ILayerSettings], TLayerColorKey>;

const COLOR_KEYS: readonly string[] = ['washColor'] satisfies TLayerColorKey[];

export const DEFAULT_LAYER_SETTINGS: ILayerSettings = {
    terminator: true,
    dayNight: true,
    atmosphere: true,
    axis: false,
    storms: false,
    wind: true,
    rotation: true,
    reliefHeight: 1,
    reliefShading: 1,
    wash: 0,
    washColor: 0xffffff,
};

/**
 * a stored value of a setting, validated against the type of its default: a boolean, a color (an integer 0..0xffffff) or an amount (clamped to 0..1), undefined if not usable
 */
export const sanitizeLayerSetting = (key: keyof ILayerSettings, value: unknown): ILayerSettings[keyof ILayerSettings] | undefined => {
    const fallback = DEFAULT_LAYER_SETTINGS[key];
    if (typeof fallback === 'boolean') {
        return typeof value === 'boolean' ? value : undefined;
    }
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        return undefined;
    }
    if (COLOR_KEYS.includes(key)) {
        return Number.isInteger(value) && value >= 0 && value <= 0xffffff ? value : undefined;
    }
    return Math.max(0, Math.min(1, value));
};

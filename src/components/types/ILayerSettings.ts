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
     * the varnish of a globe on a desk with a lamp above it (see GlossUtil), only while day and night are off, off for a dull surface like paper
     */
    gloss: boolean;
    /**
     * the earth's axis on the globe, the sun's daily path on the flat disc (see AxisComponent), off until turned on
     */
    axis: boolean;
    /**
     * storms as on a radar map, where the wind was fetched with the reflectivity (see StormComponent), switched among the items of the style (next to the wind and the clouds), off until turned on
     */
    storms: boolean;
    /**
     * show the earth rotating under a resting sun instead of the sun circling a resting, tilted globe (see EclipticTiltUtil.toQuaternion)
     */
    rotation: boolean;
    /**
     * the values of the place under the pointer next to it (see ReadoutComponent), switched in the view tab, not part of a style, off until turned on
     */
    readout: boolean;
    /**
     * the camera's vertical field of view in degrees (FOV_MIN..FOV_MAX), set in the view tab, not part of a style, stored in keys (see IKeyframeSample.fov), which set it while previewing and rendering
     */
    fov: number;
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
    /**
     * 0..1, the ground uneven like old paper (see PaperUtil), 0 for none
     */
    grain: number;
    /**
     * the ground colored by its elevation as in a physical atlas (see HypsometricUtil), switched among the items of the style, with the key of the tints (ISymbology.tintKey), off until turned on
     */
    tintsShown: boolean;
    /**
     * 0..1, the strength of the tints, kept while they are hidden (see toTintStrength)
     */
    tints: number;
    /**
     * the waterlines of engraved maps, fine lines along the coasts (see WaterlineUtil), switched among the items of the style like the tints, off until turned on
     */
    waterlinesShown: boolean;
    /**
     * 0..1, their opacity, kept while they are hidden (see toWaterlineOpacity)
     */
    waterlines: number;
    waterlineColor: number;
    /**
     * short strokes along the parallels and a thin coastline in place of the lines, as on older maps
     */
    waterlinesHatched: boolean;
    /**
     * the frame info as a cartouche, the framed title of an old map, in place of the instruments (see CartoucheUtil)
     */
    cartouche: boolean;
}

/**
 * the settings switched by a checkbox
 */
export type TLayerKey = { [K in keyof ILayerSettings]: ILayerSettings[K] extends boolean ? K : never }[keyof ILayerSettings];
/**
 * the settings that are a color (0xrrggbb)
 */
export type TLayerColorKey = 'washColor' | 'waterlineColor';
/**
 * the settings set by a slider, 0..1
 */
export type TLayerAmountKey = Exclude<{ [K in keyof ILayerSettings]: ILayerSettings[K] extends number ? K : never }[keyof ILayerSettings], TLayerColorKey | 'fov'>;

/**
 * the range of the field of view in degrees: narrow as a telephoto lens, wide beyond which the edges stretch too far
 */
export const FOV_MIN = 10;
export const FOV_MAX = 120;

const COLOR_KEYS: readonly string[] = ['washColor', 'waterlineColor'] satisfies TLayerColorKey[];

export const DEFAULT_LAYER_SETTINGS: ILayerSettings = {
    terminator: true,
    dayNight: true,
    atmosphere: true,
    gloss: true,
    axis: false,
    storms: false,
    rotation: true,
    readout: false,
    fov: 40,
    reliefHeight: 1,
    reliefShading: 1,
    wash: 0,
    washColor: 0xffffff,
    grain: 0,
    tintsShown: false,
    tints: 1,
    waterlinesShown: false,
    waterlines: 0.5,
    waterlineColor: 0xffffff,
    waterlinesHatched: false,
    cartouche: false,
};

/**
 * the strength the ground is tinted with, 0 while the tints are hidden
 */
export const toTintStrength = ({ tintsShown, tints }: Pick<ILayerSettings, 'tintsShown' | 'tints'>): number => tintsShown ? tints : 0;

/**
 * the opacity the waterlines are drawn with, 0 while they are hidden
 */
export const toWaterlineOpacity = ({ waterlinesShown, waterlines }: Pick<ILayerSettings, 'waterlinesShown' | 'waterlines'>): number => waterlinesShown ? waterlines : 0;

/**
 * stored settings from before the tints and the waterlines had switches of their own: an amount of 0 stood for none, once switched on they have the default one
 */
export const withSwitches = (stored: any): any => {
    if (!stored || typeof stored !== 'object') {
        return stored;
    }
    const switched = { ...stored };
    ([['tintsShown', 'tints'], ['waterlinesShown', 'waterlines']] as const).forEach(([shownKey, amountKey]) => {
        if (typeof stored[shownKey] !== 'boolean') {
            switched[shownKey] = stored[amountKey] > 0;
            switched[amountKey] = switched[shownKey] ? stored[amountKey] : DEFAULT_LAYER_SETTINGS[amountKey];
        }
    });
    return switched;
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
    if (key === 'fov') {
        return Math.max(FOV_MIN, Math.min(FOV_MAX, value));
    }
    if (COLOR_KEYS.includes(key)) {
        return Number.isInteger(value) && value >= 0 && value <= 0xffffff ? value : undefined;
    }
    return Math.max(0, Math.min(1, value));
};

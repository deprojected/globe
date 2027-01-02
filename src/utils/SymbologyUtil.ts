import { TLabelKind } from "../components/types/ILabelSymbol";
import { IEclipseLook, ILabelLook, IRouteLook, ISymbology } from "../components/types/ISymbology";
import { EclipseUtil } from "./EclipseUtil";
import { FlightUtil } from "./FlightUtil";
import { GeoJsonLayerUtil, sanitizeAreaLabels } from "./GeoJsonLayerUtil";
import { GroundLabelUtil } from "./GroundLabelUtil";
import { LabelSymbolUtil } from "./LabelSymbolUtil";
import { RouteSymbolUtil } from "./RouteSymbolUtil";
import { WindUtil } from "./WindUtil";
import { CloudUtil } from "./CloudUtil";
import { GroundPrintUtil } from "./GroundPrintUtil";
import { CompassRoseUtil } from "./CompassRoseUtil";
import { HourDialUtil } from "./HourDialUtil";
import { CreatureUtil } from "./CreatureUtil";
import { MountainUtil } from "./MountainUtil";
import { ScaleBarUtil } from "./ScaleBarUtil";
import { SunPathUtil } from "./SunPathUtil";
import { TintKeyUtil } from "./TintKeyUtil";

const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

const isColor = (value: unknown): value is number => isFiniteNumber(value) && Number.isInteger(value) && value >= 0 && value <= 0xffffff;

/**
 * a light fill, the ground stays readable below it
 */
const TRIANGLE_FILL_OPACITY = 0.2;
const BUFFER_FILL_OPACITY = 0.2;
/**
 * the feature of a buffer thinner than its rings (3 px)
 */
const BUFFER_FEATURE_WIDTH = 1.5;
/**
 * the largest letters of the radii along the rings of the buffers, in km, about as large as the labels when the whole globe is in view
 */
const BUFFER_RADIUS_SIZE = 250;
/**
 * smaller than the labels (17 px)
 */
const TRIANGLE_ANGLE_SIZE = 14;
const SUN_PATH_NUMBER_SIZE = 14;
/**
 * an amber that shows on dark and on bright ground
 */
const SUN_PATH_COLOR = 0xffb52e;
const SUN_PATH_KM = 1000;
const SUN_PATH_FILL_OPACITY = 0.15;

const toLabelLook = (kind: TLabelKind): ILabelLook => ({ symbols: LabelSymbolUtil.defaults(kind), length: GroundLabelUtil.DEFAULT_LENGTH });

const toRouteLook = (kind: TLabelKind, color: number): IRouteLook => ({ route: RouteSymbolUtil.create(color), label: toLabelLook(kind), labelShown: true });

const sanitizeLabelLook = (value: any, defaults: ILabelLook, kind: TLabelKind): ILabelLook => ({
    symbols: LabelSymbolUtil.sanitize(value?.symbols, kind),
    length: isFiniteNumber(value?.length) ? Math.max(0, value.length) : defaults.length,
});

const sanitizeRouteLook = (value: any, defaults: IRouteLook, kind: TLabelKind): IRouteLook => ({
    route: RouteSymbolUtil.sanitize(value?.route, defaults.route),
    label: sanitizeLabelLook(value?.label, defaults.label, kind),
    labelShown: typeof value?.labelShown === 'boolean' ? value.labelShown : defaults.labelShown,
});

/**
 * how the items of the layers panel look (see ISymbology): defaults, validation of stored ones, and the look of the moment, kept in the browser
 *
 * @author deprojected
 * @since 17.12.2026
 */
export class SymbologyUtil {

    /**
     * flights in the yellow of the first flight, great circles in its cyan, triangles in orange, buffers in green, sun paths in amber, eclipses in a dimmed sun, every label of a kind alike (see LabelSymbolUtil), the wind's levels by their defaults
     */
    static defaults(): ISymbology {
        const eclipse: IEclipseLook = { ...toRouteLook('eclipse', EclipseUtil.SOLAR_COLOR), position: 50 };
        return {
            flight: toRouteLook('flight', FlightUtil.COLORS[0]),
            label: toLabelLook('ground'),
            circle: toRouteLook('circle', FlightUtil.COLORS[1]),
            triangle: { ...toRouteLook('triangle', FlightUtil.COLORS[2]), restShown: false, angleShown: true, angleSize: TRIANGLE_ANGLE_SIZE, fillOpacity: TRIANGLE_FILL_OPACITY },
            buffer: {
                ...toRouteLook('buffer', FlightUtil.COLORS[3]),
                featureShown: true,
                featureLine: { ...RouteSymbolUtil.create(FlightUtil.COLORS[3]), width: BUFFER_FEATURE_WIDTH },
                radiusText: { ...GeoJsonLayerUtil.AREA_LABELS, shown: true, color: FlightUtil.COLORS[3], opacity: 0.95, size: BUFFER_RADIUS_SIZE, offset: 0 },
                fillOpacity: BUFFER_FILL_OPACITY, fillFade: true,
            },
            sunPath: { ...toRouteLook('sunPath', SUN_PATH_COLOR), km: SUN_PATH_KM, angleShown: true, timeShown: true, numberSize: SUN_PATH_NUMBER_SIZE, fillOpacity: SUN_PATH_FILL_OPACITY },
            eclipse,
            wind: {},
            cloud: CloudUtil.defaults(),
            scaleBar: { ...ScaleBarUtil.DEFAULT_LOOK },
            tintKey: { ...TintKeyUtil.DEFAULT_LOOK },
            compassRose: { ...CompassRoseUtil.DEFAULT_LOOK },
            hourDial: { ...HourDialUtil.DEFAULT_LOOK },
            mountains: { ...MountainUtil.DEFAULT_LOOK },
            creatures: { ...CreatureUtil.DEFAULT_LOOK },
        };
    }

    /**
     * a stored symbology, valid values kept, the defaults for the rest (i.e. of a style saved before it held the symbology)
     */
    static sanitize(value: any): ISymbology {
        const defaults = SymbologyUtil.defaults();
        return {
            flight: sanitizeRouteLook(value?.flight, defaults.flight, 'flight'),
            label: sanitizeLabelLook(value?.label, defaults.label, 'ground'),
            circle: sanitizeRouteLook(value?.circle, defaults.circle, 'circle'),
            triangle: {
                ...sanitizeRouteLook(value?.triangle, defaults.triangle, 'triangle'),
                restShown: typeof value?.triangle?.restShown === 'boolean' ? value.triangle.restShown : defaults.triangle.restShown,
                angleShown: typeof value?.triangle?.angleShown === 'boolean' ? value.triangle.angleShown : defaults.triangle.angleShown,
                angleSize: isFiniteNumber(value?.triangle?.angleSize) ? Math.max(4, value.triangle.angleSize) : defaults.triangle.angleSize,
                fillOpacity: isFiniteNumber(value?.triangle?.fillOpacity) ? Math.max(0, Math.min(1, value.triangle.fillOpacity)) : defaults.triangle.fillOpacity,
                // left out rather than undefined, as in the defaults
                ...(isColor(value?.triangle?.fillColor) ? { fillColor: value.triangle.fillColor } : {}),
            },
            buffer: {
                ...sanitizeRouteLook(value?.buffer, defaults.buffer, 'buffer'),
                featureShown: typeof value?.buffer?.featureShown === 'boolean' ? value.buffer.featureShown : defaults.buffer.featureShown,
                featureLine: RouteSymbolUtil.sanitize(value?.buffer?.featureLine, defaults.buffer.featureLine),
                // always on the line
                radiusText: { ...sanitizeAreaLabels(value?.buffer?.radiusText, defaults.buffer.radiusText, 'point'), offset: 0 },
                fillOpacity: isFiniteNumber(value?.buffer?.fillOpacity) ? Math.max(0, Math.min(1, value.buffer.fillOpacity)) : defaults.buffer.fillOpacity,
                fillFade: typeof value?.buffer?.fillFade === 'boolean' ? value.buffer.fillFade : defaults.buffer.fillFade,
                ...(isColor(value?.buffer?.fillColor) ? { fillColor: value.buffer.fillColor } : {}),
            },
            sunPath: {
                ...sanitizeRouteLook(value?.sunPath, defaults.sunPath, 'sunPath'),
                km: SunPathUtil.RADII_KM.includes(value?.sunPath?.km) ? value.sunPath.km : defaults.sunPath.km,
                angleShown: typeof value?.sunPath?.angleShown === 'boolean' ? value.sunPath.angleShown : defaults.sunPath.angleShown,
                timeShown: typeof value?.sunPath?.timeShown === 'boolean' ? value.sunPath.timeShown : defaults.sunPath.timeShown,
                numberSize: isFiniteNumber(value?.sunPath?.numberSize) ? Math.max(4, value.sunPath.numberSize) : defaults.sunPath.numberSize,
                fillOpacity: isFiniteNumber(value?.sunPath?.fillOpacity) ? Math.max(0, Math.min(1, value.sunPath.fillOpacity)) : defaults.sunPath.fillOpacity,
                ...(isColor(value?.sunPath?.fillColor) ? { fillColor: value.sunPath.fillColor } : {}),
            },
            eclipse: {
                ...sanitizeRouteLook(value?.eclipse, defaults.eclipse, 'eclipse'),
                position: isFiniteNumber(value?.eclipse?.position) ? Math.max(0, Math.min(100, value.eclipse.position)) : defaults.eclipse.position,
            },
            wind: WindUtil.toSanitizedWind(value?.wind),
            cloud: CloudUtil.sanitize(value?.cloud),
            scaleBar: GroundPrintUtil.sanitizeLook(ScaleBarUtil, value?.scaleBar, defaults.scaleBar),
            // stored before there was a key on the ground: in the color of the scale bar, which suits the style
            tintKey: GroundPrintUtil.sanitizeLook(TintKeyUtil, value?.tintKey, { ...defaults.tintKey, color: GroundPrintUtil.sanitizeLook(ScaleBarUtil, value?.scaleBar, defaults.scaleBar).color }),
            // the same for the compass rose, the hour dial, the mountains and the creatures
            hourDial: GroundPrintUtil.sanitizeLook(HourDialUtil, value?.hourDial, { ...defaults.hourDial, color: GroundPrintUtil.sanitizeLook(ScaleBarUtil, value?.scaleBar, defaults.scaleBar).color }),
            mountains: MountainUtil.sanitizeLook(value?.mountains, { ...defaults.mountains, color: GroundPrintUtil.sanitizeLook(ScaleBarUtil, value?.scaleBar, defaults.scaleBar).color }),
            creatures: CreatureUtil.sanitizeLook(value?.creatures, { ...defaults.creatures, color: GroundPrintUtil.sanitizeLook(ScaleBarUtil, value?.scaleBar, defaults.scaleBar).color }),
            compassRose: CompassRoseUtil.sanitizeLook(value?.compassRose, { ...defaults.compassRose, color: GroundPrintUtil.sanitizeLook(ScaleBarUtil, value?.scaleBar, defaults.scaleBar).color }),
        };
    }

    static readonly STORAGE_KEY = 'globe.symbology.v1';

    static load(): ISymbology {
        try {
            const stored = JSON.parse(window.localStorage.getItem(SymbologyUtil.STORAGE_KEY) ?? '{}');
            return SymbologyUtil.sanitize({
                ...stored,
                scaleBar: GroundPrintUtil.withEarlierSizes(ScaleBarUtil, stored?.scaleBar),
                tintKey: GroundPrintUtil.withEarlierSizes(TintKeyUtil, stored?.tintKey),
                compassRose: GroundPrintUtil.withEarlierSizes(CompassRoseUtil, stored?.compassRose),
            });
        } catch {
            return SymbologyUtil.defaults();
        }
    }

    /**
     * @returns false if the symbology could not be stored
     */
    static save(symbology: ISymbology): boolean {
        try {
            window.localStorage.setItem(SymbologyUtil.STORAGE_KEY, JSON.stringify(symbology));
            return true;
        } catch (error) {
            console.warn('failed to store the symbology', error);
            return false;
        }
    }

}

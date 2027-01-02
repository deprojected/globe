import { ILabelSymbols, ILeaderSymbol, ITextSymbol, TLabelKind } from "../components/types/ILabelSymbol";
import { isFontStyle, isTextFont } from "./FontUtil";

const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const isColor = (value: unknown): value is number => isFiniteNumber(value) && value >= 0 && value <= 0xffffff;
const isOpacity = (value: unknown): value is number => isFiniteNumber(value) && value >= 0 && value <= 1;

/**
 * the text of every label: the font of the frame info, plain, light, 90% opaque, 17 px, with a soft dark halo
 */
const DEFAULT_TEXT: ITextSymbol = { type: 'text', font: 'hud', fontStyle: 'plain', color: 0xe6e6e6, opacity: 0.9, size: 17, haloColor: 0x000000, haloOpacity: 0.8, haloWidth: 4 };

/**
 * the leader line: 1.5 px, 90% opaque, light
 */
const DEFAULT_LEADER: ILeaderSymbol = { type: 'leader', color: 0xe6e6e6, opacity: 0.9, width: 1.5, dashed: false, dotSize: 0, colorFromOwner: false };

/**
 * the leader per kind: a dot where a label marks a place (on the ground, at the ends of a great circle, at the corners of a triangle), the owner's color where it is attached to a line of it (flights, eclipses)
 */
const DEFAULTS: Record<TLabelKind, ILabelSymbols> = {
    ground: { text: DEFAULT_TEXT, leader: { ...DEFAULT_LEADER, dotSize: 6 } },
    flight: { text: DEFAULT_TEXT, leader: { ...DEFAULT_LEADER, colorFromOwner: true } },
    circle: { text: DEFAULT_TEXT, leader: { ...DEFAULT_LEADER, dotSize: 6 } },
    triangle: { text: DEFAULT_TEXT, leader: { ...DEFAULT_LEADER, dotSize: 6 } },
    buffer: { text: DEFAULT_TEXT, leader: { ...DEFAULT_LEADER, dotSize: 6 } },
    sunPath: { text: DEFAULT_TEXT, leader: { ...DEFAULT_LEADER, dotSize: 6 } },
    eclipse: { text: DEFAULT_TEXT, leader: { ...DEFAULT_LEADER, colorFromOwner: true } },
};

/**
 * the properties of the text and the leader symbol, with what makes a value valid (for stored symbols)
 */
const TEXT_PROPS: Record<keyof Omit<ITextSymbol, 'type'>, (value: unknown) => boolean> = {
    font: isTextFont,
    fontStyle: isFontStyle,
    color: isColor,
    opacity: isOpacity,
    size: value => isFiniteNumber(value) && value >= 4,
    haloColor: isColor,
    haloOpacity: isOpacity,
    haloWidth: value => isFiniteNumber(value) && value >= 0,
};
const LEADER_PROPS: Record<keyof Omit<ILeaderSymbol, 'type'>, (value: unknown) => boolean> = {
    color: isColor,
    opacity: isOpacity,
    width: value => isFiniteNumber(value) && value >= 0.5,
    dashed: value => typeof value === 'boolean',
    dotSize: value => isFiniteNumber(value) && value >= 0,
    colorFromOwner: value => typeof value === 'boolean',
};

/**
 * a stored symbol: its valid properties over the defaults
 */
const sanitizeProps = <T extends object>(value: any, defaults: T, props: Record<string, (value: unknown) => boolean>): T => {
    const result: Record<string, unknown> = { ...defaults as Record<string, unknown> };
    if (value && typeof value === 'object') {
        Object.entries(props).forEach(([key, valid]) => {
            if (valid(value[key])) {
                result[key] = value[key];
            }
        });
    }
    return result as T;
};

/**
 * symbols of the labels: defaults per kind of label (flights, eclipses, great circles, triangles, buffers, sun paths, labels on the ground), all labels of a kind look the same (see ISymbology)
 *
 * @author deprojected
 * @since 13.12.2026
 */
export class LabelSymbolUtil {

    /**
     * the symbols the labels of a kind start from
     */
    static defaults(kind: TLabelKind): ILabelSymbols {
        return JSON.parse(JSON.stringify(DEFAULTS[kind]));
    }

    /**
     * the symbols a label is drawn with, the leader in its owner's color if it takes it
     * @param ownerColor the color of what the label belongs to, undefined for labels on the ground
     */
    static resolve(symbols: ILabelSymbols, ownerColor?: number): ILabelSymbols {
        return symbols.leader.colorFromOwner && ownerColor !== undefined ? { ...symbols, leader: { ...symbols.leader, color: ownerColor } } : symbols;
    }

    /**
     * stored symbols of a kind, only valid values kept, the kind's defaults for the rest
     */
    static sanitize(value: any, kind: TLabelKind): ILabelSymbols {
        const defaults = DEFAULTS[kind];
        return {
            text: { ...sanitizeProps<ITextSymbol>(value?.text, defaults.text, TEXT_PROPS), type: 'text' },
            leader: { ...sanitizeProps<ILeaderSymbol>(value?.leader, defaults.leader, LEADER_PROPS), type: 'leader' },
        };
    }

}

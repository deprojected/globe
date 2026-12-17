import { ILabelOverride, ILabelSymbols, ILeaderSymbol, ITextSymbol, TLabelKind } from "../components/types/ILabelSymbol";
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
 * the leader per kind: a dot where a label marks a place (on the ground, at the ends of a great circle), the owner's color where it is attached to a line of it (flights, eclipses)
 */
const DEFAULTS: Record<TLabelKind, ILabelSymbols> = {
    ground: { text: DEFAULT_TEXT, leader: { ...DEFAULT_LEADER, dotSize: 6 } },
    flight: { text: DEFAULT_TEXT, leader: { ...DEFAULT_LEADER, colorFromOwner: true } },
    circle: { text: DEFAULT_TEXT, leader: { ...DEFAULT_LEADER, dotSize: 6 } },
    eclipse: { text: DEFAULT_TEXT, leader: { ...DEFAULT_LEADER, colorFromOwner: true } },
};

/**
 * the properties of the text and the leader symbol, with what makes a value valid (for stored overrides)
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
 * the valid properties of a stored object, undefined if there are none
 */
const pickValid = <T extends object>(value: any, props: Record<string, (value: unknown) => boolean>): Partial<T> | undefined => {
    if (!value || typeof value !== 'object') {
        return undefined;
    }
    const result: Record<string, unknown> = {};
    Object.entries(props).forEach(([key, valid]) => {
        if (valid(value[key])) {
            result[key] = value[key];
        }
    });
    return Object.keys(result).length > 0 ? result as Partial<T> : undefined;
};

/**
 * symbols of the labels: defaults per kind of label (flights, eclipses, great circles, labels on the ground), and what single labels change on them
 *
 * @author deprojected
 * @since 13.12.2026
 */
export class LabelSymbolUtil {

    /**
     * the symbols a label of the kind starts from
     */
    static defaults(kind: TLabelKind): ILabelSymbols {
        return JSON.parse(JSON.stringify(DEFAULTS[kind]));
    }

    /**
     * the symbols a label is drawn with: the defaults of its kind with what the label changes, the leader in its owner's color if it takes it
     * @param ownerColor the color of what the label belongs to, undefined for labels on the ground
     */
    static resolve(kind: TLabelKind, override: ILabelOverride | undefined, ownerColor?: number): ILabelSymbols {
        const base = DEFAULTS[kind];
        const leader: ILeaderSymbol = { ...base.leader, ...override?.leader, type: 'leader' };
        return {
            text: { ...base.text, ...override?.text, type: 'text' },
            leader: leader.colorFromOwner && ownerColor !== undefined ? { ...leader, color: ownerColor } : leader,
        };
    }

    /**
     * a stored override of a single label, only valid values kept, undefined if none is
     */
    static sanitizeOverride(value: any): ILabelOverride | undefined {
        const text = pickValid<ITextSymbol>(value?.text, TEXT_PROPS);
        const leader = pickValid<ILeaderSymbol>(value?.leader, LEADER_PROPS);
        if (!text && !leader) {
            return undefined;
        }
        return { ...(text ? { text } : {}), ...(leader ? { leader } : {}) };
    }

}

/**
 * a stored override as a property to spread into a sanitized label, nothing if there is none
 */
export const withLabelSymbol = (value: any): { labelSymbol?: ILabelOverride } => {
    const labelSymbol = LabelSymbolUtil.sanitizeOverride(value);
    return labelSymbol ? { labelSymbol } : {};
};

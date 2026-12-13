import { ILabelOverride, ILabelSymbols, ILeaderSymbol, ITextSymbol, TLabelKind, TLabelStyles } from "../components/types/ILabelSymbol";

/**
 * the base symbols of the labels, small, written on every change
 */
const STORAGE_KEY = 'globe.labelStyles.v1';

const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const isColor = (value: unknown): value is number => isFiniteNumber(value) && value >= 0 && value <= 0xffffff;
const isOpacity = (value: unknown): value is number => isFiniteNumber(value) && value >= 0 && value <= 1;

/**
 * the text as it was before labels had symbols: light, 90% opaque, 17 px, with a soft dark halo
 */
const DEFAULT_TEXT: ITextSymbol = { type: 'text', color: 0xe6e6e6, opacity: 0.9, size: 17, haloColor: 0x000000, haloOpacity: 0.8, haloWidth: 4 };

/**
 * the leader line as it was: 1.5 px, 90% opaque, light on the ground and for great circles, in the color of flights and eclipses
 */
const DEFAULT_LEADER: ILeaderSymbol = { type: 'leader', color: 0xe6e6e6, opacity: 0.9, width: 1.5, dashed: false, dotSize: 0, colorFromOwner: false };

const DEFAULTS: TLabelStyles = {
    ground: { visible: true, text: DEFAULT_TEXT, leader: { ...DEFAULT_LEADER, dotSize: 6 } },
    flight: { visible: true, text: DEFAULT_TEXT, leader: { ...DEFAULT_LEADER, colorFromOwner: true } },
    circle: { visible: true, text: DEFAULT_TEXT, leader: { ...DEFAULT_LEADER, dotSize: 6 } },
    eclipse: { visible: true, text: DEFAULT_TEXT, leader: { ...DEFAULT_LEADER, colorFromOwner: true } },
};

/**
 * the properties of the text and the leader symbol, with what makes a value valid (for stored symbols and overrides)
 */
const TEXT_PROPS: Record<keyof Omit<ITextSymbol, 'type'>, (value: unknown) => boolean> = {
    color: isColor,
    opacity: isOpacity,
    size: value => isFiniteNumber(value) && value >= 4,
    haloColor: isColor,
    haloOpacity: isOpacity,
    haloWidth: value => isFiniteNumber(value) && value >= 0,
};
const LEADER_PROPS: Record<keyof Omit<ILeaderSymbol, 'type' | 'colorFromOwner'>, (value: unknown) => boolean> = {
    color: isColor,
    opacity: isOpacity,
    width: value => isFiniteNumber(value) && value >= 0.5,
    dashed: value => typeof value === 'boolean',
    dotSize: value => isFiniteNumber(value) && value >= 0,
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
 * a stored override as a property to spread into a sanitized label, nothing if there is none
 */
export const withLabelSymbol = (value: any): { labelSymbol?: ILabelOverride } => {
    const labelSymbol = LabelSymbolUtil.sanitizeOverride(value);
    return labelSymbol ? { labelSymbol } : {};
};

/**
 * symbols of the labels: base symbols per kind of label (flights, eclipses, great circles, labels on the ground), and what single labels change on them
 *
 * @author deprojected
 * @since 13.12.2026
 */
export class LabelSymbolUtil {

    static readonly KINDS: TLabelKind[] = ['ground', 'flight', 'circle', 'eclipse'];

    /**
     * the base symbols as labels looked before they had symbols
     */
    static defaults(): TLabelStyles {
        return JSON.parse(JSON.stringify(DEFAULTS));
    }

    /**
     * the symbols a label is drawn with: the base symbols of its kind with what the label changes, the leader in its owner's color if the base symbol says so (and the label sets no color of its own)
     * @param ownerColor the color of what the label belongs to, undefined for labels on the ground
     */
    static resolve(base: ILabelSymbols, override: ILabelOverride | undefined, ownerColor?: number): ILabelSymbols {
        const leaderColor = override?.leader?.color ?? (base.leader.colorFromOwner && ownerColor !== undefined ? ownerColor : base.leader.color);
        return {
            visible: base.visible,
            text: { ...base.text, ...override?.text, type: 'text' },
            leader: { ...base.leader, ...override?.leader, color: leaderColor, type: 'leader' },
        };
    }

    /**
     * stored or imported base symbols, validated, missing or invalid values from the defaults
     */
    static sanitize(value: any): TLabelStyles {
        const styles = LabelSymbolUtil.defaults();
        LabelSymbolUtil.KINDS.forEach(kind => {
            const stored = value?.[kind];
            styles[kind] = {
                visible: typeof stored?.visible === 'boolean' ? stored.visible : styles[kind].visible,
                text: { ...styles[kind].text, ...pickValid<ITextSymbol>(stored?.text, TEXT_PROPS) },
                leader: {
                    ...styles[kind].leader,
                    ...pickValid<ILeaderSymbol>(stored?.leader, LEADER_PROPS),
                    colorFromOwner: typeof stored?.leader?.colorFromOwner === 'boolean' ? stored.leader.colorFromOwner : styles[kind].leader.colorFromOwner,
                },
            };
        });
        return styles;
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

    static load(): TLabelStyles {
        try {
            return LabelSymbolUtil.sanitize(JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? 'null'));
        } catch {
            return LabelSymbolUtil.defaults();
        }
    }

    /**
     * @returns false if the symbols could not be stored
     */
    static save(styles: TLabelStyles): boolean {
        try {
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify(styles));
            return true;
        } catch {
            return false;
        }
    }

}

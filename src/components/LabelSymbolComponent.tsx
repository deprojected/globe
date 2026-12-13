import { useState } from "react";
import { LabelSymbolUtil } from "../utils/LabelSymbolUtil";
import { SymbolUtil, TSymbolProp, TSymbolValue } from "../utils/SymbolUtil";
import { IDerivedColor, SymbolDialog, SymbolSwatch } from "./SymbolComponent";
import { ILabelOverride, ILabelSymbols } from "./types/ILabelSymbol";
import { CHECKBOX_STYLE, ROW_STYLE } from "./panelStyles";

type TPart = 'text' | 'leader';

export interface ILabelSymbolSwatchesProps {
    /**
     * what the symbols belong to, i.e. "flight labels" or "DAL40", the dialog's title starts with it
     */
    title: string;
    /**
     * the base symbols of the kind of label
     */
    base: ILabelSymbols;
    /**
     * what owns the labels, i.e. "flight", for the leader's "from flight" color, undefined for labels on the ground (they have no owner)
     */
    owner?: string;
    /**
     * set for the symbols of a single label: they change the base symbols, an owner color is used if the base symbol says so
     */
    item?: {
        override?: ILabelOverride;
        ownerColor?: number;
        onChange: (override: ILabelOverride | undefined) => void;
        /**
         * the label shown, a checkbox before the swatches, left out where the item has its own (labels on the ground)
         */
        shown?: {
            checked: boolean;
            onChange: (shown: boolean) => void;
        };
    };
    /**
     * set for the base symbols
     */
    onBaseChange?: (base: ILabelSymbols) => void;
}

/**
 * an override without the parts that change nothing, undefined if no part does
 */
const toOverride = (override: ILabelOverride): ILabelOverride | undefined => {
    const result: ILabelOverride = {};
    if (override.text && Object.keys(override.text).length > 0) {
        result.text = override.text;
    }
    if (override.leader && Object.keys(override.leader).length > 0) {
        result.leader = override.leader;
    }
    return Object.keys(result).length > 0 ? result : undefined;
};

/**
 * the text and the leader symbol of labels as two swatches, each opening its dialog
 * for the base symbols of a kind of label, or for a single label (which changes the base symbols where it sets a property)
 *
 * @author deprojected
 * @since 13.12.2026
 */
function LabelSymbolSwatches(props: ILabelSymbolSwatchesProps) {

    const { title, base, owner, item, onBaseChange } = props;

    const [editing, setEditing] = useState<{ part: TPart, anchor: DOMRect }>();

    // the base symbols as they are (the leader's own color, also when it takes the owner's), a label's as drawn
    const symbols = item ? LabelSymbolUtil.resolve(base, item.override, item.ownerColor) : base;

    const toggle = (part: TPart, anchor: DOMRect) => setEditing(prev => prev?.part === part ? undefined : { part, anchor });

    const changeBase = (part: TPart, prop: TSymbolProp, value: TSymbolValue) => {
        if (!onBaseChange) {
            return;
        }
        if (part === 'text') {
            onBaseChange({ ...base, text: SymbolUtil.set(base.text, prop, value) });
        } else {
            // picking a color takes it instead of the owner's
            const leader = SymbolUtil.set(base.leader, prop, value);
            onBaseChange({ ...base, leader: prop === 'color' ? { ...leader, colorFromOwner: false } : leader });
        }
    };

    const changeItem = (part: TPart, prop: TSymbolProp, value: TSymbolValue) => {
        if (!item) {
            return;
        }
        const override = item.override ?? {};
        item.onChange(toOverride({ ...override, [part]: SymbolUtil.setOverride(override[part], prop, value) }));
    };

    const resetItem = (part: TPart, prop?: TSymbolProp) => {
        if (!item) {
            return;
        }
        const override = item.override ?? {};
        item.onChange(toOverride({ ...override, [part]: prop ? SymbolUtil.resetOverride(override[part], prop) : undefined }));
    };

    const derivedColor = (): IDerivedColor | undefined => {
        if (!owner) {
            return undefined;
        }
        const label = `from ${owner}`;
        const derivedTitle = `the leader line and its dot take the ${owner}'s color`;
        if (item) {
            return { prop: 'color', label, title: derivedTitle, checked: base.leader.colorFromOwner && item.ownerColor !== undefined };
        }
        return {
            prop: 'color',
            label,
            title: derivedTitle,
            checked: base.leader.colorFromOwner,
            onChange: checked => onBaseChange?.({ ...base, leader: { ...base.leader, colorFromOwner: checked } }),
        };
    };

    // the base symbols show all labels of the kind or none, a label shows itself or not, but only while its kind is shown
    const shown = item ? item.shown : { checked: base.visible, onChange: (visible: boolean) => onBaseChange?.({ ...base, visible }) };
    const shownTitle = item
        ? `show this label${base.visible ? '' : ' (labels of this kind are hidden, see the title row of the section)'}`
        : `show the ${title} (each can still be hidden on its own)`;

    const partTitle = (part: TPart) => `${title}: ${part === 'text' ? 'text' : 'leader line'}`;

    return (
        <span style={{ ...ROW_STYLE, flexShrink: 0 }}>
            {shown ? (
                <input
                    type="checkbox"
                    style={{ ...CHECKBOX_STYLE, flexShrink: 0, opacity: item && !base.visible ? 0.5 : 1 }}
                    checked={shown.checked}
                    title={shownTitle}
                    onChange={e => shown.onChange(e.target.checked)}
                />
            ) : null}
            <SymbolSwatch
                symbol={symbols.text}
                title={item ? `text of this label${item.override?.text ? ' (sets its own properties)' : ''}` : `text of all ${title}, unless a label sets its own`}
                active={editing?.part === 'text'}
                onClick={anchor => toggle('text', anchor)}
            />
            <SymbolSwatch
                symbol={symbols.leader}
                title={item ? `leader line of this label${item.override?.leader ? ' (sets its own properties)' : ''}` : `leader line of all ${title}, unless a label sets its own`}
                active={editing?.part === 'leader'}
                onClick={anchor => toggle('leader', anchor)}
            />
            {editing ? (
                <SymbolDialog
                    anchor={editing.anchor}
                    title={partTitle(editing.part)}
                    symbol={symbols[editing.part]}
                    value={item ? { override: item.override?.[editing.part], noun: 'label', onReset: prop => resetItem(editing.part, prop) } : undefined}
                    derivedColor={editing.part === 'leader' ? derivedColor() : undefined}
                    onChange={(prop, value) => item ? changeItem(editing.part, prop, value) : changeBase(editing.part, prop, value)}
                    onClose={() => setEditing(undefined)}
                />
            ) : null}
        </span>
    );

}

export default LabelSymbolSwatches;

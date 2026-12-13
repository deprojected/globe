import { useState } from "react";
import { LabelSymbolUtil } from "../utils/LabelSymbolUtil";
import { SymbolUtil, TSymbolProp, TSymbolValue } from "../utils/SymbolUtil";
import { IDerivedColor, SymbolDialog, SymbolSwatch } from "./SymbolComponent";
import { ILabelOverride, TLabelKind } from "./types/ILabelSymbol";
import { CHECKBOX_STYLE, ROW_STYLE } from "./panelStyles";

type TPart = 'text' | 'leader';

export interface ILabelSymbolSwatchesProps {
    /**
     * what the label belongs to, i.e. "DAL40", the dialog's title starts with it
     */
    title: string;
    /**
     * the kind of label, it gives the defaults (see LabelSymbolUtil.defaults)
     */
    kind: TLabelKind;
    /**
     * what owns the label, i.e. "flight", for the leader's "from flight" color, undefined for labels on the ground (they have no owner)
     */
    owner?: string;
    ownerColor?: number;
    /**
     * what the label changes on the defaults of its kind
     */
    override?: ILabelOverride;
    onChange: (override: ILabelOverride | undefined) => void;
    /**
     * the label shown, a checkbox before the swatches, left out where the item has its own (labels on the ground)
     */
    shown?: {
        checked: boolean;
        onChange: (shown: boolean) => void;
    };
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
 * the text and the leader symbol of a label as two swatches, each opening its dialog, with a checkbox to show the label
 *
 * @author deprojected
 * @since 13.12.2026
 */
function LabelSymbolSwatches(props: ILabelSymbolSwatchesProps) {

    const { title, kind, owner, ownerColor, override, onChange, shown } = props;

    const [editing, setEditing] = useState<{ part: TPart, anchor: DOMRect }>();

    const symbols = LabelSymbolUtil.resolve(kind, override, ownerColor);

    const toggle = (part: TPart, anchor: DOMRect) => setEditing(prev => prev?.part === part ? undefined : { part, anchor });

    const change = (part: TPart, prop: TSymbolProp, value: TSymbolValue) => {
        const current = override ?? {};
        let next = SymbolUtil.setOverride(current[part], prop, value);
        if (part === 'leader' && prop === 'color') {
            // picking a color takes it instead of the owner's
            next = { ...next, colorFromOwner: false };
        }
        onChange(toOverride({ ...current, [part]: next }));
    };

    const derivedColor = (): IDerivedColor | undefined => {
        if (!owner || ownerColor === undefined) {
            return undefined;
        }
        return {
            prop: 'color',
            label: `from ${owner}`,
            title: `the leader line and its dot take the ${owner}'s color`,
            checked: symbols.leader.colorFromOwner,
            onChange: checked => onChange(toOverride({ ...override, leader: { ...override?.leader, colorFromOwner: checked } })),
        };
    };

    return (
        <span style={{ ...ROW_STYLE, flexShrink: 0 }}>
            {shown ? (
                <input
                    type="checkbox"
                    style={{ ...CHECKBOX_STYLE, flexShrink: 0 }}
                    checked={shown.checked}
                    title="show the label"
                    onChange={e => shown.onChange(e.target.checked)}
                />
            ) : null}
            <SymbolSwatch
                symbol={symbols.text}
                title="text of this label"
                active={editing?.part === 'text'}
                onClick={anchor => toggle('text', anchor)}
            />
            <SymbolSwatch
                symbol={symbols.leader}
                title="leader line of this label"
                active={editing?.part === 'leader'}
                onClick={anchor => toggle('leader', anchor)}
            />
            {editing ? (
                <SymbolDialog
                    anchor={editing.anchor}
                    title={`${title}: ${editing.part === 'text' ? 'text' : 'leader line'}`}
                    symbol={symbols[editing.part]}
                    derivedColor={editing.part === 'leader' ? derivedColor() : undefined}
                    onChange={(prop, value) => change(editing.part, prop, value)}
                    onClose={() => setEditing(undefined)}
                />
            ) : null}
        </span>
    );

}

export default LabelSymbolSwatches;

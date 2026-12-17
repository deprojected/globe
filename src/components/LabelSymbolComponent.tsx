import { useState } from "react";
import { LabelSymbolUtil } from "../utils/LabelSymbolUtil";
import { SymbolUtil, TSymbolProp, TSymbolValue } from "../utils/SymbolUtil";
import { IDerivedColor, SymbolDialog, SymbolSwatch } from "./SymbolComponent";
import { ILabelSymbols } from "./types/ILabelSymbol";
import { ROW_STYLE } from "./panelStyles";

type TPart = 'text' | 'leader';

export interface ILabelSymbolSwatchesProps {
    /**
     * what the labels belong to, i.e. "flights", the dialog's title starts with it
     */
    title: string;
    symbols: ILabelSymbols;
    onChange: (symbols: ILabelSymbols) => void;
    /**
     * what owns the labels, i.e. "flight", for the leader's "from flight" color, undefined for labels on the ground (they have no owner)
     */
    owner?: string;
    ownerColor?: number;
}

/**
 * the text and the leader symbol of the labels of a kind as two swatches, each opening its dialog
 *
 * @author deprojected
 * @since 13.12.2026
 */
function LabelSymbolSwatches(props: ILabelSymbolSwatchesProps) {

    const { title, symbols, onChange, owner, ownerColor } = props;

    const [editing, setEditing] = useState<{ part: TPart, anchor: DOMRect }>();

    // the leader as drawn, in its owner's color if it takes it
    const resolved = LabelSymbolUtil.resolve(symbols, ownerColor);

    const toggle = (part: TPart, anchor: DOMRect) => setEditing(prev => prev?.part === part ? undefined : { part, anchor });

    const change = (part: TPart, prop: TSymbolProp, value: TSymbolValue) => {
        if (part === 'text') {
            onChange({ ...symbols, text: SymbolUtil.set(symbols.text, prop, value) });
        } else {
            const leader = SymbolUtil.set(symbols.leader, prop, value);
            // picking a color takes it instead of the owner's
            onChange({ ...symbols, leader: prop === 'color' ? { ...leader, colorFromOwner: false } : leader });
        }
    };

    const derivedColor = (): IDerivedColor | undefined => {
        if (!owner || ownerColor === undefined) {
            return undefined;
        }
        return {
            prop: 'color',
            label: `from ${owner}`,
            title: `the leader lines and their dots take the color of the ${owner}s' lines`,
            checked: symbols.leader.colorFromOwner,
            // the leader keeps the color it had, so it does not jump when it gets its own
            onChange: checked => onChange({ ...symbols, leader: { ...symbols.leader, colorFromOwner: checked, color: resolved.leader.color } }),
        };
    };

    return (
        <span style={{ ...ROW_STYLE, flexShrink: 0 }}>
            <SymbolSwatch
                symbol={resolved.text}
                title={`text of the labels (${title})`}
                active={editing?.part === 'text'}
                onClick={anchor => toggle('text', anchor)}
            />
            <SymbolSwatch
                symbol={resolved.leader}
                title={`leader lines of the labels (${title})`}
                active={editing?.part === 'leader'}
                onClick={anchor => toggle('leader', anchor)}
            />
            {editing ? (
                <SymbolDialog
                    anchor={editing.anchor}
                    title={`${title}: ${editing.part === 'text' ? 'label text' : 'leader line'}`}
                    symbol={resolved[editing.part]}
                    derivedColor={editing.part === 'leader' ? derivedColor() : undefined}
                    onChange={(prop, value) => change(editing.part, prop, value)}
                    onClose={() => setEditing(undefined)}
                />
            ) : null}
        </span>
    );

}

export default LabelSymbolSwatches;

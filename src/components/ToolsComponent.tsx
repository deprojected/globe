import { Box, Button } from "@mui/material";
import { DrawingUtil } from "../utils/DrawingUtil";
import { TPolygonTool } from "../utils/PolygonToolUtil";
import { IToolPick, TToolSlot } from "../utils/useTools";
import { DraftField } from "./DrawingsComponent";
import { Pane, PaneLabel, PaneNote, PanePickButton, PaneRow, PaneSection, PaneSelect, PaneToggleChip } from "./PaneUi";
import { IDrawing } from "./types/IDrawing";

export interface IToolsProps {
    /**
     * see useTools
     */
    control: {
        tool: TPolygonTool;
        setTool: (tool: TPolygonTool) => void;
        picks: Partial<Record<TToolSlot, IToolPick>>;
        changePick: (slot: TToolSlot, key: string) => void;
        swap: () => void;
        group: string;
        setGroup: (group: string) => void;
        slot?: TToolSlot;
        /**
         * pick a polygon on the globe, undefined stops
         */
        pick: (slot?: TToolSlot) => void;
        canRun: boolean;
        run: () => void;
        result?: { id: string, name: string, group: string };
    };
    drawings: IDrawing[];
    /**
     * show a result in the content tab
     */
    onShow: (id: string) => void;
    disabled: boolean;
}

const TOOLS: { tool: TPolygonTool, text: string, title: string }[] = [
    { tool: 'intersect', text: 'what A and B have in common', title: 'the area that is in both polygons' },
    { tool: 'union', text: 'A and B together', title: 'the area that is in either of the polygons, as one' },
    { tool: 'difference', text: 'A without B', title: 'the area of the first polygon that is not in the second one' },
];

const GROUPS_ID = 'tool-groups';

/**
 * the tools tab: making a new polygon of two others, i.e. the part of a buffer that lies in a country
 *
 * @author deprojected
 * @since 29.12.2026
 */
function ToolsComponent(props: IToolsProps) {

    const { control, drawings, onShow, disabled } = props;
    const { tool, setTool, picks, changePick, swap, group, setGroup, slot, pick, canRun, run, result } = control;

    const toSlot = (id: TToolSlot) => {
        const picked = picks[id];
        const letter = id.toUpperCase();
        const sources = picked ? [picked.source, ...picked.others].sort((a, b) => a.key < b.key ? -1 : 1) : [];
        return (
            <Box key={id} role="group" aria-label={`polygon ${letter}`} sx={{ mt: '6px' }}>
                {picked ? (
                    <PaneRow>
                        <PaneLabel>{letter}</PaneLabel>
                        <PaneSelect value={picked.source.key} disabled={disabled} aria-label={`polygon ${letter}`} title="the polygon picked, and the others at the place clicked" onChange={e => changePick(id, e.target.value)}>
                            {sources.map(({ key, name, origin }) => <option key={key} value={key}>{name === origin ? name : `${name} (${origin})`}</option>)}
                        </PaneSelect>
                    </PaneRow>
                ) : null}
                <PanePickButton
                    active={slot === id}
                    disabled={disabled}
                    idle={picked ? `pick another ${letter}` : `pick polygon ${letter}`}
                    picking={`click polygon ${letter}`}
                    title="click this, then a polygon on the globe: of a visible layer, i.e. a country, a buffer, a triangle or a drawing"
                    onClick={() => pick(slot === id ? undefined : id)}
                />
            </Box>
        );
    };

    return (
        <Pane>
            <PaneSection title="combine polygons" />
            <Box role="group" aria-label="tool" sx={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                {TOOLS.map(t => <PaneToggleChip key={t.tool} on={tool === t.tool} label={t.tool} title={t.title} onToggle={() => setTool(t.tool)} />)}
            </Box>
            <PaneNote>{TOOLS.find(t => t.tool === tool)!.text}</PaneNote>
            {toSlot('a')}
            {toSlot('b')}
            {tool === 'difference' ? <Button fullWidth sx={{ mt: '6px' }} disabled={disabled || (!picks.a && !picks.b)} title="B without A instead of A without B" onClick={swap}>swap A and B</Button> : null}

            <PaneRow>
                <PaneLabel title="the group of drawings the result goes to, each group is styled on its own">result into</PaneLabel>
                <DraftField
                    value={group}
                    label="group of results"
                    title="the group of drawn polygons the result goes to: choose one or type a new name; empty: polygons"
                    placeholder={DrawingUtil.DEFAULT_GROUPS.polygon}
                    list={GROUPS_ID}
                    onCommit={setGroup}
                />
            </PaneRow>
            <datalist id={GROUPS_ID}>{DrawingUtil.toGroups(drawings).filter(g => g.kind === 'polygon').map(g => <option key={g.key} value={g.group} />)}</datalist>
            <Button fullWidth variant="contained" sx={{ mt: '12px' }} disabled={disabled || !canRun || !!slot} title="make a new polygon, the two stay as they are" onClick={run}>{tool}</Button>
            {picks.a && picks.b && !canRun ? <PaneNote>A and B are the same polygon, pick another one.</PaneNote> : null}

            {result && drawings.some(d => d.id === result.id) ? (
                <Box role="status" sx={{ mt: '12px' }}>
                    <PaneNote>{result.name} was added to the drawings, in the group {result.group}.</PaneNote>
                    <Button fullWidth sx={{ mt: '6px' }} title="open it in the content tab" onClick={() => onShow(result.id)}>show in content ›</Button>
                </Box>
            ) : null}
            <PaneNote>The result is a drawing of its own, it does not follow later changes of A and B.</PaneNote>
        </Pane>
    );

}

export default ToolsComponent;

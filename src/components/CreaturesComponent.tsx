import { Box, Button } from "@mui/material";
import { useEffect, useState } from "react";
import { CreatureUtil } from "../utils/CreatureUtil";
import { GroundLabelUtil } from "../utils/GroundLabelUtil";
import { ISceneSelection } from "../utils/SceneSelectUtil";
import { PANEL_TEXT, PANEL_TEXT_DIM } from "../utils/ThemeUtil";
import { PaneEye, PaneFoldingItem, PaneGroupHead, PaneLabel, PaneNote, PaneNumberField, PanePickButton, PaneRow, PaneSlider } from "./PaneUi";
import { ICreature } from "./types/ICreature";
import { IGroundPlace } from "./types/IGroundPrint";
import { IGroundPrintLook } from "./types/ISymbology";

export interface ICreaturesProps {
    creatures: ICreature[];
    onChange: (creatures: ICreature[]) => void;
    look: IGroundPrintLook;
    /**
     * the one whose new place is picked on the globe
     */
    moveId?: string;
    onMove: (id?: string) => void;
    /**
     * bring a place into the middle of the view, with something of this size there
     */
    onGoTo: (place: IGroundPlace, sizeKm: number) => void;
    /**
     * the element last clicked on the globe, unfolded and scrolled to if it is one of these
     */
    selectRequest?: ISceneSelection & { count: number };
    disabled: boolean;
}

const MIN_PERCENT = CreatureUtil.MIN_SIZE * 100;
const MAX_PERCENT = CreatureUtil.MAX_SIZE * 100;

/**
 * the section of the ships and sea creatures in the content tab: each can be hidden, moved, resized, given more or fewer waves and put back
 * their overall size and look are part of the style (see StyleItemsComponent)
 *
 * @author deprojected
 * @since 30.12.2026
 */
function CreaturesComponent(props: ICreaturesProps) {

    const { creatures, onChange, look, moveId, onMove, onGoTo, selectRequest, disabled } = props;

    const [open, setOpen] = useState<boolean>(false);
    const [unfolded, setUnfolded] = useState<string[]>([]);
    const toggleUnfolded = (id: string) => setUnfolded(prev => prev.includes(id) ? prev.filter(other => other !== id) : [...prev, id]);

    useEffect(() => {
        if (selectRequest?.kind !== 'creature') {
            return;
        }
        const { id } = selectRequest;
        setOpen(true);
        setUnfolded(prev => prev.includes(id) ? prev : [...prev, id]);
        // once it is there
        const frame = requestAnimationFrame(() => document.querySelector(`[data-select="creature:${id}"]`)?.scrollIntoView({ block: 'nearest' }));
        return () => cancelAnimationFrame(frame);
    }, [selectRequest]);

    const change = (id: string, changes: Partial<ICreature>) => onChange(creatures.map(c => c.id === id ? { ...c, ...changes } : c));
    const reset = (creature: ICreature) => ({ ...CreatureUtil.toDefault(CreatureUtil.toDrawing(creature)), visible: creature.visible });
    const moved = creatures.filter(c => !CreatureUtil.isInPlace(c));

    return (
        <Box sx={{ mt: '18px' }}>
            <PaneGroupHead
                open={open}
                title="ships and creatures"
                note={look.shown ? `${creatures.filter(c => c.visible).length} of ${creatures.length} shown` : 'hidden in style'}
                onToggle={() => setOpen(prev => !prev)}
            />
            {open ? (
                <>
                    {creatures.map(creature => {
                        const { id, lon, lat, scale, waves, visible } = creature;
                        const { name, scale: firstScale } = CreatureUtil.toDrawing(creature);
                        const percent = Math.round(scale / firstScale * 100);
                        const setPercent = (percent: number) => change(id, { scale: firstScale * percent / 100 });
                        return (
                            <PaneFoldingItem
                                key={id}
                                id={id}
                                kind="creature"
                                open={unfolded.includes(id)}
                                onToggle={() => toggleUnfolded(id)}
                                title={<Box sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: visible && look.shown ? PANEL_TEXT : PANEL_TEXT_DIM }}>{name}</Box>}
                                actions={(
                                    <>
                                        <Button sx={{ px: '12px', flex: 'none' }} disabled={disabled} title={`turn the globe to the ${name}`} onClick={() => onGoTo({ lon, lat }, CreatureUtil.toKm(creature, look.km))}>go to</Button>
                                        <PaneEye shown={visible} label={name} onToggle={() => change(id, { visible: !visible })} />
                                    </>
                                )}
                            >
                                <PanePickButton
                                    active={moveId === id}
                                    disabled={disabled}
                                    idle={look.shown && visible ? 'move it' : 'show and move it'}
                                    picking="click its new place"
                                    title={`move the ${name}: click this, then click on the globe where its middle goes`}
                                    onClick={() => onMove(moveId === id ? undefined : id)}
                                />
                                <PaneRow>
                                    <PaneLabel title="of the size it has at first, which goes with the size set in style">size</PaneLabel>
                                    <PaneSlider min={MIN_PERCENT} max={MAX_PERCENT} step={5} value={percent} aria-label={`size of the ${name}`} onChange={(_e, v) => setPercent(v as number)} />
                                    <PaneNumberField label={`size of the ${name} in percent`} min={MIN_PERCENT} max={MAX_PERCENT} step={1} value={percent} width={64} onChange={setPercent} />
                                    <Box component="span" sx={{ color: PANEL_TEXT_DIM, width: 12 }}>%</Box>
                                </PaneRow>
                                <PaneRow>
                                    <PaneLabel title="how many waves there are around it, 0 % for none, 50 % at first; the more, the closer together and the further out">waves</PaneLabel>
                                    <PaneSlider min={0} max={100} step={5} value={Math.round(waves * 100)} aria-label={`waves around the ${name}`} onChange={(_e, v) => change(id, { waves: (v as number) / 100 })} />
                                    <PaneNumberField label={`waves around the ${name} in percent`} min={0} max={100} step={1} value={Math.round(waves * 100)} width={64} onChange={v => change(id, { waves: v / 100 })} />
                                    <Box component="span" sx={{ color: PANEL_TEXT_DIM, width: 12 }}>%</Box>
                                </PaneRow>
                                <PaneRow>
                                    <PaneLabel title="where its middle is">place</PaneLabel>
                                    <Box component="span" sx={{ flex: 1, color: PANEL_TEXT_DIM, fontSize: '13px' }}>{GroundLabelUtil.formatCoordinates(lon, lat)}</Box>
                                    <Button disabled={CreatureUtil.isInPlace(creature)} title="back to its first place, size and waves" onClick={() => onChange(creatures.map(c => c.id === id ? reset(c) : c))}>reset</Button>
                                </PaneRow>
                            </PaneFoldingItem>
                        );
                    })}
                    {moved.length > 1 ? (
                        <Box sx={{ mt: '6px' }}>
                            <Button fullWidth title="all back to their first places, sizes and waves" onClick={() => onChange(creatures.map(reset))}>reset all</Button>
                        </Box>
                    ) : null}
                    <PaneNote>Their overall size, color and opacity are set in style, under cartography.</PaneNote>
                </>
            ) : null}
        </Box>
    );

}

export default CreaturesComponent;

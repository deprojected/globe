import { Box, Button, IconButton } from "@mui/material";
import { useEffect, useRef, useState } from "react";
import { DrawingExportUtil } from "../utils/DrawingExportUtil";
import { DrawingUtil } from "../utils/DrawingUtil";
import { GroundLabelUtil } from "../utils/GroundLabelUtil";
import { ISceneSelection } from "../utils/SceneSelectUtil";
import { SnapUtil, TSnapKind, TSnapSettings } from "../utils/SnapUtil";
import { PANEL_TEXT_DIM } from "../utils/ThemeUtil";
import { PANE_LABEL_COLOR, PaneField, PaneFoldingItem, PaneLabel, PaneNote, PanePickButton, PaneRow, PaneSection, PaneSelect, PaneToggleChip } from "./PaneUi";
import { DownloadIcon } from "./PanelIcons";
import { blurOnEnter } from "./panelStyles";
import { IDrawing, TDrawingEdges } from "./types/IDrawing";
import { IGeoJsonLayer, TGeoJsonLayerKind } from "./types/IGeoJsonLayer";

/**
 * drawing on the globe, see useDrawing
 */
export interface IDrawingControl {
    /**
     * what is being drawn, and how many vertices it has so far
     */
    kind?: TGeoJsonLayerKind;
    count: number;
    /**
     * start to draw, undefined cancels
     */
    start: (kind?: TGeoJsonLayerKind) => void;
    undo: () => void;
    finish: () => void;
    /**
     * the group new elements go to, empty for the default one of their kind
     */
    group: string;
    setGroup: (group: string) => void;
    edges: TDrawingEdges;
    setEdges: (edges: TDrawingEdges) => void;
    /**
     * what the places clicked snap to
     */
    snap: TSnapSettings;
    setSnap: (snap: TSnapSettings) => void;
    /**
     * the element whose places can be moved on the globe, see useDrawingEdit, undefined to stop
     */
    editId?: string;
    edit: (id?: string) => void;
}

export interface IDrawingsProps {
    drawings: IDrawing[];
    onChange: (drawings: IDrawing[]) => void;
    control: IDrawingControl;
    /**
     * for the layers of the groups, whose look is in the style tab
     */
    geoJsonLayers: IGeoJsonLayer[];
    onStyleLayer: (id: string) => void;
    /**
     * the element last clicked on the globe, a drawn one unfolds
     */
    selectRequest?: ISceneSelection & { count: number };
    disabled: boolean;
}

const GROUPS_ID = 'drawing-groups';

const SNAPS: Record<TSnapKind, { label: string, title: string }> = {
    point: { label: 'points', title: 'snap to points, i.e. cities' },
    vertex: { label: 'vertices', title: 'snap to the vertices of lines and outlines' },
    crossing: { label: 'crossings', title: 'snap to where two lines or outlines cross, i.e. on the graticule' },
    edge: { label: 'lines', title: 'snap to the closest place along a line or an outline, where there is nothing else to snap to' },
};

/**
 * a text applied on enter or when the field is left, not while typing: a group is only made once its name is complete
 */
function DraftField(props: { value: string, label: string, title?: string, placeholder?: string, list?: string, autoFocus?: boolean, onCommit: (value: string) => void }) {
    const { value, label, title, placeholder, list, autoFocus, onCommit } = props;
    const [draft, setDraft] = useState<string>();
    return (
        <PaneField
            mono={false}
            sx={{ flex: 1, minWidth: 0 }}
            value={draft ?? value}
            title={title}
            placeholder={placeholder}
            autoFocus={autoFocus}
            inputProps={{ 'aria-label': label, list }}
            onChange={e => setDraft(e.target.value)}
            onBlur={() => {
                setDraft(undefined);
                onCommit((draft ?? value).trim());
            }}
            onKeyDown={blurOnEnter}
        />
    );
}

function EdgesSelect(props: { value: TDrawingEdges, onChange: (edges: TDrawingEdges) => void }) {
    return (
        <PaneSelect
            value={props.value}
            aria-label="edges"
            title="how the edges run between their ends: the short way along the great circle, or straight in longitude and latitude, i.e. along a parallel"
            onChange={e => props.onChange(e.target.value as TDrawingEdges)}
        >
            <option value="shortest">shortest path</option>
            <option value="grid">along the grid</option>
        </PaneSelect>
    );
}

/**
 * the section of the content tab for points, lines and polygons drawn on the globe: the buttons that start drawing, and the elements by group
 * whether a group is shown and how it looks is set in the style tab, where it is a layer under geodata
 *
 * @author deprojected
 * @since 28.12.2026
 */
function DrawingsComponent(props: IDrawingsProps) {

    const { drawings, onChange, control, geoJsonLayers, onStyleLayer, selectRequest, disabled } = props;
    const { kind: drawing, count, start, undo, finish, group: drawGroup, setGroup, edges, setEdges, snap, setSnap, editId, edit } = control;

    const [unfolded, setUnfolded] = useState<Set<string>>(new Set());
    const toggleUnfolded = (id: string) => setUnfolded(previous => {
        const next = new Set(previous);
        if (!next.delete(id)) {
            next.add(id);
        }
        return next;
    });
    // the group whose name is being changed, by its key
    const [renaming, setRenaming] = useState<string>();

    // a line or polygon just drawn unfolds, points are placed one after the other and stay folded
    const knownRef = useRef<Set<string>>(new Set(drawings.map(d => d.id)));
    useEffect(() => {
        const added = drawings.filter(d => !knownRef.current.has(d.id) && d.kind !== 'point');
        knownRef.current = new Set(drawings.map(d => d.id));
        if (added.length > 0) {
            setUnfolded(previous => new Set([...previous, ...added.map(d => d.id)]));
        }
    }, [drawings]);

    useEffect(() => {
        if (selectRequest?.kind === 'drawing') {
            setUnfolded(previous => new Set(previous).add(selectRequest.id));
        }
    }, [selectRequest]);

    const change = (id: string, changed: Partial<IDrawing>) => onChange(drawings.map(d => d.id === id ? { ...d, ...changed } : d));
    const groups = DrawingUtil.toGroups(drawings);
    const namesOf = (kinds: TGeoJsonLayerKind[]) => Array.from(new Set(groups.filter(g => kinds.includes(g.kind)).map(g => g.group)));

    return (
        <>
            <PaneSection title={`drawings · ${drawings.length}`} />
            <PaneRow>
                <PaneLabel title="the group new elements go to, each group is styled on its own">draw into</PaneLabel>
                <DraftField
                    value={drawGroup}
                    label="group of new elements"
                    title="the group new elements go to: choose one or type a new name; empty: points, lines or polygons"
                    placeholder="points, lines, polygons"
                    list={GROUPS_ID}
                    onCommit={setGroup}
                />
            </PaneRow>
            <PaneRow>
                <PaneLabel title="how the edges of new lines and polygons run">edges</PaneLabel>
                <EdgesSelect value={edges} onChange={setEdges} />
            </PaneRow>
            <Box role="group" aria-label="snap to" sx={{ mt: '6px' }}>
                <Box component="span" title="what the places clicked snap to, of the layers, great circles, triangles and buffers shown; hold shift to place freely" sx={{ color: PANE_LABEL_COLOR }}>snap to</Box>
                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: '6px', mt: '6px' }}>
                    {SnapUtil.KINDS.map(kind => (
                        <PaneToggleChip key={kind} on={snap[kind]} label={SNAPS[kind].label} title={`${SNAPS[kind].title}; hold shift to place freely`} onToggle={() => setSnap({ ...snap, [kind]: !snap[kind] })} />
                    ))}
                </Box>
            </Box>
            <datalist id={GROUPS_ID}>{namesOf(DrawingUtil.KINDS).map(name => <option key={name} value={name} />)}</datalist>
            {DrawingUtil.KINDS.map(kind => <datalist key={kind} id={`${GROUPS_ID}-${kind}`}>{namesOf([kind]).map(name => <option key={name} value={name} />)}</datalist>)}

            <Box sx={{ mt: '12px' }}>
                {drawing ? (
                    <>
                        <PanePickButton
                            active
                            disabled={disabled}
                            idle=""
                            picking={drawing === 'point' ? 'click places for points' : count === 0 ? `click the start of the ${drawing}` : `click the next place of the ${drawing}`}
                            title=""
                            onClick={() => start(undefined)}
                        />
                        {drawing !== 'point' ? (
                            <Box sx={{ display: 'flex', gap: '6px', mt: '6px' }}>
                                <Button sx={{ flex: 1 }} disabled={count === 0} title="take the last place back [backspace]" onClick={undo}>undo</Button>
                                <Button sx={{ flex: 1 }} disabled={count < DrawingUtil.MIN_POSITIONS[drawing]} title={`finish the ${drawing} [enter], or click its last place again${drawing === 'polygon' ? ' or its first one' : ''}`} onClick={finish}>finish</Button>
                            </Box>
                        ) : null}
                    </>
                ) : (
                    <Box sx={{ display: 'flex', gap: '6px' }}>
                        {DrawingUtil.KINDS.map(kind => (
                            <Button key={kind} sx={{ flex: 1, px: '6px' }} disabled={disabled} title={kind === 'point' ? 'draw points: click this, then click their places on the globe' : `draw a ${kind}: click this, then click its places on the globe, enter finishes`} onClick={() => start(kind)}>+ {kind}</Button>
                        ))}
                    </Box>
                )}
            </Box>

            {groups.map(({ key, kind, group, drawings: members }) => {
                const layer = geoJsonLayers.find(l => l.drawn && l.fileName === group && DrawingUtil.isOfKind(l, kind));
                return (
                    <Box key={key} role="group" aria-label={`${group}, ${kind}s`} sx={{ mt: '10px' }}>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: '6px', minHeight: 48 }}>
                            {renaming === key ? (
                                <DraftField
                                    autoFocus
                                    value={group}
                                    label={`new name of the group ${group}`}
                                    title="the new name; the name of another group joins them, with the look of that group"
                                    list={`${GROUPS_ID}-${kind}`}
                                    onCommit={name => {
                                        setRenaming(undefined);
                                        if (name) {
                                            onChange(DrawingUtil.renameGroup(drawings, kind, group, name));
                                        }
                                    }}
                                />
                            ) : (
                                <>
                                    <Box sx={{ flex: 1, minWidth: 0 }}>
                                        <Box sx={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={group}>{group}</Box>
                                        <Box sx={{ fontSize: '12px', color: PANEL_TEXT_DIM }}>{members.length} {kind}{members.length === 1 ? '' : 's'}</Box>
                                    </Box>
                                    <Button sx={{ px: '12px' }} title="give all elements of this group another group name" onClick={() => setRenaming(key)}>rename</Button>
                                    <IconButton aria-label={`download ${group}, ${kind}s`} title="download this group as a GeoJSON file" onClick={() => DrawingExportUtil.download(group, members)}><DownloadIcon /></IconButton>
                                    <Button sx={{ px: '12px' }} disabled={!layer} title="the look of this group, in the style tab" onClick={() => layer && onStyleLayer(layer.id)}>style ›</Button>
                                </>
                            )}
                        </Box>
                        {members.map(member => (
                            <PaneFoldingItem
                                key={member.id}
                                id={member.id}
                                kind="drawing"
                                open={unfolded.has(member.id)}
                                onToggle={() => toggleUnfolded(member.id)}
                                title={(
                                    <Box sx={{ display: 'flex', gap: '8px', alignItems: 'baseline', minWidth: 0 }}>
                                        <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{member.name || kind}</Box>
                                        <Box component="span" sx={{ fontSize: '12px', color: PANEL_TEXT_DIM, whiteSpace: 'nowrap' }}>
                                            {kind === 'point' ? GroundLabelUtil.formatCoordinates(member.positions[0][0], member.positions[0][1]) : `${member.positions.length} places`}
                                        </Box>
                                    </Box>
                                )}
                                actions={<IconButton aria-label={`remove ${member.name || kind}`} title={`remove this ${kind}`} onClick={() => onChange(drawings.filter(d => d.id !== member.id))}>✕</IconButton>}
                            >
                                <PaneRow>
                                    <PaneLabel>name</PaneLabel>
                                    <DraftField value={member.name} label="name" title="the name, written on the ground where the names of the group are shown" onCommit={name => name !== member.name && change(member.id, { name })} />
                                </PaneRow>
                                <PaneRow>
                                    <PaneLabel>group</PaneLabel>
                                    <DraftField
                                        value={group}
                                        label="group"
                                        title="choose a group or type a new name, which makes a new group"
                                        list={`${GROUPS_ID}-${kind}`}
                                        onCommit={name => DrawingUtil.toGroup(kind, name) !== group && change(member.id, { group: DrawingUtil.toGroup(kind, name) })}
                                    />
                                </PaneRow>
                                {kind !== 'point' ? (
                                    <PaneRow>
                                        <PaneLabel>edges</PaneLabel>
                                        <EdgesSelect value={member.edges} onChange={value => change(member.id, { edges: value })} />
                                    </PaneRow>
                                ) : null}
                                <Box sx={{ mt: '6px' }}>
                                    <PanePickButton
                                        active={editId === member.id}
                                        disabled={disabled}
                                        idle={kind === 'point' ? 'move the point' : 'move places'}
                                        picking={kind === 'point' ? 'drag the point' : 'drag a place'}
                                        title={kind === 'point' ? 'drag the point to another place on the globe' : `drag the places of this ${kind} on the globe, each has a dot`}
                                        onClick={() => edit(editId === member.id ? undefined : member.id)}
                                    />
                                </Box>
                            </PaneFoldingItem>
                        ))}
                    </Box>
                );
            })}
            {drawings.length === 0 ? <PaneNote>Each group is a layer of its own under geodata in the style tab.</PaneNote> : null}
        </>
    );

}

export default DrawingsComponent;

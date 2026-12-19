import { Box, Button, IconButton, Switch } from "@mui/material";
import { ChangeEvent, DragEvent, ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { EclipseUtil, IEclipse } from "../utils/EclipseUtil";
import { FONT_FAMILY } from "../utils/FontUtil";
import { GeoJsonLayerUtil } from "../utils/GeoJsonLayerUtil";
import { GreatCircleUtil } from "../utils/GreatCircleUtil";
import { GroundLabelUtil } from "../utils/GroundLabelUtil";
import { IKeyframeSample } from "../utils/IKeyframe";
import { KmlUtil } from "../utils/KmlUtil";
import { NotificationUtil } from "../utils/NotificationUtil";
import { ISceneSelection } from "../utils/SceneSelectUtil";
import { PANEL_DIVIDER, PANEL_TEXT, PANEL_TEXT_DIM } from "../utils/ThemeUtil";
import { TriangleStripUtil } from "../utils/TriangleStripUtil";
import { TriangleUtil } from "../utils/TriangleUtil";
import { ChevronDownIcon, ChevronRightIcon } from "./PanelIcons";
import { Pane, PaneEye, PaneField, PaneGroupHead, PaneNote, PaneRow, PaneSection } from "./PaneUi";
import { ACCENT, blurOnEnter, WARNING_COLOR } from "./panelStyles";
import { IEclipseItem } from "./types/IEclipseItem";
import { IFlightTrack } from "./types/IFlightTrack";
import { IGeoJsonLayer } from "./types/IGeoJsonLayer";
import { IGreatCircle, IGreatCircleEnd, TPickMode } from "./types/IGreatCircle";
import { IGroundLabel } from "./types/IGroundLabel";
import { ITriangle } from "./types/ITriangle";

export interface IFeaturePanelProps {
    flights: IFlightTrack[];
    onChange: (flights: IFlightTrack[]) => void;
    /**
     * false if the flights could not be stored (they are lost on reload)
     */
    stored?: boolean;
    /**
     * geojson files uploaded here, drawn on the terrain
     */
    geoJsonLayers: IGeoJsonLayer[];
    onGeoJsonLayersChange: (layers: IGeoJsonLayer[]) => void;
    /**
     * false if the geojson layers could not be stored (they are lost on reload)
     */
    geoJsonLayersStored?: boolean;
    /**
     * labels placed on the ground
     */
    labels: IGroundLabel[];
    onLabelsChange: (labels: IGroundLabel[]) => void;
    /**
     * false if the labels could not be stored (they are lost on reload)
     */
    labelsStored?: boolean;
    /**
     * set while the next click on the globe places a label, the start or end of a great circle, or a corner of a triangle
     */
    picking?: TPickMode;
    onPickingChange: (picking?: TPickMode) => void;
    /**
     * the triangle whose next corners are picked, so it grows into a strip, undefined stops
     */
    extendTriangleId?: string;
    onExtendTriangle: (id?: string) => void;
    /**
     * a label just placed, its text field is focused once
     */
    focusLabelId?: string;
    onLabelFocused: () => void;
    /**
     * great circles through two places picked on the globe
     */
    greatCircles: IGreatCircle[];
    onGreatCirclesChange: (circles: IGreatCircle[]) => void;
    /**
     * false if the great circles could not be stored (they are lost on reload)
     */
    greatCirclesStored?: boolean;
    /**
     * spherical triangles through three places picked on the globe
     */
    triangles: ITriangle[];
    onTrianglesChange: (triangles: ITriangle[]) => void;
    /**
     * false if the triangles could not be stored (they are lost on reload)
     */
    trianglesStored?: boolean;
    /**
     * the eclipses shown or shown before, stored with their keyframes
     */
    eclipses: IEclipseItem[];
    onEclipsesChange: (eclipses: IEclipseItem[]) => void;
    /**
     * false if the eclipses could not be stored (they are lost on reload)
     */
    eclipsesStored?: boolean;
    /**
     * the element last clicked on the globe, unfolded and scrolled to in its section, a new count selects again
     */
    selectRequest?: ISceneSelection & { count: number };
    /**
     * set the scene's instant ("go" to a flight's takeoff, an eclipse's peak)
     */
    onApply: (state: Partial<IKeyframeSample>) => void;
    /**
     * choose the flight, great circle or eclipse of this id to follow in the capture tab, which opens
     */
    onFollow: (id: string) => void;
    /**
     * open the page of a geojson layer in the style tab
     */
    onStyleLayer: (id: string) => void;
    /**
     * true while a keyframe sequence renders, no labels, great circles or triangles can be placed then
     */
    renderActive: boolean;
}

const formatInstant = (instant: number): string => new Date(instant).toISOString().substring(0, 16).replace('T', ' ') + ' UTC';

const formatDuration = (millis: number): string => {
    const minutes = Math.round(millis / 60000);
    return `${Math.floor(minutes / 60)}h ${(minutes % 60).toString().padStart(2, '0')}m`;
};

/**
 * the list of eclipses runs from this many years before today to this many years after
 */
const ECLIPSE_LIST_YEARS_BACK = 3;
const ECLIPSE_LIST_YEARS_AHEAD = 7;

/**
 * today (the wall clock, not the instant) shifted by whole years, in epoch milliseconds
 */
const toYearsFromToday = (years: number): number => {
    const today = new Date();
    return Date.UTC(today.getUTCFullYear() + years, today.getUTCMonth(), today.getUTCDate());
};

const MONO_SX = { fontFamily: FONT_FAMILY, fontSize: '13px' };

/**
 * an element that unfolds: a chevron, its title, buttons at the end, and below it its details while open
 */
function FoldingItem(props: { id: string, kind: string, open: boolean, onToggle: () => void, title: ReactNode, actions?: ReactNode, children: ReactNode }) {
    const { id, kind, open, onToggle, title, actions, children } = props;
    return (
        <Box data-select={`${kind}:${id}`} sx={{ borderBottom: `1px solid ${PANEL_DIVIDER}` }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: '4px', minHeight: 56 }}>
                <IconButton aria-expanded={open} aria-label={open ? 'fold' : 'unfold'} onClick={onToggle} sx={{ flex: 'none' }}>
                    {open ? <ChevronDownIcon fontSize="small" /> : <ChevronRightIcon fontSize="small" />}
                </IconButton>
                <Box onClick={onToggle} sx={{ flex: 1, minWidth: 0, cursor: 'pointer' }}>{title}</Box>
                {actions}
            </Box>
            {open ? <Box sx={{ pl: '48px', pb: '12px' }}>{children}</Box> : null}
        </Box>
    );
}

/**
 * the button that places a label or a great circle, pressed (amber) while its place is picked on the globe, a click then stops picking
 */
function PickButton(props: { active: boolean, disabled: boolean, idle: string, picking: string, title: string, onClick: () => void }) {
    const { active, disabled, idle, picking, title, onClick } = props;
    return (
        <Button
            fullWidth
            disabled={disabled}
            title={active ? `${picking}, esc stops` : title}
            aria-pressed={active}
            onClick={onClick}
            sx={active ? { borderColor: ACCENT, color: '#f3dc80', backgroundColor: 'rgba(230, 200, 74, 0.16)', '&:hover': { borderColor: ACCENT, backgroundColor: 'rgba(230, 200, 74, 0.24)' } } : undefined}
        >
            {active ? `${picking} · esc stops` : idle}
        </Button>
    );
}

/**
 * one geojson layer dropped here: what it holds, its look in the style tab, removing it (the built-in layers are only in the style tab)
 */
function GeoJsonLayerRow(props: { layer: IGeoJsonLayer, onStyle: () => void, onRemove: () => void }) {
    const { layer, onStyle, onRemove } = props;
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const counts = useMemo(() => GeoJsonLayerUtil.countGeometries(layer), [layer.features]);
    const summary = [
        counts.polygons > 0 ? `${counts.polygons} polygons` : '',
        counts.lines > 0 ? `${counts.lines} lines` : '',
        counts.points > 0 ? `${counts.points} points` : '',
    ].filter(text => text.length > 0).join(' · ');
    return (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: '6px', minHeight: 56, borderBottom: `1px solid ${PANEL_DIVIDER}` }}>
            <Box sx={{ flex: 1, minWidth: 0 }}>
                <Box sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={layer.fileName}>{layer.fileName}</Box>
                <Box sx={{ ...MONO_SX, fontSize: '12px', color: PANEL_TEXT_DIM }}>{summary}</Box>
            </Box>
            <Button title="the look of this layer, in the style tab" onClick={onStyle}>style ›</Button>
            <IconButton aria-label={`remove ${layer.fileName}`} title={`remove ${layer.fileName}`} onClick={onRemove}>✕</IconButton>
        </Box>
    );
}

/**
 * the content of the globe: flights and geojson layers imported, labels and great circles placed on the globe, and the eclipses
 * which of it is shown and how it looks is part of the style, set in the style tab (see StyleItemsComponent), the eclipses are shown here
 * the drop target takes FlightAware style kml files (flights) and geojson files (layers, up to GeoJsonLayerUtil.MAX_FILE_BYTES), files are read in the browser, nothing is sent to a server
 * rendered as dom (outside the webgl canvas), so it does not appear in captured frames
 *
 * @author deprojected
 * @since 05.12.2026
 */
function FeaturePanelComponent(props: IFeaturePanelProps) {

    const { flights, onChange, stored = true, geoJsonLayers, onGeoJsonLayersChange, geoJsonLayersStored = true, labels, onLabelsChange, labelsStored = true, picking, onPickingChange, extendTriangleId, onExtendTriangle, focusLabelId, onLabelFocused, greatCircles, onGreatCirclesChange, greatCirclesStored = true, triangles, onTrianglesChange, trianglesStored = true, eclipses, onEclipsesChange, eclipsesStored = true, selectRequest, onApply, onFollow, onStyleLayer, renderActive } = props;

    const [dragOver, setDragOver] = useState<boolean>(false);
    const fileInputRef = useRef<HTMLInputElement>(null);

    // a file dropped next to the panel would make the browser navigate to it (and lose the scene), so drops elsewhere are swallowed
    useEffect(() => {
        const preventDefault = (e: globalThis.DragEvent) => e.preventDefault();
        window.addEventListener('dragover', preventDefault);
        window.addEventListener('drop', preventDefault);
        return () => {
            window.removeEventListener('dragover', preventDefault);
            window.removeEventListener('drop', preventDefault);
        };
    }, []);

    // the flights, great circles and triangles unfolded, by id
    const [unfolded, setUnfolded] = useState<Set<string>>(new Set());
    const toggleUnfolded = (id: string) => setUnfolded(prev => {
        const next = new Set(prev);
        if (!next.delete(id)) {
            next.add(id);
        }
        return next;
    });
    // the list of eclipses is long, it unfolds on demand
    const [eclipsesOpen, setEclipsesOpen] = useState<boolean>(false);

    // an element clicked on the globe unfolds and is scrolled into the panel's view
    useEffect(() => {
        if (!selectRequest) {
            return;
        }
        const { kind, id } = selectRequest;
        if (kind === 'flight' || kind === 'circle' || kind === 'triangle') {
            setUnfolded(prev => new Set(prev).add(id));
        } else if (kind === 'eclipse') {
            setEclipsesOpen(true);
        }
        const key = kind === 'eclipse' ? eclipses.find(e => e.id === id) : undefined;
        const selector = kind === 'eclipse' ? (key ? `[data-select="eclipse:${EclipseUtil.toKey(key)}"]` : undefined) : `[data-select="${kind}:${id}"]`;
        // once it is there
        const frame = requestAnimationFrame(() => {
            if (selector) {
                document.querySelector(selector)?.scrollIntoView({ block: 'nearest' });
            }
        });
        return () => cancelAnimationFrame(frame);
    }, [selectRequest]); // eslint-disable-line react-hooks/exhaustive-deps

    // a flight, great circle or triangle just added unfolds
    const knownRef = useRef<Set<string>>(new Set([...flights, ...greatCircles, ...triangles].map(item => item.id)));
    useEffect(() => {
        const items = [...flights, ...greatCircles, ...triangles];
        const added = items.filter(item => !knownRef.current.has(item.id));
        knownRef.current = new Set(items.map(item => item.id));
        if (added.length > 0) {
            setUnfolded(prev => new Set([...prev, ...added.map(item => item.id)]));
        }
    }, [flights, greatCircles, triangles]);

    // the eclipses around today, searched once (a few milliseconds per eclipse), and those stored, also outside that window
    const eclipseCatalog = useMemo(() => EclipseUtil.list(toYearsFromToday(-ECLIPSE_LIST_YEARS_BACK), toYearsFromToday(ECLIPSE_LIST_YEARS_AHEAD)), []);
    const eclipseOptions = useMemo(() => {
        const listed = new Map<string, IEclipse | IEclipseItem>(eclipseCatalog.map(e => [EclipseUtil.toKey(e), e]));
        eclipses.forEach(e => listed.set(EclipseUtil.toKey(e), e));
        return Array.from(listed.values()).sort((a, b) => a.peak - b.peak);
    }, [eclipseCatalog, eclipses]);
    /**
     * an eclipse shown or hidden, one not stored yet is stored once shown, so its path is only built then
     * @returns the stored eclipse
     */
    const showEclipse = (eclipse: IEclipse | IEclipseItem, visible: boolean): IEclipseItem => {
        const key = EclipseUtil.toKey(eclipse);
        const existing = eclipses.find(e => EclipseUtil.toKey(e) === key);
        if (existing) {
            onEclipsesChange(eclipses.map(e => e === existing ? { ...e, visible } : e));
            return { ...existing, visible };
        }
        const item = { ...EclipseUtil.createItem(eclipse), visible };
        onEclipsesChange([...eclipses, item].sort((a, b) => a.peak - b.peak));
        return item;
    };

    const addFiles = async (files: File[]) => {

        const added: IFlightTrack[] = [];
        const addedLayers: IGeoJsonLayer[] = [];
        const failed: string[] = [];
        for (const file of files) {
            if (GeoJsonLayerUtil.isGeoJsonFile(file.name)) {
                if (file.size > GeoJsonLayerUtil.MAX_FILE_BYTES) {
                    failed.push(`${file.name}: ${GeoJsonLayerUtil.formatBytes(file.size)}, geojson files can be ${GeoJsonLayerUtil.formatBytes(GeoJsonLayerUtil.MAX_FILE_BYTES)} at most`);
                    continue;
                }
                try {
                    // one layer per kind of geometry in the file
                    const { layers, skipped } = GeoJsonLayerUtil.parse(await file.text(), file.name, [...geoJsonLayers, ...addedLayers]);
                    addedLayers.push(...layers);
                    if (skipped > 0) {
                        failed.push(`${file.name}: ${skipped} features with invalid geometry skipped`);
                    }
                    console.log(`🗺 loaded ${file.name} (${layers.map(l => `${l.features.length} ${GeoJsonLayerUtil.kindOf(l)}s`).join(', ')})`);
                } catch (error) {
                    failed.push(`${file.name}: ${error instanceof Error ? error.message : error}`);
                }
                continue;
            }
            if (!file.name.toLowerCase().endsWith('.kml')) {
                failed.push(`${file.name}: not a .kml or .geojson file`);
                continue;
            }
            try {
                const flight = KmlUtil.parseFlight(await file.text(), file.name);
                added.push(flight);
                console.log(`✈ loaded ${file.name} (${flight.name}, ${flight.coordinates.length} points)`);
            } catch (error) {
                failed.push(`${file.name}: ${error instanceof Error ? error.message : error}`);
            }
        }

        // shown in the notifications (bottom center), which hide by themselves
        failed.forEach(message => NotificationUtil.warning(message));
        if (added.length > 0) {
            onChange([...flights, ...added].sort((a, b) => a.start - b.start));
        }
        if (addedLayers.length > 0) {
            onGeoJsonLayersChange([...geoJsonLayers, ...addedLayers]);
        }

    };

    const changeGroundLabel = (id: string, change: Partial<IGroundLabel>) => {
        onLabelsChange(labels.map(l => l.id === id ? { ...l, ...change } : l));
    };
    const changeGreatCircleEnd = (circle: IGreatCircle, end: 'from' | 'to', change: Partial<IGreatCircleEnd>) => {
        onGreatCirclesChange(greatCircles.map(c => c.id === circle.id ? { ...c, [end]: { ...circle[end], ...change } } : c));
    };

    const changeTriangleText = (triangle: ITriangle, index: number, text: string) => {
        const corners = triangle.corners.map((corner, i) => i === index ? { ...corner, text } : corner);
        onTrianglesChange(triangles.map(t => t.id === triangle.id ? { ...t, corners } : t));
    };

    const handleDrop = (e: DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        e.stopPropagation();
        setDragOver(false);
        addFiles(Array.from(e.dataTransfer.files));
    };

    const handleFileInput = (e: ChangeEvent<HTMLInputElement>) => {
        addFiles(Array.from(e.target.files ?? []));
        e.target.value = ''; // allow selecting the same file again
    };

    const warning = (show: boolean, what: string) => show ? <Box sx={{ color: WARNING_COLOR, mt: '4px' }}>browser storage full, {what} will be lost on reload</Box> : null;
    const uploadedLayers = geoJsonLayers.filter(l => !l.builtIn);
    const pickingCircle = picking === 'circleFrom' || picking === 'circleTo';
    const pickingTriangle = picking === 'triangleA' || picking === 'triangleB' || picking === 'triangleC';

    return (
        <Pane>

            <Box
                onDragEnter={e => { e.preventDefault(); setDragOver(true); }}
                onDragOver={e => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; }}
                onDragLeave={e => {
                    // ignore leaving into a child element
                    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                        setDragOver(false);
                    }
                }}
                onDrop={handleDrop}
                sx={{
                    mt: 2, p: '12px', display: 'flex', alignItems: 'center', gap: '12px', borderRadius: '12px',
                    border: `1.5px dashed ${dragOver ? ACCENT : '#4a4a44'}`,
                    backgroundColor: dragOver ? 'rgba(230, 200, 74, 0.12)' : 'transparent',
                    color: dragOver ? '#f3dc80' : '#c9c6bf',
                }}
            >
                <Box component="svg" viewBox="0 0 24 24" sx={{ width: 24, height: 24, flex: 'none', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8 }} aria-hidden="true">
                    <path d="M12 16V4m-5 5 5-5 5 5" /><path d="M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4" />
                </Box>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    drop FlightAware .kml or .geojson
                    <Box sx={{ fontSize: '12px', color: PANEL_TEXT_DIM, mt: '2px' }}>.kml to flights, .geojson to geodata (up to {GeoJsonLayerUtil.formatBytes(GeoJsonLayerUtil.MAX_FILE_BYTES)})</Box>
                </Box>
                <Button onClick={() => fileInputRef.current?.click()}>browse</Button>
                <input ref={fileInputRef} type="file" accept=".kml,.geojson,.json" multiple style={{ display: 'none' }} onChange={handleFileInput} />
            </Box>

            <PaneSection title={`flights · ${flights.length}`} />
            {flights.length === 0 ? <PaneNote>Drop a FlightAware .kml above. Which flights are shown and how they look is set in style.</PaneNote> : null}
            {flights.map(flight => (
                <FoldingItem
                    key={flight.id}
                    id={flight.id}
                    kind="flight"
                    open={unfolded.has(flight.id)}
                    onToggle={() => toggleUnfolded(flight.id)}
                    title={(
                        <>
                            <Box sx={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: flight.visible === false ? PANEL_TEXT_DIM : PANEL_TEXT }}>{flight.name}</Box>
                            <Box sx={{ ...MONO_SX, fontSize: '12px', color: PANEL_TEXT_DIM, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{flight.route}</Box>
                        </>
                    )}
                    actions={<Button disabled={renderActive} title="set the instant to the takeoff of the flight" onClick={() => onApply({ instant: flight.start })}>go</Button>}
                >
                    <Box sx={{ ...MONO_SX, lineHeight: '24px', color: '#c9c6bf' }}>
                        <Box sx={{ display: 'flex' }}><Box component="span" sx={{ width: 40, color: PANEL_TEXT_DIM }}>dep</Box>{formatInstant(flight.start)}</Box>
                        <Box sx={{ display: 'flex' }}><Box component="span" sx={{ width: 40, color: PANEL_TEXT_DIM }}>arr</Box><Box component="span" sx={{ flex: 1 }}>{formatInstant(flight.end)}</Box><Box component="span" sx={{ color: PANEL_TEXT_DIM }}>{formatDuration(flight.end - flight.start)}</Box></Box>
                    </Box>
                    <Box sx={{ display: 'flex', gap: '6px', mt: 1 }}>
                        <Button sx={{ flex: 1 }} disabled={renderActive} title="choose this flight to follow in the capture tab" onClick={() => onFollow(flight.id)}>follow in capture ›</Button>
                        <IconButton aria-label={`remove ${flight.fileName}`} title={`remove ${flight.fileName} and its keyframes`} onClick={() => onChange(flights.filter(f => f.id !== flight.id))}>✕</IconButton>
                    </Box>
                </FoldingItem>
            ))}
            {warning(!stored, 'flights')}

            <PaneSection title={`labels · ${labels.length}`} />
            <PickButton
                active={picking === 'label'}
                disabled={renderActive}
                idle="+ place a label"
                picking="click on the globe"
                title="place a label: click this, then click on the globe"
                onClick={() => onPickingChange(picking === 'label' ? undefined : 'label')}
            />
            {labels.map(label => (
                <Box key={label.id} data-select={`label:${label.id}`} sx={{ display: 'flex', alignItems: 'center', gap: '6px', minHeight: 52, borderBottom: `1px solid ${PANEL_DIVIDER}` }}>
                    <PaneField
                        mono={false}
                        sx={{ flex: 1, minWidth: 0 }}
                        value={label.text}
                        placeholder={`label text, ${GroundLabelUtil.formatCoordinates(label.lon, label.lat)}`}
                        title={GroundLabelUtil.formatCoordinates(label.lon, label.lat)}
                        inputProps={{ 'aria-label': 'label text' }}
                        inputRef={(element: HTMLInputElement | null) => {
                            // a label just placed: focus its text, so typing replaces the coordinates
                            if (element && label.id === focusLabelId) {
                                element.focus();
                                element.select();
                                onLabelFocused();
                            }
                        }}
                        onChange={e => changeGroundLabel(label.id, { text: e.target.value })}
                        onKeyDown={blurOnEnter}
                    />
                    <IconButton aria-label="remove this label" title="remove this label" onClick={() => onLabelsChange(labels.filter(l => l.id !== label.id))}>✕</IconButton>
                </Box>
            ))}
            {warning(!labelsStored, 'labels')}

            <PaneSection title={`great circles · ${greatCircles.length}`} />
            <PickButton
                active={pickingCircle}
                disabled={renderActive}
                idle="+ place a great circle"
                picking={picking === 'circleTo' ? 'click the end' : 'click the start'}
                title="place a great circle: click this, then click its start and its end on the globe"
                onClick={() => onPickingChange(pickingCircle ? undefined : 'circleFrom')}
            />
            {greatCircles.map(circle => (
                <FoldingItem
                    key={circle.id}
                    id={circle.id}
                    kind="circle"
                    open={unfolded.has(circle.id)}
                    onToggle={() => toggleUnfolded(circle.id)}
                    title={(
                        <Box sx={{ display: 'flex', gap: '8px', alignItems: 'baseline', minWidth: 0 }}>
                            <Box component="span" sx={{ ...MONO_SX, fontWeight: 500, whiteSpace: 'nowrap' }} title="distance between the ends, the short way">{Math.round(GreatCircleUtil.toDistanceKm(circle.from, circle.to)).toLocaleString('en-US')} km</Box>
                            <Box component="span" sx={{ fontSize: '13px', color: PANEL_TEXT_DIM, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>{circle.from.text} – {circle.to.text}</Box>
                        </Box>
                    )}
                    actions={<IconButton aria-label="remove this great circle" title="remove this great circle and its keyframes" onClick={() => onGreatCirclesChange(greatCircles.filter(c => c.id !== circle.id))}>✕</IconButton>}
                >
                    {(['from', 'to'] as const).map(end => (
                        <PaneRow key={end}>
                            <Box component="span" sx={{ width: 40, flex: 'none', fontSize: '13px', color: PANEL_TEXT_DIM }}>{end}</Box>
                            <PaneField
                                mono={false}
                                sx={{ flex: 1, minWidth: 0 }}
                                value={circle[end].text}
                                placeholder={`label text, ${GroundLabelUtil.formatCoordinates(circle[end].lon, circle[end].lat)}`}
                                title={GroundLabelUtil.formatCoordinates(circle[end].lon, circle[end].lat)}
                                inputProps={{ 'aria-label': `text of the ${end === 'from' ? 'start' : 'end'}` }}
                                onChange={e => changeGreatCircleEnd(circle, end, { text: e.target.value })}
                                onKeyDown={blurOnEnter}
                            />
                        </PaneRow>
                    ))}
                    <Button fullWidth sx={{ mt: '6px' }} disabled={renderActive} title="choose this great circle to follow in the capture tab" onClick={() => onFollow(circle.id)}>follow in capture ›</Button>
                </FoldingItem>
            ))}
            {warning(!greatCirclesStored, 'great circles')}

            <PaneSection title={`triangles · ${triangles.length}`} />
            <PickButton
                active={pickingTriangle}
                disabled={renderActive}
                idle="+ place a triangle"
                picking={`click corner ${picking === 'triangleC' ? 'C' : picking === 'triangleB' ? 'B' : 'A'}`}
                title="place a spherical triangle: click this, then click its three corners on the globe"
                onClick={() => onPickingChange(pickingTriangle ? undefined : 'triangleA')}
            />
            {triangles.map(triangle => {
                const faces = TriangleUtil.toFaces(triangle);
                const measures = TriangleUtil.toFaceCorners(triangle).map(TriangleUtil.toMeasures);
                const [first] = measures;
                const single = triangle.joins.length === 0;
                const toNames = (indices: number[]) => indices.map(TriangleUtil.toCornerName).join('');
                const last = triangle.corners.length - 1;
                const { excess, areaKm2, radiusKm, arc } = TriangleStripUtil.toStripSurvey(triangle);
                const { formatKm } = TriangleUtil;
                const changeStrip = (change: Partial<ITriangle>) => onTrianglesChange(triangles.map(t => t.id === triangle.id ? { ...t, ...change } : t));
                return (
                    <FoldingItem
                        key={triangle.id}
                        id={triangle.id}
                        kind="triangle"
                        open={unfolded.has(triangle.id)}
                        onToggle={() => toggleUnfolded(triangle.id)}
                        title={(
                            <Box sx={{ display: 'flex', gap: '8px', alignItems: 'baseline', minWidth: 0 }}>
                                <Box component="span" sx={{ ...MONO_SX, fontWeight: 500, whiteSpace: 'nowrap' }} title="spherical excess: the sum of the angles less 180°">{TriangleUtil.formatExcess(excess)}</Box>
                                <Box component="span" sx={{ fontSize: '13px', color: PANEL_TEXT_DIM, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>{TriangleUtil.toListText(triangle)}</Box>
                            </Box>
                        )}
                        actions={<IconButton aria-label="remove this triangle" title="remove this triangle" onClick={() => onTrianglesChange(triangles.filter(t => t.id !== triangle.id))}>✕</IconButton>}
                    >
                        {triangle.corners.map((corner, index) => (
                            <PaneRow key={index}>
                                <Box component="span" sx={{ width: index >= 26 ? 24 : 14, flex: 'none', fontSize: '13px', color: PANEL_TEXT_DIM }}>{TriangleUtil.toCornerName(index)}</Box>
                                <PaneField
                                    mono={false}
                                    sx={{ flex: 1, minWidth: 0 }}
                                    value={corner.text}
                                    placeholder={GroundLabelUtil.formatCoordinates(corner.lon, corner.lat)}
                                    title={GroundLabelUtil.formatCoordinates(corner.lon, corner.lat)}
                                    inputProps={{ 'aria-label': `text of corner ${TriangleUtil.toCornerName(index)}` }}
                                    onChange={e => changeTriangleText(triangle, index, e.target.value)}
                                    onKeyDown={blurOnEnter}
                                />
                                {single ? (
                                    <Box component="span" sx={{ ...MONO_SX, width: 64, flex: 'none', textAlign: 'right' }} title="the angle at this corner">{first.angles[index].toFixed(2)}°</Box>
                                ) : index === last ? (
                                    <IconButton aria-label={`remove corner ${TriangleUtil.toCornerName(index)}`} title="remove the last corner and its triangle" onClick={() => onTrianglesChange(triangles.map(t => t.id === triangle.id ? TriangleStripUtil.shorten(t) : t))}>✕</IconButton>
                                ) : <Box component="span" sx={{ width: 44, flex: 'none' }} />}
                            </PaneRow>
                        ))}
                        <Box sx={{ mt: '6px' }}>
                            <PickButton
                                active={extendTriangleId === triangle.id}
                                disabled={renderActive}
                                idle="+ add a corner"
                                picking={`click corner ${TriangleUtil.toCornerName(last + 1)}`}
                                title="grow the triangle into a strip: click further corners on the globe, each forms another triangle with the side giving the best angles"
                                onClick={() => onExtendTriangle(extendTriangleId === triangle.id ? undefined : triangle.id)}
                            />
                        </Box>
                        {arc ? (
                            <>
                                <PaneRow>
                                    <Box component="label" htmlFor={`arc-${triangle.id}`} sx={{ flex: 1, cursor: 'pointer' }} title="the great circle from the middle of the first to the middle of the last triangle, labelled with the radius of the earth it gives">arc through the strip</Box>
                                    <Switch id={`arc-${triangle.id}`} checked={triangle.arcShown} onChange={e => changeStrip({ arcShown: e.target.checked })} />
                                </PaneRow>
                                <PaneRow>
                                    <Box component="label" htmlFor={`verticals-${triangle.id}`} sx={{ flex: 1, cursor: triangle.arcShown ? 'pointer' : 'default', color: triangle.arcShown ? undefined : PANEL_TEXT_DIM }} title="the verticals at both ends of the arc, down to the center of the earth, with the angle between them, they fade out towards the flat map">verticals to the center</Box>
                                    <Switch id={`verticals-${triangle.id}`} checked={triangle.verticalsShown} disabled={!triangle.arcShown} onChange={e => changeStrip({ verticalsShown: e.target.checked })} />
                                </PaneRow>
                            </>
                        ) : null}
                        <Box sx={{ ...MONO_SX, lineHeight: '24px', color: '#c9c6bf', mt: '6px' }}>
                            {[
                                { name: 'baseline AB', value: formatKm(first.sidesKm[0]), title: 'the one length the radius below is worked out from, everything else comes from the angles' },
                                ...(single ? [
                                    { name: 'side BC', value: formatKm(first.sidesKm[1]), title: undefined },
                                    { name: 'side CA', value: formatKm(first.sidesKm[2]), title: undefined },
                                    { name: 'angle sum', value: TriangleUtil.formatSum(excess), title: 'the sum of the three angles, 180° on a flat surface' },
                                ] : faces.map((face, f) => ({ name: `excess ${toNames(face)}`, value: TriangleUtil.formatExcess(measures[f].excess), title: `angles ${measures[f].angles.map(angle => `${angle.toFixed(2)}°`).join(', ')}` }))),
                                { name: single ? 'excess' : 'total excess', value: TriangleUtil.formatExcess(excess), title: 'spherical excess: the sum of the angles less 180°' },
                                { name: single ? 'area' : 'total area', value: TriangleUtil.formatArea(areaKm2), title: 'the excess in radians times the square of the earth\'s radius (a sphere of 6371 km)' },
                                { name: 'radius by excess', value: formatKm(radiusKm), title: 'the square root of area / excess (in radians), the area worked out from the baseline and the angles, no radius assumed' },
                                ...(arc ? [
                                    { name: 'arc', value: formatKm(arc.lengthKm), title: 'the distance from the middle of the first to the middle of the last triangle, worked out through the triangles from the baseline and the angles' },
                                    { name: 'verticals turn by', value: TriangleUtil.formatExcess(arc.verticalsDeg), title: 'the angle between the verticals at the ends of the arc, as measured by the stars, along a meridian the difference of the latitudes' },
                                    { name: 'radius by arc', value: formatKm(arc.radiusKm), title: 'the arc divided by the angle of the verticals (in radians), the classic arc measurement' },
                                ] : []),
                            ].map(({ name, value, title }) => (
                                <Box key={name} title={title} sx={{ display: 'flex' }}>
                                    <Box component="span" sx={{ flex: 1, color: PANEL_TEXT_DIM }}>{name}</Box>{value}
                                </Box>
                            ))}
                        </Box>
                    </FoldingItem>
                );
            })}
            {warning(!trianglesStored, 'triangles')}

            <Box sx={{ mt: '18px' }}>
                <PaneGroupHead
                    open={eclipsesOpen}
                    title="eclipses"
                    note={`${eclipses.filter(e => e.visible).length} shown · ${ECLIPSE_LIST_YEARS_BACK} years back, ${ECLIPSE_LIST_YEARS_AHEAD} ahead`}
                    onToggle={() => setEclipsesOpen(open => !open)}
                />
            </Box>
            {eclipsesOpen ? eclipseOptions.map(eclipse => {
                const key = EclipseUtil.toKey(eclipse);
                const stored = eclipses.find(e => EclipseUtil.toKey(e) === key);
                const shown = !!stored?.visible;
                const label = `${formatInstant(eclipse.peak).substring(0, 10)} ${EclipseUtil.toLabel(eclipse)}`;
                return (
                    <Box key={key} data-select={`eclipse:${key}`} sx={{ display: 'flex', alignItems: 'center', gap: '4px', minHeight: 52, borderBottom: `1px solid ${PANEL_DIVIDER}` }}>
                        <PaneEye shown={shown} label={label} onToggle={() => showEclipse(eclipse, !shown)} />
                        <Box sx={{ flex: 1, minWidth: 0, color: shown ? PANEL_TEXT : '#8c8983' }} title={eclipse.body === 'lunar' ? 'shown as the track of the place where the moon stands overhead' : 'shown with its center line, limits, shadows and label'}>
                            <Box sx={{ ...MONO_SX, fontSize: '14px', fontWeight: 500 }}>{formatInstant(eclipse.peak).substring(0, 10)}</Box>
                            <Box sx={{ fontSize: '12px', color: PANEL_TEXT_DIM, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{EclipseUtil.toLabel(eclipse)}</Box>
                        </Box>
                        <Button sx={{ px: '12px' }} disabled={renderActive} title="set the instant to the greatest eclipse" onClick={() => onApply({ instant: eclipse.peak })}>go</Button>
                        <Button sx={{ px: '12px' }} disabled={renderActive} title="show this eclipse and choose it to follow in the capture tab" onClick={() => onFollow(showEclipse(eclipse, true).id)}>follow ›</Button>
                        {stored ? <IconButton aria-label={`forget ${label}`} title="forget this eclipse: hidden, its keyframes removed" onClick={() => onEclipsesChange(eclipses.filter(e => e !== stored))}>✕</IconButton> : null}
                    </Box>
                );
            }) : null}
            {warning(!eclipsesStored, 'eclipses')}

            <PaneSection title={`geodata files · ${uploadedLayers.length}`} />
            {uploadedLayers.map(layer => (
                <GeoJsonLayerRow
                    key={layer.id}
                    layer={layer}
                    onStyle={() => onStyleLayer(layer.id)}
                    onRemove={() => onGeoJsonLayersChange(geoJsonLayers.filter(l => l.id !== layer.id))}
                />
            ))}
            <PaneNote>{uploadedLayers.length === 0 ? 'Drop a .geojson above. ' : ''}The built-in layers (countries, cities …) are under style.</PaneNote>
            {warning(!geoJsonLayersStored, 'layers')}

        </Pane>
    );

}

export default FeaturePanelComponent;

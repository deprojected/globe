import { Box, Button, IconButton, Switch } from "@mui/material";
import { ChangeEvent, ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { EclipseUtil, IEclipse } from "../utils/EclipseUtil";
import { FONT_FAMILY } from "../utils/FontUtil";
import { BufferUtil } from "../utils/BufferUtil";
import { GeoJsonLayerUtil } from "../utils/GeoJsonLayerUtil";
import { GreatCircleUtil } from "../utils/GreatCircleUtil";
import { GroundLabelUtil } from "../utils/GroundLabelUtil";
import { IKeyframeSample } from "../utils/IKeyframe";
import { IMPORT_ACCEPT } from "../utils/FileImportUtil";
import { ISceneSelection } from "../utils/SceneSelectUtil";
import { PANEL_DIVIDER, PANEL_TEXT, PANEL_TEXT_DIM } from "../utils/ThemeUtil";
import { NotificationUtil } from "../utils/NotificationUtil";
import { SunPathUtil } from "../utils/SunPathUtil";
import { TriangleStripUtil } from "../utils/TriangleStripUtil";
import { TSnapSettings } from "../utils/SnapUtil";
import { TriangleUtil } from "../utils/TriangleUtil";
import CreaturesComponent from "./CreaturesComponent";
import DrawingsComponent, { IDrawingControl } from "./DrawingsComponent";
import { Pane, PaneEye, PaneField, PaneFoldingItem, PaneGroupHead, PaneNote, PaneNumberField, PaneLabel, PanePickButton, PaneRow, PaneSection } from "./PaneUi";
import { blurOnEnter, WARNING_COLOR } from "./panelStyles";
import SnapSettingsComponent from "./SnapSettingsComponent";
import { IBuffer } from "./types/IBuffer";
import { ICreature } from "./types/ICreature";
import { IDrawing } from "./types/IDrawing";
import { IEclipseItem } from "./types/IEclipseItem";
import { IFlightTrack } from "./types/IFlightTrack";
import { IGeoJsonLayer } from "./types/IGeoJsonLayer";
import { IGreatCircle, IGreatCircleEnd, TPickMode } from "./types/IGreatCircle";
import { IGroundPlace } from "./types/IGroundPrint";
import { IGroundPrintLook } from "./types/ISymbology";
import { GroundPrintUtil, IGroundPrintKind } from "../utils/GroundPrintUtil";
import { CompassRoseUtil } from "../utils/CompassRoseUtil";
import { ScaleBarUtil } from "../utils/ScaleBarUtil";
import { TintKeyUtil } from "../utils/TintKeyUtil";
import { IGroundLabel } from "./types/IGroundLabel";
import { ISunPath } from "./types/ISunPath";
import { ITriangle } from "./types/ITriangle";

export interface IFeaturePanelProps {
    /**
     * files chosen by "browse", imported like files dropped on the window (see UserInterfaceComponent.importFiles)
     */
    onFiles: (files: File[]) => void;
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
     * set while the next click on the globe places a label, the start or end of a great circle, a corner of a triangle, the feature or the radius of a buffer, or a sun path
     */
    picking?: TPickMode;
    onPickingChange: (picking?: TPickMode) => void;
    /**
     * the scale bar on the ground, shown or hidden by the style, moving it shows it
     */
    scaleBar: IGroundPlace;
    scaleBarLook: IGroundPrintLook;
    onScaleBarShow: () => void;
    tintKey: IGroundPlace;
    tintKeyLook: IGroundPrintLook;
    onTintKeyShow: () => void;
    /**
     * whether the ground is colored by its elevation, the key is only on the globe then
     */
    tintsShown: boolean;
    compassRose: IGroundPlace;
    compassRoseLook: IGroundPrintLook;
    onCompassRoseShow: () => void;
    /**
     * the ships and sea creatures, one of each, all shown or hidden by the style, moving one shows it
     */
    creatures: ICreature[];
    onCreaturesChange: (creatures: ICreature[]) => void;
    /**
     * false if they could not be stored (they are back at their first places on reload)
     */
    creaturesStored?: boolean;
    creaturesLook: IGroundPrintLook;
    onCreaturesShow: () => void;
    /**
     * the one whose new place is picked, undefined stops
     */
    moveCreatureId?: string;
    onMoveCreature: (id?: string) => void;
    /**
     * bring a place into the middle of the view, with something of this size there
     */
    onGoTo: (place: IGroundPlace, sizeKm: number) => void;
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
     * geodetic buffers around features picked on the globe
     */
    buffers: IBuffer[];
    onBuffersChange: (buffers: IBuffer[]) => void;
    /**
     * false if the buffers could not be stored (they are lost on reload)
     */
    buffersStored?: boolean;
    /**
     * the buffer whose further radii are picked, undefined stops
     */
    extendBufferId?: string;
    onExtendBuffer: (id?: string) => void;
    /**
     * the course of the sun over places picked on the globe, on the day there that holds the scene's instant
     */
    sunPaths: ISunPath[];
    onSunPathsChange: (sunPaths: ISunPath[]) => void;
    /**
     * false if the sun paths could not be stored (they are lost on reload)
     */
    sunPathsStored?: boolean;
    instant: number;
    /**
     * points, lines and polygons drawn on the globe, and the drawing itself (see useDrawing)
     */
    drawings: IDrawing[];
    onDrawingsChange: (drawings: IDrawing[]) => void;
    drawingControl: IDrawingControl;
    /**
     * what everything placed by clicks snaps to
     */
    snap: TSnapSettings;
    onSnapChange: (snap: TSnapSettings) => void;
    /**
     * false if the drawings could not be stored (they are lost on reload)
     */
    drawingsStored?: boolean;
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
     * true while a keyframe sequence renders, no labels, great circles, triangles, buffers or sun paths can be placed then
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
 * the radii of a buffer: a field for each, one to type another, and the button to pick them on the globe
 */
function BufferRadii(props: { buffer: IBuffer, onChange: (buffer: IBuffer) => void, extending: boolean, disabled: boolean, onExtend: () => void }) {
    const { buffer, onChange, extending, disabled, onExtend } = props;
    const { radiiKm, source } = buffer;
    const isArea = BufferUtil.isArea(source);
    // also for other features, so a negative radius is refused with the reason and not set to the smallest
    const minKm = -BufferUtil.MAX_RADIUS_KM;
    const [input, setInput] = useState<string>('');
    // a change refused shows the radius as it was, the field starts anew
    const [refusals, setRefusals] = useState<number>(0);
    const refuse = (radiusKm: number) => {
        setRefusals(count => count + 1);
        NotificationUtil.info(BufferUtil.hasRing(source, radiusKm) ? `there is a ring at ${BufferUtil.formatRadius(radiusKm)} already` : `no place in ${buffer.name || 'the area'} is ${BufferUtil.formatRadius(-radiusKm)} from its border`);
    };
    // a ring is outside of the feature, or inside of an area, not on it
    const isRefused = (typedKm: number): boolean => {
        const refused = typedKm === 0 || (typedKm < 0 && !isArea);
        if (refused) {
            setRefusals(count => count + 1);
            NotificationUtil.info(isArea ? 'the radius of a ring can not be 0' : 'only areas can have rings inside, the radius has to be above 0');
        }
        return refused;
    };
    const changeRadius = (fromKm: number, typedKm: number) => {
        if (isRefused(typedKm)) {
            return;
        }
        const toKm = BufferUtil.clampRadius(typedKm, source);
        // the field also reports when it is left unchanged
        if (toKm === fromKm) {
            return;
        }
        const changed = BufferUtil.hasRing(source, toKm) ? BufferUtil.changeRadius(buffer, fromKm, toKm) : undefined;
        if (changed) {
            onChange(changed);
        } else {
            refuse(toKm);
        }
    };
    const addTyped = () => {
        const parsed = Math.round(parseFloat(input));
        setInput('');
        if (!Number.isFinite(parsed)) {
            return;
        }
        if (isRefused(parsed)) {
            return;
        }
        const radiusKm = BufferUtil.clampRadius(parsed, source);
        const added = BufferUtil.hasRing(source, radiusKm) ? BufferUtil.addRadius(buffer, radiusKm) : undefined;
        if (added) {
            onChange(added);
        } else {
            refuse(radiusKm);
        }
    };
    const unit = <Box component="span" sx={{ flex: 1, color: PANEL_TEXT_DIM }}>km</Box>;
    const label = (text: string) => <Box component="span" sx={{ width: 40, flex: 'none', fontSize: '13px', color: PANEL_TEXT_DIM }}>{text}</Box>;
    return (
        <>
            {radiiKm.map((radiusKm, index) => (
                <PaneRow key={`${radiusKm}-${refusals}`}>
                    {label(index === 0 ? 'radius' : '')}
                    <PaneNumberField label={`radius ${index + 1} in km`} title={`the distance this ring is at, on the ground${isArea ? ', negative inside of the area' : ''}`} min={minKm} max={BufferUtil.MAX_RADIUS_KM} step={1} width={96} value={radiusKm} onChange={value => changeRadius(radiusKm, value)} />
                    {unit}
                    {radiiKm.length > 1 ? <IconButton aria-label={`remove the ring at ${BufferUtil.formatRadius(radiusKm)}`} title="remove this ring" onClick={() => onChange(BufferUtil.removeRadius(buffer, radiusKm))}>✕</IconButton> : null}
                </PaneRow>
            ))}
            <PaneRow>
                {label('')}
                <PaneField
                    type="number"
                    sx={{ width: 96, flex: 'none' }}
                    value={input}
                    placeholder="more"
                    title={`type another radius, enter adds a ring${isArea ? ', a negative one inside of the area' : ''}`}
                    inputProps={{ min: minKm, max: BufferUtil.MAX_RADIUS_KM, step: 1, 'aria-label': 'another radius in km' }}
                    onChange={e => setInput(e.target.value)}
                    onBlur={addTyped}
                    onKeyDown={blurOnEnter}
                />
                {unit}
            </PaneRow>
            <Box sx={{ mt: '6px' }}>
                <PanePickButton
                    active={extending}
                    disabled={disabled}
                    idle="+ add a radius"
                    picking="click a radius"
                    title="add concentric rings: click places on the globe, each adds a ring at its distance"
                    onClick={onExtend}
                />
            </Box>
        </>
    );
}

/**
 * the section of something printed on the ground: the button that moves it (and shows it), its length (or what it is called for it), where it is
 */
const GroundPrintSection = (props: { kind: IGroundPrintKind, name: string, place: IGroundPlace, look: IGroundPrintLook, active: boolean, disabled: boolean, onPick: () => void, onGoTo: (place: IGroundPlace, sizeKm: number) => void, children?: ReactNode }) => {
    const { kind, name, place, look, active, disabled, onPick, onGoTo, children } = props;
    const lat = GroundPrintUtil.toLat(kind, { lat: place.lat, km: look.km });
    return (
        <>
            <PaneSection title={name} />
            <PanePickButton
                active={active}
                disabled={disabled}
                idle={look.shown ? `move the ${name}` : `show and move the ${name}`}
                picking="click its new place"
                title={`move the ${name}: click this, then click on the globe where ${kind.ANCHOR} goes`}
                onClick={onPick}
            />
            <PaneRow>
                <PaneLabel title={`where ${kind.ANCHOR} is`}>place</PaneLabel>
                <Box component="span" sx={{ flex: 1, color: PANEL_TEXT_DIM, fontSize: '13px' }}>{GroundLabelUtil.formatCoordinates(place.lon, lat)}</Box>
                <Button disabled={disabled} title={`turn the globe to the ${name}`} onClick={() => onGoTo({ lon: place.lon, lat }, look.km)}>go to</Button>
            </PaneRow>
            {children}
        </>
    );
};

/**
 * the content of the globe: flights and geojson layers imported, labels and great circles placed on the globe, and the eclipses
 * which of it is shown and how it looks is part of the style, set in the style tab (see StyleItemsComponent), the eclipses are shown here
 * files are dropped anywhere on the window (see DropOverlayComponent) or chosen by "browse": FlightAware style kml or kmz files (flights) and geojson files (layers, up to GeoJsonLayerUtil.MAX_FILE_BYTES), keyframes and styles go to their tabs; files are read in the browser, nothing is sent to a server
 * rendered as dom (outside the webgl canvas), so it does not appear in captured frames
 *
 * @author deprojected
 * @since 05.12.2026
 */
function FeaturePanelComponent(props: IFeaturePanelProps) {

    const { onFiles, flights, onChange, stored = true, geoJsonLayers, onGeoJsonLayersChange, geoJsonLayersStored = true, labels, onLabelsChange, labelsStored = true, picking, onPickingChange, extendTriangleId, onExtendTriangle, focusLabelId, onLabelFocused, greatCircles, onGreatCirclesChange, greatCirclesStored = true, triangles, onTrianglesChange, trianglesStored = true, buffers, onBuffersChange, buffersStored = true, extendBufferId, onExtendBuffer, sunPaths, onSunPathsChange, sunPathsStored = true, instant, drawings, onDrawingsChange, drawingControl, scaleBar, scaleBarLook, onScaleBarShow, tintKey, tintKeyLook, onTintKeyShow, tintsShown, compassRose, compassRoseLook, onCompassRoseShow, creatures, onCreaturesChange, creaturesStored = true, creaturesLook, onCreaturesShow, moveCreatureId, onMoveCreature, onGoTo, snap, onSnapChange, drawingsStored = true, eclipses, onEclipsesChange, eclipsesStored = true, selectRequest, onApply, onFollow, onStyleLayer, renderActive } = props;

    const fileInputRef = useRef<HTMLInputElement>(null);

    // the flights, great circles, triangles, buffers and sun paths unfolded, by id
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
        if (kind === 'flight' || kind === 'circle' || kind === 'triangle' || kind === 'buffer' || kind === 'sunPath') {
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

    // a flight, great circle, triangle, buffer or sun path just added unfolds
    const knownRef = useRef<Set<string>>(new Set([...flights, ...greatCircles, ...triangles, ...buffers, ...sunPaths].map(item => item.id)));
    useEffect(() => {
        const items = [...flights, ...greatCircles, ...triangles, ...buffers, ...sunPaths];
        const added = items.filter(item => !knownRef.current.has(item.id));
        knownRef.current = new Set(items.map(item => item.id));
        if (added.length > 0) {
            setUnfolded(prev => new Set([...prev, ...added.map(item => item.id)]));
        }
    }, [flights, greatCircles, triangles, buffers, sunPaths]);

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

    const handleFileInput = (e: ChangeEvent<HTMLInputElement>) => {
        onFiles(Array.from(e.target.files ?? []));
        e.target.value = ''; // allow selecting the same file again
    };

    const warning = (show: boolean, what: string) => show ? <Box sx={{ color: WARNING_COLOR, mt: '4px' }}>browser storage full, {what} will be lost on reload</Box> : null;
    const uploadedLayers = geoJsonLayers.filter(l => !l.builtIn && !l.drawn);
    const pickingCircle = picking === 'circleFrom' || picking === 'circleTo';
    const pickingBuffer = picking === 'bufferSource' || picking === 'bufferRadius';
    const pickingTriangle = picking === 'triangleA' || picking === 'triangleB' || picking === 'triangleC';

    return (
        <Pane>

            {/* a hint only: files dropped anywhere on the window are taken (see DropOverlayComponent) */}
            <Box
                sx={{
                    mt: 2, p: '12px', display: 'flex', alignItems: 'center', gap: '12px', borderRadius: '12px',
                    border: '1.5px dashed #4a4a44',
                    color: '#c9c6bf',
                }}
            >
                <Box component="svg" viewBox="0 0 24 24" sx={{ width: 24, height: 24, flex: 'none', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8 }} aria-hidden="true">
                    <path d="M12 16V4m-5 5 5-5 5 5" /><path d="M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4" />
                </Box>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    drop files anywhere
                    <Box sx={{ fontSize: '12px', color: PANEL_TEXT_DIM, mt: '2px' }}>.kml, .kmz to flights, .geojson to geodata (up to {GeoJsonLayerUtil.formatBytes(GeoJsonLayerUtil.MAX_FILE_BYTES)}), keyframes and styles to their tabs</Box>
                </Box>
                <Button onClick={() => fileInputRef.current?.click()}>browse</Button>
                <input ref={fileInputRef} type="file" accept={IMPORT_ACCEPT} multiple style={{ display: 'none' }} onChange={handleFileInput} />
            </Box>

            <PaneSection title={`flights · ${flights.length}`} />
            {flights.length === 0 ? <PaneNote>Drop a FlightAware .kml above. Which flights are shown and how they look is set in style.</PaneNote> : null}
            {flights.map(flight => (
                <PaneFoldingItem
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
                </PaneFoldingItem>
            ))}
            {warning(!stored, 'flights')}

            <SnapSettingsComponent snap={snap} onChange={onSnapChange} />

            <PaneSection title={`labels · ${labels.length}`} />
            <PanePickButton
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
            <PanePickButton
                active={pickingCircle}
                disabled={renderActive}
                idle="+ place a great circle"
                picking={picking === 'circleTo' ? 'click the end' : 'click the start'}
                title="place a great circle: click this, then click its start and its end on the globe"
                onClick={() => onPickingChange(pickingCircle ? undefined : 'circleFrom')}
            />
            {greatCircles.map(circle => (
                <PaneFoldingItem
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
                </PaneFoldingItem>
            ))}
            {warning(!greatCirclesStored, 'great circles')}

            <PaneSection title={`triangles · ${triangles.length}`} />
            <PanePickButton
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
                    <PaneFoldingItem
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
                            <PanePickButton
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
                    </PaneFoldingItem>
                );
            })}
            {warning(!trianglesStored, 'triangles')}

            <PaneSection title={`buffers · ${buffers.length}`} />
            <PanePickButton
                active={pickingBuffer}
                disabled={renderActive}
                idle="+ place a buffer"
                picking={picking === 'bufferRadius' ? 'click the radius' : 'click a feature'}
                title="place a geodetic buffer: click this, then a feature with a name on the globe (a country, a city, a river ...), then a place at the distance the buffer reaches to"
                onClick={() => onPickingChange(pickingBuffer ? undefined : 'bufferSource')}
            />
            {buffers.map(buffer => (
                <PaneFoldingItem
                    key={buffer.id}
                    id={buffer.id}
                    kind="buffer"
                    open={unfolded.has(buffer.id)}
                    onToggle={() => toggleUnfolded(buffer.id)}
                    title={(
                        <Box sx={{ display: 'flex', gap: '8px', alignItems: 'baseline', minWidth: 0 }}>
                            <Box component="span" sx={{ ...MONO_SX, fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', flex: 'none', maxWidth: '70%' }} title={`the distances of the rings, on the ground: ${BufferUtil.formatRadii(buffer.radiiKm)}`}>{BufferUtil.formatRadii(buffer.radiiKm)}</Box>
                            <Box component="span" sx={{ fontSize: '13px', color: PANEL_TEXT_DIM, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>{buffer.name}</Box>
                        </Box>
                    )}
                    actions={<IconButton aria-label="remove this buffer" title="remove this buffer" onClick={() => onBuffersChange(buffers.filter(b => b.id !== buffer.id))}>✕</IconButton>}
                >
                    <PaneRow>
                        <Box component="span" sx={{ width: 40, flex: 'none', fontSize: '13px', color: PANEL_TEXT_DIM }}>name</Box>
                        <PaneField
                            mono={false}
                            sx={{ flex: 1, minWidth: 0 }}
                            value={buffer.name}
                            placeholder="name of the buffer"
                            inputProps={{ 'aria-label': 'name of the buffer' }}
                            onChange={e => onBuffersChange(buffers.map(b => b.id === buffer.id ? { ...b, name: e.target.value } : b))}
                            onKeyDown={blurOnEnter}
                        />
                    </PaneRow>
                    <BufferRadii
                        buffer={buffer}
                        onChange={changed => onBuffersChange(buffers.map(b => b.id === changed.id ? changed : b))}
                        extending={extendBufferId === buffer.id}
                        disabled={renderActive}
                        onExtend={() => onExtendBuffer(extendBufferId === buffer.id ? undefined : buffer.id)}
                    />
                </PaneFoldingItem>
            ))}
            {warning(!buffersStored, 'buffers')}

            <PaneSection title={`sun paths · ${sunPaths.length}`} />
            <PanePickButton
                active={picking === 'sunPath'}
                disabled={renderActive}
                idle="+ place a sun path"
                picking="click on the globe"
                title="show the course of the sun over a place: click this, then click the place on the globe"
                onClick={() => onPickingChange(picking === 'sunPath' ? undefined : 'sunPath')}
            />
            {sunPaths.map(path => {
                const day = SunPathUtil.toDay(instant, path.lon, path.lat);
                const sun = SunPathUtil.toMark(instant, path.lon, path.lat);
                const { formatAngle } = SunPathUtil;
                return (
                    <PaneFoldingItem
                        key={path.id}
                        id={path.id}
                        kind="sunPath"
                        open={unfolded.has(path.id)}
                        onToggle={() => toggleUnfolded(path.id)}
                        title={(
                            <Box sx={{ display: 'flex', gap: '8px', alignItems: 'baseline', minWidth: 0 }}>
                                <Box component="span" sx={{ ...MONO_SX, fontWeight: 500, whiteSpace: 'nowrap' }} title="how long the sun is up on this day">{SunPathUtil.formatLength(day)}</Box>
                                <Box component="span" sx={{ fontSize: '13px', color: PANEL_TEXT_DIM, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>{path.text}</Box>
                            </Box>
                        )}
                        actions={<IconButton aria-label="remove this sun path" title="remove this sun path" onClick={() => onSunPathsChange(sunPaths.filter(p => p.id !== path.id))}>✕</IconButton>}
                    >
                        <PaneRow>
                            <Box component="span" sx={{ width: 52, flex: 'none', fontSize: '13px', color: PANEL_TEXT_DIM }}>name</Box>
                            <PaneField
                                mono={false}
                                sx={{ flex: 1, minWidth: 0 }}
                                value={path.text}
                                placeholder={`label text, ${GroundLabelUtil.formatCoordinates(path.lon, path.lat)}`}
                                title={GroundLabelUtil.formatCoordinates(path.lon, path.lat)}
                                inputProps={{ 'aria-label': 'name of the place' }}
                                onChange={e => onSunPathsChange(sunPaths.map(p => p.id === path.id ? { ...p, text: e.target.value } : p))}
                                onKeyDown={blurOnEnter}
                            />
                        </PaneRow>
                        {[
                            { name: 'rise', mark: day.rise, angle: day.rise && formatAngle(day.rise.azimuth), title: 'when the sun rises and its azimuth, from north, clockwise' },
                            { name: 'highest', mark: day.arc.length > 0 ? day.highest : undefined, angle: formatAngle(day.highest.altitude), title: 'when the sun stands highest and its altitude above the horizon' },
                            { name: 'set', mark: day.set, angle: day.set && formatAngle(day.set.azimuth), title: 'when the sun sets and its azimuth, from north, clockwise' },
                        ].map(({ name, mark, angle, title }) => mark ? (
                            <PaneRow key={name}>
                                <Box component="span" title={title} sx={{ width: 52, flex: 'none', fontSize: '13px', color: PANEL_TEXT_DIM }}>{name}</Box>
                                <Box component="span" title={title} sx={{ ...MONO_SX, flex: 1, minWidth: 0, color: '#c9c6bf' }}>{formatInstant(SunPathUtil.toMinute(mark.instant)).substring(5)}</Box>
                                <Box component="span" title={title} sx={{ ...MONO_SX, color: '#c9c6bf' }}>{angle}</Box>
                                <Button disabled={renderActive} title="set the instant to this moment" onClick={() => onApply({ instant: SunPathUtil.toMinute(mark.instant) })}>go</Button>
                            </PaneRow>
                        ) : null)}
                        <PaneRow>
                            <Box component="span" sx={{ width: 52, flex: 'none', fontSize: '13px', color: PANEL_TEXT_DIM }}>now</Box>
                            <Box component="span" title="where the sun is at the instant shown: azimuth from north, clockwise, and altitude above the horizon" sx={{ ...MONO_SX, flex: 1, color: '#c9c6bf' }}>{SunPathUtil.isUp(sun) ? `az ${formatAngle(sun.azimuth)} · alt ${formatAngle(sun.altitude)}` : 'below the horizon'}</Box>
                        </PaneRow>
                    </PaneFoldingItem>
                );
            })}
            {warning(!sunPathsStored, 'sun paths')}

            <DrawingsComponent drawings={drawings} onChange={onDrawingsChange} control={drawingControl} geoJsonLayers={geoJsonLayers} onStyleLayer={onStyleLayer} selectRequest={selectRequest} disabled={renderActive} />
            {warning(!drawingsStored, 'drawings')}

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

            <GroundPrintSection kind={ScaleBarUtil} name="scale bar" place={scaleBar} look={scaleBarLook} onGoTo={onGoTo} active={picking === 'scaleBar'} disabled={renderActive} onPick={() => {
                onScaleBarShow();
                onPickingChange(picking === 'scaleBar' ? undefined : 'scaleBar');
            }} />
            <GroundPrintSection kind={TintKeyUtil} name="key of the tints" place={tintKey} look={tintKeyLook} onGoTo={onGoTo} active={picking === 'tintKey'} disabled={renderActive || !tintsShown} onPick={() => {
                onTintKeyShow();
                onPickingChange(picking === 'tintKey' ? undefined : 'tintKey');
            }}>
                {tintsShown ? null : <PaneNote>It is on the globe while the tints are shown: style, tints.</PaneNote>}
            </GroundPrintSection>
            <GroundPrintSection kind={CompassRoseUtil} name="compass rose" place={compassRose} look={compassRoseLook} onGoTo={onGoTo} active={picking === 'compassRose'} disabled={renderActive} onPick={() => {
                onCompassRoseShow();
                onPickingChange(picking === 'compassRose' ? undefined : 'compassRose');
            }} />

            <CreaturesComponent creatures={creatures} onChange={onCreaturesChange} look={creaturesLook} onGoTo={onGoTo} moveId={moveCreatureId} onMove={id => {
                if (id !== undefined) {
                    onCreaturesShow();
                }
                onMoveCreature(id);
            }} selectRequest={selectRequest} disabled={renderActive} />
            {warning(!creaturesStored, 'the places of the ships and creatures')}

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

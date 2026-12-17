import { ChangeEvent, DragEvent, useEffect, useMemo, useRef, useState } from "react";
import { FlightUtil } from "../utils/FlightUtil";
import { KmlUtil } from "../utils/KmlUtil";
import { GeoJsonLayerUtil } from "../utils/GeoJsonLayerUtil";
import { IGeoJsonLayer } from "./types/IGeoJsonLayer";
import { IFlightTrack } from "./types/IFlightTrack";
import { IGroundLabel } from "./types/IGroundLabel";
import { GroundLabelUtil } from "../utils/GroundLabelUtil";
import { GreatCircleUtil } from "../utils/GreatCircleUtil";
import { IGreatCircle, IGreatCircleEnd, TPickMode } from "./types/IGreatCircle";
import { usePanelCollapsed } from "../utils/usePanelCollapsed";
import { ACCENT, BUTTON_STYLE, COLLAPSED_PANEL_STYLE, CONTROL_HEIGHT, GROW_INPUT_STYLE, ICON_BUTTON_STYLE, ITEM_STYLE, PANEL_STYLE, ROW_STYLE, SECTION_STYLE, WARNING_COLOR, toRowTitleStyle } from "./panelStyles";
import { NotificationUtil } from "../utils/NotificationUtil";
import { IKeyframeSample } from "../utils/IKeyframe";
import { ISceneSelection } from "../utils/SceneSelectUtil";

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
     * set while the next click on the globe places a label, or the start or end of a great circle
     */
    picking?: TPickMode;
    onPickingChange: (picking?: TPickMode) => void;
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
     * the element last clicked on the globe, selected in its section (the panel opens if it is collapsed), a new count selects again
     */
    selectRequest?: ISceneSelection & { count: number };
    /**
     * set the scene's instant ("go" to a flight's takeoff)
     */
    onApply: (state: Partial<IKeyframeSample>) => void;
    /**
     * true while a keyframe sequence renders, no labels or great circles can be placed then
     */
    renderActive: boolean;
}

const panelStyle: React.CSSProperties = {
    ...PANEL_STYLE,
    bottom: '12px',
    left: '12px',
    maxHeight: 'calc(50% - 24px)',
    userSelect: 'none',
};
/**
 * the sections of this panel hold separated items, so their own separator is brighter
 */
const sectionTitleStyle: React.CSSProperties = {
    ...SECTION_STYLE,
    borderTop: '1px solid rgba(255, 255, 255, 0.3)',
};

const formatInstant = (instant: number): string => {
    return new Date(instant).toISOString().substring(0, 16).replace('T', ' ') + ' UTC';
};

const formatDuration = (millis: number): string => {
    const minutes = Math.round(millis / 60000);
    return `${Math.floor(minutes / 60)}h ${(minutes % 60).toString().padStart(2, '0')}m`;
};


/**
 * the titles of the lines of an item: dep, arr, text, from, to
 */
const styleLabelStyle = toRowTitleStyle('42px');


interface ISectionOption {
    value: string;
    label: string;
}

interface ISectionRowProps {
    /**
     * the section's name, shown alone while it has no elements, else as the dropdown's empty entry, with the count
     */
    title: string;
    /**
     * after the title in the dropdown's empty entry, i.e. "3" or "2 shown"
     */
    count: string;
    /**
     * explains how to get elements, shown while there are none
     */
    hint?: string;
    /**
     * shown in place of the hint or the dropdown, i.e. while a label is placed on the globe
     */
    status?: string;
    options: ISectionOption[];
    /**
     * the selected element, empty for none
     */
    value: string;
    onChange: (value: string) => void;
    /**
     * tooltip of the dropdown
     */
    tooltip?: string;
    /**
     * buttons at the end of the row (add, go, ...)
     */
    children?: React.ReactNode;
}

/**
 * the first row of a section: its title and a hint while it has no elements, a dropdown of its elements otherwise, the selected one is edited below it
 */
function SectionRow(props: ISectionRowProps) {
    const { title, count, hint, status, options, value, onChange, tooltip, children } = props;
    return (
        <div style={{ ...ROW_STYLE, ...sectionTitleStyle }}>
            {status ? (
                <>
                    <span style={{ opacity: 0.6, whiteSpace: 'nowrap' }}>{title}</span>
                    <span style={{ color: ACCENT, marginLeft: 'auto', whiteSpace: 'nowrap' }}>{status}</span>
                </>
            ) : options.length === 0 ? (
                <>
                    <span style={{ opacity: 0.6, whiteSpace: 'nowrap' }}>{title}</span>
                    {hint ? <span style={{ opacity: 0.6, marginLeft: 'auto', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }} title={hint}>{hint}</span> : null}
                </>
            ) : (
                <select
                    style={{ ...GROW_INPUT_STYLE, minWidth: 0 }}
                    value={options.some(o => o.value === value) ? value : ''}
                    title={tooltip}
                    onChange={e => onChange(e.target.value)}
                >
                    <option value="">{title} ({count})</option>
                    {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
            )}
            {children}
        </div>
    );
}

/**
 * the element selected in a section's dropdown, by id, empty for none
 * an element that appears (dropped, placed on the globe) is selected, unless autoSelect says otherwise, one that is removed falls back to none
 */
const useSelection = <T,>(items: T[], idOf: (item: T) => string, autoSelect: (item: T) => boolean = () => true): [string, (id: string) => void] => {
    const [id, setId] = useState<string>('');
    const previous = useRef<Set<string>>(new Set(items.map(idOf)));
    useEffect(() => {
        const added = items.filter(item => !previous.current.has(idOf(item)) && autoSelect(item));
        previous.current = new Set(items.map(idOf));
        if (added.length > 0) {
            setId(idOf(added[added.length - 1]));
        }
    }, [items]); // eslint-disable-line react-hooks/exhaustive-deps
    return [items.some(item => idOf(item) === id) ? id : '', setId];
};

/**
 * the add button of labels and great circles, pressed while their place is picked on the globe, a click then stops picking
 */
const toAddButtonStyle = (active: boolean): React.CSSProperties => ({
    ...ICON_BUTTON_STYLE,
    ...(active ? { color: ACCENT, border: `1px solid ${ACCENT}` } : {}),
});

interface IGeoJsonLayerItemProps {
    layer: IGeoJsonLayer;
    onRemove: () => void;
}

/**
 * one geojson layer: what it holds, removing an uploaded one (built-in layers stay, the style can hide them)
 */
function GeoJsonLayerItem(props: IGeoJsonLayerItemProps) {

    const { layer, onRemove } = props;

    // eslint-disable-next-line react-hooks/exhaustive-deps
    const counts = useMemo(() => GeoJsonLayerUtil.countGeometries(layer), [layer.features]);
    const summary = [
        counts.polygons > 0 ? `${counts.polygons} polygons` : '',
        counts.lines > 0 ? `${counts.lines} lines` : '',
        counts.points > 0 ? `${counts.points} points` : '',
    ].filter(text => text.length > 0).join(' · ') || (layer.builtIn === 'mgrs' ? 'made for the view' : layer.builtIn ? 'loading…' : '');

    return (
        <div style={ITEM_STYLE}>
            <div style={ROW_STYLE}>
                <span style={{ fontWeight: 'bold', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: '0 1 auto', minWidth: 0 }} title={layer.fileName}>{layer.fileName}</span>
                {/* the summary gets only the space the name leaves, so it is shortened first */}
                <span style={{ opacity: 0.6, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: '1 1 0', minWidth: 0 }} title={summary}>{summary}</span>
                {layer.builtIn ? null : (
                    <button style={{ ...ICON_BUTTON_STYLE, marginLeft: 'auto' }} title={`remove ${layer.fileName}`} onClick={onRemove}>✕</button>
                )}
            </div>
        </div>
    );

}

/**
 * the content of the globe: flights and geojson layers imported, labels and great circles placed on the globe
 * which of it is shown and how it looks is part of the style, set in the view panel (see StyleItemsComponent)
 * the drop target takes FlightAware style kml files (flights) and geojson files (layers, up to GeoJsonLayerUtil.MAX_FILE_BYTES), files are read in the browser, nothing is sent to a server
 * flights: lists the uploaded flights with takeoff and landing times
 * layers: points, lines and polygons on the terrain (a layer per kind)
 * labels: placed by clicking the globe, their text is edited here
 * rendered as dom (outside the webgl canvas), so it does not appear in captured frames
 *
 * @author deprojected
 * @since 05.12.2026
 */
function FeaturePanelComponent(props: IFeaturePanelProps) {

    const { flights, onChange, stored = true, geoJsonLayers, onGeoJsonLayersChange, geoJsonLayersStored = true, labels, onLabelsChange, labelsStored = true, picking, onPickingChange, focusLabelId, onLabelFocused, greatCircles, onGreatCirclesChange, greatCirclesStored = true, selectRequest, onApply, renderActive } = props;

    const [dragOver, setDragOver] = useState<boolean>(false);
    const [collapsed, setCollapsed, zIndex] = usePanelCollapsed('features');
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

    // the element selected in each section, the newest one when added
    const [flightId, setFlightId] = useSelection(flights, f => f.id);
    const flightSelected = flights.find(f => f.id === flightId);
    // built-in layers come with the app, only dropped ones are selected when they appear
    const [layerId, setLayerId] = useSelection(geoJsonLayers, l => l.id, l => !l.builtIn);
    const [labelId, setLabelId] = useSelection(labels, l => l.id);
    const [circleId, setCircleId] = useSelection(greatCircles, c => c.id);

    // an element clicked on the globe is selected in its section
    useEffect(() => {
        if (!selectRequest) {
            return;
        }
        const { kind, id } = selectRequest;
        if (kind === 'flight') {
            setFlightId(id);
        } else if (kind === 'label') {
            setLabelId(id);
        } else if (kind === 'circle') {
            setCircleId(id);
        } else {
            return;
        }
        setCollapsed(false);
        // once its editor is there, it is scrolled into the panel's view
        const frame = requestAnimationFrame(() => document.querySelector(`[data-select="${kind}"]`)?.scrollIntoView({ block: 'nearest' }));
        return () => cancelAnimationFrame(frame);
    }, [selectRequest]); // eslint-disable-line react-hooks/exhaustive-deps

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

    const changeGreatCircle = (id: string, change: Partial<IGreatCircle>) => {
        onGreatCirclesChange(greatCircles.map(c => c.id === id ? { ...c, ...change } : c));
    };
    const changeGreatCircleEnd = (circle: IGreatCircle, end: 'from' | 'to', change: Partial<IGreatCircleEnd>) => {
        changeGreatCircle(circle.id, { [end]: { ...circle[end], ...change } });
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

    if (collapsed) {
        return (
            <div style={{ ...panelStyle, ...COLLAPSED_PANEL_STYLE, zIndex }}>
                <button style={BUTTON_STYLE} onClick={() => setCollapsed(false)}>content ({flights.length + geoJsonLayers.length + labels.length + greatCircles.length}) ▴</button>
            </div>
        );
    }

    return (
        <div style={{ ...panelStyle, zIndex }}>

            <div style={{ ...ROW_STYLE, justifyContent: 'space-between' }}>
                <span>content</span>
                <button style={{ ...ICON_BUTTON_STYLE, height: CONTROL_HEIGHT }} onClick={() => setCollapsed(true)} title="collapse">▾</button>
            </div>

            <div
                onDragEnter={e => { e.preventDefault(); setDragOver(true); }}
                onDragOver={e => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; }}
                onDragLeave={e => {
                    // ignore leaving into a child element
                    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                        setDragOver(false);
                    }
                }}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                style={{
                    margin: '4px 0',
                    padding: '10px 6px',
                    textAlign: 'center',
                    border: `1px dashed ${dragOver ? ACCENT : 'rgba(255, 255, 255, 0.3)'}`,
                    borderRadius: '2px',
                    backgroundColor: dragOver ? 'rgba(230, 200, 74, 0.12)' : 'transparent',
                    color: dragOver ? ACCENT : 'rgba(230, 230, 230, 0.6)',
                    cursor: 'pointer',
                }}
            >
                drop FlightAware .kml or .geojson (up to {GeoJsonLayerUtil.formatBytes(GeoJsonLayerUtil.MAX_FILE_BYTES)}) here or click to choose
                <input ref={fileInputRef} type="file" accept=".kml,.geojson,.json" multiple style={{ display: 'none' }} onChange={handleFileInput} />
            </div>

            <SectionRow
                title="flights"
                count={String(flights.length)}
                hint="drop a FlightAware .kml above"
                options={flights.map(f => ({ value: f.id, label: `${FlightUtil.toListText(f)} ${f.route ?? ''}`.trim() }))}
                value={flightId}
                onChange={setFlightId}
                tooltip="the flights dropped above, choose one to see it (which are shown and how they look is set in the style, view panel)"
            >
                {flights.length > 0 ? (
                    <button
                        style={BUTTON_STYLE}
                        disabled={!flightSelected || renderActive}
                        title={flightSelected ? 'set the instant to the takeoff of the flight' : 'choose a flight in the list first'}
                        onClick={() => flightSelected && onApply({ instant: flightSelected.start })}
                    >go</button>
                ) : null}
            </SectionRow>

            {!stored ? (
                <div style={{ color: WARNING_COLOR }}>browser storage full, flights will be lost on reload</div>
            ) : null}

            {flights.filter(f => f.id === flightId).map(flight => (
                <div key={flight.id} style={ITEM_STYLE} data-select="flight">
                    <div style={ROW_STYLE}>
                        <span style={{ fontWeight: 'bold' }}>{flight.name}</span>
                        <span style={{ opacity: 0.6, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{flight.route}</span>
                        <button
                            style={{ ...ICON_BUTTON_STYLE, marginLeft: 'auto' }}
                            title={`remove ${flight.fileName} and its keyframes`}
                            onClick={() => onChange(flights.filter(f => f.id !== flight.id))}
                        >✕</button>
                    </div>
                    <div style={ROW_STYLE}><span style={styleLabelStyle}>dep</span><span>{formatInstant(flight.start)}</span></div>
                    <div style={ROW_STYLE}><span style={styleLabelStyle}>arr</span><span>{formatInstant(flight.end)}</span><span style={{ opacity: 0.6, marginLeft: 'auto' }}>{formatDuration(flight.end - flight.start)}</span></div>
                </div>
            ))}

            {/* geojson layers */}
            <SectionRow
                title="geodata"
                count={String(geoJsonLayers.length)}
                hint="drop a .geojson above"
                options={geoJsonLayers.map(l => ({ value: l.id, label: l.fileName }))}
                value={layerId}
                onChange={setLayerId}
                tooltip="the layers that come with the app and those dropped above, listed as drawn (a layer higher in the list over those below it), choose one to see what it holds (which are shown and how they look is set in the style, view panel)"
            />

            {!geoJsonLayersStored ? (
                <div style={{ color: WARNING_COLOR }}>browser storage full, layers will be lost on reload</div>
            ) : null}

            {geoJsonLayers.filter(l => l.id === layerId).map(layer => (
                <GeoJsonLayerItem
                    key={layer.id}
                    layer={layer}
                    onRemove={() => onGeoJsonLayersChange(geoJsonLayers.filter(l => l.id !== layer.id))}
                />
            ))}

            {/* labels on the ground */}
            <SectionRow
                title="labels"
                count={String(labels.length)}
                hint="+ then click on the globe"
                status={picking === 'label' ? 'click on the globe' : undefined}
                options={labels.map(l => ({ value: l.id, label: l.text || GroundLabelUtil.formatCoordinates(l.lon, l.lat) }))}
                value={labelId}
                onChange={setLabelId}
                tooltip="the labels placed on the globe, choose one to edit its text (which are shown and how they look is set in the style, view panel)"
            >
                <button
                    style={toAddButtonStyle(picking === 'label')}
                    disabled={renderActive}
                    title={picking === 'label' ? 'stop placing a label [esc]' : 'place a label: click this, then click on the globe'}
                    onClick={() => onPickingChange(picking === 'label' ? undefined : 'label')}
                >+</button>
            </SectionRow>

            {!labelsStored ? (
                <div style={{ color: WARNING_COLOR }}>browser storage full, labels will be lost on reload</div>
            ) : null}

            {labels.filter(l => l.id === labelId).map(label => (
                <div key={label.id} style={ITEM_STYLE} data-select="label">
                    <div style={ROW_STYLE}>
                        <span style={{ opacity: 0.6, whiteSpace: 'nowrap' }}>{GroundLabelUtil.formatCoordinates(label.lon, label.lat)}</span>
                        <button
                            style={{ ...ICON_BUTTON_STYLE, marginLeft: 'auto' }}
                            title="remove this label"
                            onClick={() => onLabelsChange(labels.filter(l => l.id !== label.id))}
                        >✕</button>
                    </div>
                    <div style={ROW_STYLE}>
                        <span style={styleLabelStyle}>text</span>
                        <input
                            type="text"
                            style={GROW_INPUT_STYLE}
                            value={label.text}
                            placeholder="label text"
                            ref={element => {
                                // a label just placed: focus its text, so typing replaces the coordinates
                                if (element && label.id === focusLabelId) {
                                    element.focus();
                                    element.select();
                                    onLabelFocused();
                                }
                            }}
                            onChange={e => changeGroundLabel(label.id, { text: e.target.value })}
                            onKeyDown={e => {
                                if (e.key === 'Enter') {
                                    e.currentTarget.blur();
                                }
                            }}
                        />
                    </div>
                </div>
            ))}

            {/* great circles */}
            <SectionRow
                title="great circles"
                count={String(greatCircles.length)}
                hint="+ then click its start and end"
                status={picking === 'circleFrom' ? 'click the start' : picking === 'circleTo' ? 'click the end' : undefined}
                options={greatCircles.map(c => ({ value: c.id, label: `${c.from.text} – ${c.to.text}` }))}
                value={circleId}
                onChange={setCircleId}
                tooltip="the great circles placed on the globe, choose one to edit the texts of its ends (which are shown and how they look is set in the style, view panel)"
            >
                <button
                    style={toAddButtonStyle(picking === 'circleFrom' || picking === 'circleTo')}
                    disabled={renderActive}
                    title={picking === 'circleFrom' || picking === 'circleTo' ? 'stop placing a great circle [esc]' : 'place a great circle: click this, then click its start and its end on the globe'}
                    onClick={() => onPickingChange(picking === 'circleFrom' || picking === 'circleTo' ? undefined : 'circleFrom')}
                >+</button>
            </SectionRow>

            {!greatCirclesStored ? (
                <div style={{ color: WARNING_COLOR }}>browser storage full, great circles will be lost on reload</div>
            ) : null}

            {greatCircles.filter(c => c.id === circleId).map(circle => (
                <div key={circle.id} style={ITEM_STYLE} data-select="circle">
                    <div style={ROW_STYLE}>
                        <span style={{ fontWeight: 'bold', whiteSpace: 'nowrap' }} title="distance between the ends, the short way">{Math.round(GreatCircleUtil.toDistanceKm(circle.from, circle.to)).toLocaleString('en-US')} km</span>
                        <span style={{ opacity: 0.6, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>{circle.from.text} – {circle.to.text}</span>
                        <button
                            style={{ ...ICON_BUTTON_STYLE, marginLeft: 'auto' }}
                            title="remove this great circle"
                            onClick={() => onGreatCirclesChange(greatCircles.filter(c => c.id !== circle.id))}
                        >✕</button>
                    </div>
                    {(['from', 'to'] as const).map(end => (
                        <div key={end} style={ROW_STYLE}>
                            <span style={styleLabelStyle}>{end}</span>
                            <input
                                type="text"
                                style={GROW_INPUT_STYLE}
                                value={circle[end].text}
                                placeholder={`label text, ${GroundLabelUtil.formatCoordinates(circle[end].lon, circle[end].lat)}`}
                                title={GroundLabelUtil.formatCoordinates(circle[end].lon, circle[end].lat)}
                                onChange={e => changeGreatCircleEnd(circle, end, { text: e.target.value })}
                                onKeyDown={e => {
                                    if (e.key === 'Enter') {
                                        e.currentTarget.blur();
                                    }
                                }}
                            />
                        </div>
                    ))}
                </div>
            ))}

        </div>
    );

}

export default FeaturePanelComponent;

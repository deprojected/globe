import { ChangeEvent, DragEvent, useEffect, useMemo, useRef, useState } from "react";
import { FlightUtil } from "../utils/FlightUtil";
import { KmlUtil } from "../utils/KmlUtil";
import { GeoJsonLayerUtil } from "../utils/GeoJsonLayerUtil";
import { IGeoJsonLayer, TColorScheme } from "./types/IGeoJsonLayer";
import { IFlightLabel, IFlightTrack } from "./types/IFlightTrack";
import { IGroundLabel } from "./types/IGroundLabel";
import { GroundLabelUtil } from "../utils/GroundLabelUtil";
import { GreatCircleUtil } from "../utils/GreatCircleUtil";
import { IGreatCircle, IGreatCircleEnd, TPickMode } from "./types/IGreatCircle";
import { usePanelCollapsed } from "../utils/usePanelCollapsed";
import { ACCENT, ADD_BUTTON_STYLE, BUTTON_STYLE, CHECKBOX_STYLE, COLLAPSED_PANEL_STYLE, COLOR_INPUT_STYLE, CONTROL_HEIGHT, GROW_INPUT_STYLE, ICON_BUTTON_STYLE, ITEM_STYLE, NUMBER_INPUT_STYLE, PANEL_STYLE, ROW_STYLE, SECTION_STYLE, WARNING_COLOR, toRowTitleStyle } from "./panelStyles";
import { NotificationUtil } from "../utils/NotificationUtil";
import { EclipseUtil, IEclipse } from "../utils/EclipseUtil";
import { IEclipseItem } from "./types/IEclipseItem";
import { IKeyframeSample } from "../utils/IKeyframe";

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
     * solar and lunar eclipses added from the list
     */
    eclipses: IEclipseItem[];
    onEclipsesChange: (eclipses: IEclipseItem[]) => void;
    /**
     * false if the eclipses could not be stored (they are lost on reload)
     */
    eclipsesStored?: boolean;
    /**
     * set the scene's instant ("go" to an eclipse's peak)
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

const toCssColor = (color: number): string => `#${color.toString(16).padStart(6, '0')}`;

/**
 * visibility and labels in one control: shown with labels, shown without labels, or hidden (flights and great circles)
 */
type TShown = 'withLabels' | 'withoutLabels' | 'off';

const FLIGHT_SHOWN_TITLES: Record<TShown, string> = {
    withLabels: 'shown with its label (click: without label)',
    withoutLabels: 'shown without its label (click: hide)',
    off: 'hidden (click: show with its label)',
};

const ECLIPSE_SHOWN_TITLES: Record<TShown, string> = {
    withLabels: 'shown with its label (click: without label)',
    withoutLabels: 'shown without its label (click: hide)',
    off: 'hidden (click: show with its label)',
};

/**
 * the list of eclipses to add runs from this many years before today to this many years after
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

const toEclipseKey = (eclipse: Pick<IEclipse, 'body' | 'peak'>): string => `${eclipse.body}-${eclipse.peak}`;

const CIRCLE_SHOWN_TITLES: Record<TShown, string> = {
    withLabels: 'visible with labels (click: without labels)',
    withoutLabels: 'visible without labels (click: invisible)',
    off: 'invisible (click: visible with labels)',
};

interface IShownToggleProps {
    shown: TShown;
    titles: Record<TShown, string>;
    onChange: (shown: TShown) => void;
}

/**
 * a checkbox with three states, cycling on click: checked (with labels), indeterminate (without labels), unchecked (off)
 */
function ShownToggle(props: IShownToggleProps) {

    const { shown, titles, onChange } = props;

    const inputRef = useRef<HTMLInputElement>(null);
    useEffect(() => {
        // indeterminate can only be set on the element, not as an attribute
        inputRef.current!.indeterminate = shown === 'withoutLabels';
    }, [shown]);

    return (
        <input
            ref={inputRef}
            type="checkbox"
            style={{ ...CHECKBOX_STYLE, flexShrink: 0 }}
            checked={shown === 'withLabels'}
            title={titles[shown]}
            onChange={() => onChange(shown === 'withLabels' ? 'withoutLabels' : shown === 'withoutLabels' ? 'off' : 'withLabels')}
        />
    );

}

interface INumberFieldProps {
    value: number;
    min?: number;
    max?: number;
    step: number;
    disabled?: boolean;
    title?: string;
    onChange: (value: number) => void;
}

/**
 * number input that keeps what is typed (i.e. an empty field or a lone "-") and applies every valid number, clamped to min and max
 * on leaving the field it shows the applied value again
 */
function NumberField(props: INumberFieldProps) {

    const { value, min = -Infinity, max = Infinity, step, disabled, title, onChange } = props;

    const [input, setInput] = useState<string>(String(value));
    const focusedRef = useRef<boolean>(false);
    useEffect(() => {
        if (!focusedRef.current) {
            setInput(String(value));
        }
    }, [value]);

    return (
        <input
            type="number"
            style={NUMBER_INPUT_STYLE}
            min={min}
            max={max}
            step={step}
            value={input}
            disabled={disabled}
            title={title}
            onFocus={() => focusedRef.current = true}
            onChange={e => {
                setInput(e.target.value);
                const parsed = parseFloat(e.target.value);
                if (Number.isFinite(parsed)) {
                    onChange(Math.max(min, Math.min(max, parsed)));
                }
            }}
            onBlur={() => {
                focusedRef.current = false;
                setInput(String(value));
            }}
            onKeyDown={e => {
                if (e.key === 'Enter') {
                    e.currentTarget.blur();
                }
            }}
        />
    );

}

/**
 * the titles of the lines of an item: label, color, marker, line, fill, dep, arr, text, leader, from, to
 */
const styleLabelStyle = toRowTitleStyle('42px');

const fromCssColor = (color: string): number => parseInt(color.substring(1), 16);

/**
 * legend rows shown before "show all", and at most with it
 */
const LEGEND_ROWS_COLLAPSED = 8;
const LEGEND_ROWS_MAX = 200;

interface IGeoJsonLayerItemProps {
    layer: IGeoJsonLayer;
    onChange: (change: Partial<IGeoJsonLayer>) => void;
    onRemove: () => void;
}

/**
 * one uploaded geojson file: visibility, symbology (single color or unique values of a field), transparency and sizes
 */
function GeoJsonLayerItem(props: IGeoJsonLayerItemProps) {

    const { layer, onChange, onRemove } = props;

    const [legendExpanded, setLegendExpanded] = useState<boolean>(false);

    const counts = useMemo(() => GeoJsonLayerUtil.countGeometries(layer), [layer.features]);
    const fields = useMemo(() => GeoJsonLayerUtil.fieldsOf(layer), [layer.features]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const values = useMemo(() => GeoJsonLayerUtil.distinctValues(layer), [layer.features, layer.field, layer.scheme, layer.reversed, layer.period, layer.overrides]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const range = useMemo(() => GeoJsonLayerUtil.valueRangeOf(layer), [layer.features, layer.field]);

    /**
     * ends of the gradient in the legend: the numeric range, or the first and last value in order
     */
    const cyclic = GeoJsonLayerUtil.isCyclic(layer.scheme);
    const period = GeoJsonLayerUtil.cyclePeriodOf(layer);
    const formatValue = (value: number) => String(Number(value.toPrecision(4)));
    const rampEnds = (() => {
        if (range) {
            // a cyclic ramp shows one full turn, which ends where it starts
            return (cyclic ? [range.min, range.min + period] : [range.min, range.max]).map(formatValue);
        }
        const labels = values.filter(v => v.key !== '').map(v => v.label);
        return labels.length > 0 ? [labels[0], labels[labels.length - 1]] : ['', ''];
    })();

    const summary = [
        counts.polygons > 0 ? `${counts.polygons} polygons` : '',
        counts.lines > 0 ? `${counts.lines} lines` : '',
        counts.points > 0 ? `${counts.points} points` : '',
    ].filter(text => text.length > 0).join(' · ') || (layer.builtIn ? 'loading…' : '');

    const shownValues = values.slice(0, legendExpanded ? LEGEND_ROWS_MAX : LEGEND_ROWS_COLLAPSED);
    const hasPolygons = counts.polygons > 0;
    const hasLines = counts.lines > 0 || counts.polygons > 0;
    const hasPoints = counts.points > 0;

    return (
        <div style={ITEM_STYLE}>

            <div style={ROW_STYLE}>
                <input
                    type="checkbox"
                    style={CHECKBOX_STYLE}
                    checked={layer.visible}
                    title="show the layer"
                    onChange={e => onChange({ visible: e.target.checked })}
                />
                <span style={{ fontWeight: 'bold', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: '0 1 auto', minWidth: 0 }} title={layer.fileName}>{layer.fileName}</span>
                {/* the summary gets only the space the name leaves, so it is shortened first */}
                <span style={{ opacity: 0.6, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: '1 1 0', minWidth: 0 }} title={summary}>{summary}</span>
                {layer.builtIn ? (
                    // built-in layers can not be removed, only hidden and set back to their default style
                    <button style={{ ...ICON_BUTTON_STYLE, marginLeft: 'auto' }} title={`the default style of ${layer.fileName} again`} onClick={() => onChange(GeoJsonLayerUtil.builtInStyle(layer.builtIn!))}>↻</button>
                ) : (
                    <button style={{ ...ICON_BUTTON_STYLE, marginLeft: 'auto' }} title={`remove ${layer.fileName}`} onClick={onRemove}>✕</button>
                )}
            </div>

            <div style={ROW_STYLE}>
                <span style={styleLabelStyle}>label</span>
                <select
                    style={GROW_INPUT_STYLE}
                    value={layer.labelField ?? ''}
                    title={'the field that names a feature when "add label" is clicked on it, none to leave the layer out (layers are searched top down, the first feature within a few pixels gives the label)'}
                    onChange={e => onChange({ labelField: e.target.value || undefined })}
                >
                    <option value="">none</option>
                    {/* a built-in layer's field is listed before its features are loaded */}
                    {(layer.labelField && !fields.includes(layer.labelField) ? [layer.labelField, ...fields] : fields).map(field => <option key={field} value={field}>{field}</option>)}
                </select>
            </div>

            <div style={ROW_STYLE}>
                <span style={styleLabelStyle}>color</span>
                <select
                    style={GROW_INPUT_STYLE}
                    value={layer.field ?? ''}
                    title="one color for all features, or a color for every distinct value of a field"
                    // overrides and period belong to the values of the previous field
                    onChange={e => onChange({ field: e.target.value || undefined, overrides: {}, period: undefined })}
                >
                    <option value="">single color</option>
                    {fields.map(field => <option key={field} value={field}>by {field}</option>)}
                </select>
                {layer.field ? (
                    <select
                        style={{ ...GROW_INPUT_STYLE, flexGrow: 0 }}
                        value={layer.scheme}
                        title="color scheme: categorical schemes give distinct colors (repeating when there are more values), continuous ramps run from the lowest to the highest value (numbers by value, text in order)"
                        onChange={e => onChange({ scheme: e.target.value as TColorScheme })}
                    >
                        <optgroup label="categorical">
                            {Object.keys(GeoJsonLayerUtil.SCHEMES).map(scheme => <option key={scheme} value={scheme}>{scheme}</option>)}
                        </optgroup>
                        <optgroup label="continuous">
                            {Object.keys(GeoJsonLayerUtil.RAMPS).filter(scheme => !GeoJsonLayerUtil.isCyclic(scheme as TColorScheme)).map(scheme => <option key={scheme} value={scheme}>{scheme}</option>)}
                        </optgroup>
                        <optgroup label="cyclic (no seam)">
                            {Array.from(GeoJsonLayerUtil.CYCLIC).map(scheme => <option key={scheme} value={scheme}>{scheme}</option>)}
                        </optgroup>
                    </select>
                ) : (
                    <input type="color" style={COLOR_INPUT_STYLE} value={toCssColor(layer.color)} title="color" onChange={e => onChange({ color: fromCssColor(e.target.value) })} />
                )}
            </div>

            {layer.field ? (
                // indented by the row title (42px) and the gap (6px), so the legend lines up under the dropdowns
                <div style={{ marginLeft: '48px' }}>
                    {GeoJsonLayerUtil.isContinuous(layer.scheme) ? (
                        <>
                            <div style={ROW_STYLE}>
                                <div style={{ flexGrow: 1, height: '10px', borderRadius: '2px', border: '1px solid rgba(255, 255, 255, 0.3)', background: GeoJsonLayerUtil.toCssGradient(layer.scheme, layer.reversed) }} />
                                <label style={{ ...ROW_STYLE, gap: '4px', cursor: 'pointer' }} title="run the ramp the other way">
                                    <input
                                        type="checkbox"
                                        style={CHECKBOX_STYLE}
                                        checked={layer.reversed}
                                        onChange={e => onChange({ reversed: e.target.checked })}
                                    />
                                    <span style={{ opacity: 0.6 }}>reverse</span>
                                </label>
                            </div>
                            <div style={{ ...ROW_STYLE, opacity: 0.6 }}>
                                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{rampEnds[0]}</span>
                                <span style={{ marginLeft: 'auto', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{rampEnds[1]}</span>
                                <span style={{ width: '62px', flexShrink: 0 }} />
                            </div>
                            {cyclic && range ? (
                                <div style={ROW_STYLE}>
                                    <span style={{ opacity: 0.6 }} title="the values one full turn of the ramp covers, values this far apart get the same color (i.e. 24 for time zones in hours, 360 for directions in degrees); empty for the field's range">period</span>
                                    <NumberField
                                        min={0}
                                        step={1}
                                        value={layer.period ?? Number(period.toPrecision(6))}
                                        onChange={value => onChange({ period: value > 0 ? value : undefined })}
                                    />
                                    {layer.period !== undefined ? (
                                        <button style={BUTTON_STYLE} title="one turn over the field's range again" onClick={() => onChange({ period: undefined })}>range</button>
                                    ) : <span style={{ opacity: 0.6 }}>(range)</span>}
                                </div>
                            ) : null}
                        </>
                    ) : null}
                    {shownValues.map(value => (
                        <div key={value.key} style={ROW_STYLE}>
                            <input
                                type="color"
                                style={COLOR_INPUT_STYLE}
                                value={toCssColor(value.color)}
                                title={`color of ${value.label}`}
                                onChange={e => onChange({ overrides: { ...layer.overrides, [value.key]: fromCssColor(e.target.value) } })}
                            />
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontStyle: value.key === '' ? 'italic' : undefined }} title={value.label}>{value.label}</span>
                        </div>
                    ))}
                    {values.length > LEGEND_ROWS_COLLAPSED ? (
                        <div style={ROW_STYLE}>
                            <button style={BUTTON_STYLE} onClick={() => setLegendExpanded(expanded => !expanded)}>
                                {legendExpanded ? 'show less' : `show all ${values.length} values`}
                            </button>
                            {legendExpanded && values.length > LEGEND_ROWS_MAX ? <span style={{ opacity: 0.6 }}>first {LEGEND_ROWS_MAX} shown</span> : null}
                        </div>
                    ) : null}
                </div>
            ) : null}

            {hasPoints ? (
                <div style={ROW_STYLE}>
                    <span style={styleLabelStyle}>marker</span>
                    <NumberField min={0} max={100} step={5} value={Math.round(layer.pointOpacity * 100)} title="opacity of points" onChange={value => onChange({ pointOpacity: value / 100 })} />
                    <span style={{ opacity: 0.6 }}>%</span>
                    <NumberField min={1} max={50} step={1} value={layer.pointSize} title="diameter of points" onChange={value => onChange({ pointSize: value })} />
                    <span style={{ opacity: 0.6 }}>px</span>
                </div>
            ) : null}
            {hasLines ? (
                <div style={ROW_STYLE}>
                    <span style={styleLabelStyle}>line</span>
                    <NumberField min={0} max={100} step={5} value={Math.round(layer.lineOpacity * 100)} title="opacity of lines and polygon outlines" onChange={value => onChange({ lineOpacity: value / 100 })} />
                    <span style={{ opacity: 0.6 }}>%</span>
                    <NumberField min={0.5} max={20} step={0.5} value={layer.lineWidth} title="width of lines and polygon outlines" onChange={value => onChange({ lineWidth: value })} />
                    <span style={{ opacity: 0.6 }}>px</span>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 4 }} title="draw lines and polygon outlines dashed">
                        <input type="checkbox" style={CHECKBOX_STYLE} checked={layer.dashed} onChange={e => onChange({ dashed: e.target.checked })} />
                        dashed
                    </label>
                </div>
            ) : null}
            {hasPolygons ? (
                <div style={ROW_STYLE}>
                    <span style={styleLabelStyle}>fill</span>
                    <NumberField min={0} max={100} step={5} value={Math.round(layer.fillOpacity * 100)} title="opacity of polygon fills" onChange={value => onChange({ fillOpacity: value / 100 })} />
                    <span style={{ opacity: 0.6 }}>%</span>
                </div>
            ) : null}
            {hasPolygons ? (
                <div style={ROW_STYLE}>
                    <span style={styleLabelStyle}>band</span>
                    <NumberField min={0} max={100} step={5} value={Math.round(layer.bandOpacity * 100)} title="opacity of the band along the inside of polygon borders, at the border" onChange={value => onChange({ bandOpacity: value / 100 })} />
                    <span style={{ opacity: 0.6 }}>%</span>
                    <NumberField min={0} max={1000} step={25} value={layer.bandWidth} title="width of the band along the inside of polygon borders, fading into the fill, 0 for none" onChange={value => onChange({ bandWidth: value })} />
                    <span style={{ opacity: 0.6 }}>km</span>
                </div>
            ) : null}

        </div>
    );

}

/**
 * features shown on the globe: flights, geojson layers and labels on the ground
 * the drop target takes FlightAware style kml files (flights) and geojson files (layers, up to GeoJsonLayerUtil.MAX_FILE_BYTES), files are read in the browser, nothing is sent to a server
 * flights: lists the uploaded flights with takeoff and landing times
 * layers: points, lines and polygons on the terrain, with a single color or a color per distinct value of a field
 * labels: placed by clicking the globe, text, leader line direction and length are edited here
 * rendered as dom (outside the webgl canvas), so it does not appear in captured frames
 *
 * @author deprojected
 * @since 05.12.2026
 */
function FeaturePanelComponent(props: IFeaturePanelProps) {

    const { flights, onChange, stored = true, geoJsonLayers, onGeoJsonLayersChange, geoJsonLayersStored = true, labels, onLabelsChange, labelsStored = true, picking, onPickingChange, focusLabelId, onLabelFocused, greatCircles, onGreatCirclesChange, greatCirclesStored = true, eclipses, onEclipsesChange, eclipsesStored = true, onApply, renderActive } = props;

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

    // eclipses to add, around today, searched once (a few milliseconds per eclipse)
    const eclipseOptions = useMemo(() => EclipseUtil.list(toYearsFromToday(-ECLIPSE_LIST_YEARS_BACK), toYearsFromToday(ECLIPSE_LIST_YEARS_AHEAD)), []);
    // nothing chosen at first, the dropdown then shows the section's title
    const [eclipseKey, setEclipseKey] = useState<string>('');
    const selectedEclipse = eclipseOptions.find(e => toEclipseKey(e) === eclipseKey);
    const isEclipseAdded = (eclipse: IEclipse) => eclipses.some(item => item.body === eclipse.body && item.peak === eclipse.peak);
    const addEclipse = () => {
        if (selectedEclipse && !isEclipseAdded(selectedEclipse)) {
            onEclipsesChange([...eclipses, EclipseUtil.createItem(selectedEclipse)].sort((a, b) => a.peak - b.peak));
            setEclipseKey('');
        }
    };
    const changeEclipse = (id: string, change: Partial<IEclipseItem>) => {
        onEclipsesChange(eclipses.map(e => e.id === id ? { ...e, ...change } : e));
    };
    const eclipseShownOf = (eclipse: IEclipseItem): TShown => {
        if (!eclipse.visible) {
            return 'off';
        }
        return eclipse.label.visible ? 'withLabels' : 'withoutLabels';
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
                    const { layer, skipped } = GeoJsonLayerUtil.parse(await file.text(), file.name, GeoJsonLayerUtil.nextColor([...geoJsonLayers, ...addedLayers]));
                    addedLayers.push(layer);
                    if (skipped > 0) {
                        failed.push(`${file.name}: ${skipped} features with invalid geometry skipped`);
                    }
                    console.log(`🗺 loaded ${file.name} (${layer.features.length} features)`);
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
                // colors of existing flights are kept, new flights take colors not in use (also across reloads)
                const color = FlightUtil.nextColor([...flights, ...added]);
                const flight = KmlUtil.parseFlight(await file.text(), file.name, color);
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

    /**
     * change the label settings of one flight
     */
    const changeLabel = (flight: IFlightTrack, change: Partial<IFlightLabel>) => {
        onChange(flights.map(f => f.id === flight.id ? { ...f, label: { ...f.label, ...change } } : f));
    };

    const changeFlight = (flight: IFlightTrack, change: Partial<IFlightTrack>) => {
        onChange(flights.map(f => f.id === flight.id ? { ...f, ...change } : f));
    };

    const flightShownOf = (flight: IFlightTrack): TShown => {
        if (flight.visible === false) {
            return 'off';
        }
        return FlightUtil.labelOf(flight, flights).visible ? 'withLabels' : 'withoutLabels';
    };

    const circleShownOf = (circle: IGreatCircle): TShown => {
        if (!circle.visible) {
            return 'off';
        }
        return circle.labelsVisible ? 'withLabels' : 'withoutLabels';
    };

    const changeFlightShown = (flight: IFlightTrack, shown: TShown) => {
        // hiding keeps the label setting, so showing again brings it back as it was
        const change: Partial<IFlightTrack> = shown === 'off' ? { visible: false } : { visible: true, label: { ...flight.label, visible: shown === 'withLabels' } };
        changeFlight(flight, change);
    };

    const changeGeoJsonLayer = (id: string, change: Partial<IGeoJsonLayer>) => {
        onGeoJsonLayersChange(geoJsonLayers.map(l => l.id === id ? { ...l, ...change } : l));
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
                <button style={BUTTON_STYLE} onClick={() => setCollapsed(false)}>layers ({flights.length + geoJsonLayers.length + labels.length + greatCircles.length + eclipses.length}) ▴</button>
            </div>
        );
    }

    return (
        <div style={{ ...panelStyle, zIndex }}>

            <div style={{ ...ROW_STYLE, justifyContent: 'space-between' }}>
                <span>layers</span>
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

            <div style={{ ...ROW_STYLE, ...sectionTitleStyle }}>
                <span style={{ opacity: 0.6 }}>flights</span>
                {flights.length === 0 ? <span style={{ opacity: 0.6, marginLeft: 'auto' }}>drop a FlightAware .kml above</span> : null}
            </div>

            {!stored ? (
                <div style={{ color: WARNING_COLOR }}>browser storage full, flights will be lost on reload</div>
            ) : null}

            {flights.map(flight => (
                <div key={flight.id} style={ITEM_STYLE}>
                    <div style={ROW_STYLE}>
                        <ShownToggle shown={flightShownOf(flight)} titles={FLIGHT_SHOWN_TITLES} onChange={shown => changeFlightShown(flight, shown)} />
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
                    {(() => {
                        const label = FlightUtil.labelOf(flight, flights);
                        return (
                            <div style={ROW_STYLE}>
                                <span style={styleLabelStyle}>label</span>
                                <NumberField
                                    min={0}
                                    max={100}
                                    step={1}
                                    value={label.position}
                                    disabled={flightShownOf(flight) !== 'withLabels'}
                                    title="where the leader line attaches, in percent of the route's length"
                                    onChange={value => changeLabel(flight, { position: value })}
                                />
                                <span style={{ opacity: 0.6 }}>%</span>
                                <NumberField
                                    min={0}
                                    step={10}
                                    value={label.length}
                                    disabled={flightShownOf(flight) !== 'withLabels'}
                                    title="length of the leader line, which points away from the surface, in pixels of the exported frame (shorter when seen from above)"
                                    onChange={value => changeLabel(flight, { length: value })}
                                />
                                <span style={{ opacity: 0.6 }}>px</span>
                                <span style={{ opacity: 0.6, marginLeft: 'auto' }}>color</span>
                                <input type="color" style={COLOR_INPUT_STYLE} value={toCssColor(flight.color)} title="color of the route, marker and label" onChange={e => changeFlight(flight, { color: fromCssColor(e.target.value) })} />
                            </div>
                        );
                    })()}
                </div>
            ))}

            {/* geojson layers */}
            <div style={{ ...ROW_STYLE, ...sectionTitleStyle }}>
                <span style={{ opacity: 0.6 }}>geodata</span>
                {geoJsonLayers.every(l => l.builtIn) ? <span style={{ opacity: 0.6, marginLeft: 'auto' }}>drop a .geojson above</span> : null}
            </div>

            {!geoJsonLayersStored ? (
                <div style={{ color: WARNING_COLOR }}>browser storage full, layers will be lost on reload</div>
            ) : null}

            {geoJsonLayers.map(layer => (
                <GeoJsonLayerItem
                    key={layer.id}
                    layer={layer}
                    onChange={change => changeGeoJsonLayer(layer.id, change)}
                    onRemove={() => onGeoJsonLayersChange(geoJsonLayers.filter(l => l.id !== layer.id))}
                />
            ))}

            {/* labels on the ground */}
            <div style={{ ...ROW_STYLE, ...sectionTitleStyle }}>
                <span style={{ opacity: 0.6 }}>labels</span>
                {picking === 'label' ? (
                    <>
                        <span style={{ color: ACCENT, marginLeft: 'auto' }}>click on the globe</span>
                        <button style={BUTTON_STYLE} title="stop placing a label [esc]" onClick={() => onPickingChange(undefined)}>cancel</button>
                    </>
                ) : (
                    <button style={{ ...ADD_BUTTON_STYLE, marginLeft: 'auto' }} disabled={renderActive} title="place a label: click this, then click on the globe" onClick={() => onPickingChange('label')}>add label</button>
                )}
            </div>

            {!labelsStored ? (
                <div style={{ color: WARNING_COLOR }}>browser storage full, labels will be lost on reload</div>
            ) : null}

            {labels.map(label => (
                <div key={label.id} style={ITEM_STYLE}>
                    <div style={ROW_STYLE}>
                        <label style={{ ...ROW_STYLE, gap: '4px', cursor: 'pointer' }} title="show the label">
                            <input
                                type="checkbox"
                                style={CHECKBOX_STYLE}
                                checked={label.visible}
                                onChange={e => changeGroundLabel(label.id, { visible: e.target.checked })}
                            />
                        </label>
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
                    <div style={ROW_STYLE}>
                        <span style={styleLabelStyle}>leader</span>
                        <NumberField
                            min={0}
                            step={10}
                            value={label.length}
                            disabled={!label.visible}
                            title="length of the leader line, which points away from the surface, in pixels of the exported frame (shorter when seen from above)"
                            onChange={value => changeGroundLabel(label.id, { length: value })}
                        />
                        <span style={{ opacity: 0.6 }}>px</span>
                    </div>
                </div>
            ))}

            {/* great circles */}
            <div style={{ ...ROW_STYLE, ...sectionTitleStyle }}>
                <span style={{ opacity: 0.6 }}>great circles</span>
                {picking === 'circleFrom' || picking === 'circleTo' ? (
                    <>
                        <span style={{ color: ACCENT, marginLeft: 'auto' }}>click the {picking === 'circleFrom' ? 'start' : 'end'}</span>
                        <button style={BUTTON_STYLE} title="stop placing a great circle [esc]" onClick={() => onPickingChange(undefined)}>cancel</button>
                    </>
                ) : (
                    <button style={{ ...ADD_BUTTON_STYLE, marginLeft: 'auto' }} disabled={renderActive} title="place a great circle: click this, then click its start and its end on the globe" onClick={() => onPickingChange('circleFrom')}>add great circle</button>
                )}
            </div>

            {!greatCirclesStored ? (
                <div style={{ color: WARNING_COLOR }}>browser storage full, great circles will be lost on reload</div>
            ) : null}

            {greatCircles.map(circle => (
                <div key={circle.id} style={ITEM_STYLE}>
                    <div style={ROW_STYLE}>
                        <ShownToggle shown={circleShownOf(circle)} titles={CIRCLE_SHOWN_TITLES} onChange={shown => changeGreatCircle(circle.id, shown === 'off' ? { visible: false } : { visible: true, labelsVisible: shown === 'withLabels' })} />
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
                    <div style={ROW_STYLE}>
                        <span style={styleLabelStyle}>leader</span>
                        <NumberField
                            min={0}
                            step={10}
                            value={circle.length}
                            disabled={circleShownOf(circle) !== 'withLabels'}
                            title="length of the leader lines, which point away from the surface, in pixels of the exported frame (shorter when seen from above)"
                            onChange={value => changeGreatCircle(circle.id, { length: value })}
                        />
                        <span style={{ opacity: 0.6 }}>px</span>
                        <span style={{ opacity: 0.6, marginLeft: 'auto' }}>color</span>
                        <input type="color" style={COLOR_INPUT_STYLE} value={toCssColor(circle.color)} title="color of the great circle and its labels" onChange={e => changeGreatCircle(circle.id, { color: fromCssColor(e.target.value) })} />
                    </div>
                </div>
            ))}

            {/* solar and lunar eclipses, the dropdown is the section's title until an eclipse is chosen */}
            <div style={{ ...ROW_STYLE, ...sectionTitleStyle }}>
                <select
                    style={{ ...GROW_INPUT_STYLE, minWidth: 0 }}
                    value={selectedEclipse ? eclipseKey : ''}
                    title={`total and annular solar eclipses (with a path on the ground) and lunar eclipses from ${ECLIPSE_LIST_YEARS_BACK} years ago to ${ECLIPSE_LIST_YEARS_AHEAD} years ahead`}
                    onChange={e => setEclipseKey(e.target.value)}
                >
                    <option value="">eclipses</option>
                    {eclipseOptions.map(eclipse => (
                        <option key={toEclipseKey(eclipse)} value={toEclipseKey(eclipse)}>
                            {formatInstant(eclipse.peak).substring(0, 10)} {EclipseUtil.toLabel(eclipse)}{isEclipseAdded(eclipse) ? ' (added)' : ''}
                        </option>
                    ))}
                </select>
                <button
                    style={ADD_BUTTON_STYLE}
                    disabled={!selectedEclipse || isEclipseAdded(selectedEclipse)}
                    title={!selectedEclipse ? 'choose an eclipse in the list first' : isEclipseAdded(selectedEclipse) ? 'this eclipse is already added' : 'add the chosen eclipse'}
                    onClick={addEclipse}
                >add eclipse</button>
            </div>

            {!eclipsesStored ? (
                <div style={{ color: WARNING_COLOR }}>browser storage full, eclipses will be lost on reload</div>
            ) : null}

            {eclipses.map(eclipse => (
                <div key={eclipse.id} style={ITEM_STYLE}>
                    <div style={ROW_STYLE}>
                        {eclipse.body === 'solar' ? (
                            <ShownToggle
                                shown={eclipseShownOf(eclipse)}
                                titles={ECLIPSE_SHOWN_TITLES}
                                onChange={shown => changeEclipse(eclipse.id, shown === 'off' ? { visible: false } : { visible: true, label: { ...eclipse.label, visible: shown === 'withLabels' } })}
                            />
                        ) : (
                            <input
                                type="checkbox"
                                style={{ ...CHECKBOX_STYLE, flexShrink: 0 }}
                                checked={eclipse.visible}
                                title="show the track of the place where the moon stands overhead during the eclipse"
                                onChange={e => changeEclipse(eclipse.id, { visible: e.target.checked })}
                            />
                        )}
                        <span style={{ fontWeight: 'bold', whiteSpace: 'nowrap' }}>{EclipseUtil.toLabel(eclipse)}</span>
                        <span style={{ opacity: 0.6, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }} title="the greatest eclipse">{formatInstant(eclipse.peak)}</span>
                        <button style={{ ...BUTTON_STYLE, marginLeft: 'auto' }} disabled={renderActive} title="set the instant to the greatest eclipse" onClick={() => onApply({ instant: eclipse.peak })}>go</button>
                        <button
                            style={ICON_BUTTON_STYLE}
                            title="remove this eclipse and its keyframes"
                            onClick={() => onEclipsesChange(eclipses.filter(e => e.id !== eclipse.id))}
                        >✕</button>
                    </div>
                    {eclipse.body === 'solar' ? (
                        <div style={ROW_STYLE}>
                            <span style={styleLabelStyle}>label</span>
                            <NumberField
                                min={0}
                                max={100}
                                step={1}
                                value={eclipse.label.position}
                                disabled={eclipseShownOf(eclipse) !== 'withLabels'}
                                title="where the leader line attaches, in percent of the center line's length"
                                onChange={value => changeEclipse(eclipse.id, { label: { ...eclipse.label, position: value } })}
                            />
                            <span style={{ opacity: 0.6 }}>%</span>
                            <NumberField
                                min={0}
                                step={10}
                                value={eclipse.label.length}
                                disabled={eclipseShownOf(eclipse) !== 'withLabels'}
                                title="length of the leader line, which points away from the surface, in pixels of the exported frame (shorter when seen from above)"
                                onChange={value => changeEclipse(eclipse.id, { label: { ...eclipse.label, length: value } })}
                            />
                            <span style={{ opacity: 0.6 }}>px</span>
                        </div>
                    ) : (
                        <div style={ROW_STYLE}>
                            <span style={styleLabelStyle}>track</span>
                            <span style={{ opacity: 0.6 }} title="from entering to leaving the earth's half shadow">{(() => {
                                const { start, end } = EclipseUtil.toLunarSpan(eclipse.peak);
                                return formatDuration(end - start);
                            })()}</span>
                        </div>
                    )}
                </div>
            ))}

        </div>
    );

}

export default FeaturePanelComponent;

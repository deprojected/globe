import { Slider } from "@mui/material";
import { ChangeEvent, DragEvent, useEffect, useMemo, useRef, useState } from "react";
import { FlightUtil } from "../utils/FlightUtil";
import { KmlUtil } from "../utils/KmlUtil";
import { GeoJsonLayerUtil } from "../utils/GeoJsonLayerUtil";
import { IGeoJsonLayer, TColorScheme } from "./types/IGeoJsonLayer";
import { NumberField } from "./NumberFieldComponent";
import { SymbolDialog, SymbolSwatch } from "./SymbolComponent";
import { SymbolUtil, TSymbolProp, TSymbolValue } from "../utils/SymbolUtil";
import { IFlightLabel, IFlightTrack } from "./types/IFlightTrack";
import { IGroundLabel } from "./types/IGroundLabel";
import { GroundLabelUtil } from "../utils/GroundLabelUtil";
import { GreatCircleUtil } from "../utils/GreatCircleUtil";
import { IGreatCircle, IGreatCircleEnd, TPickMode } from "./types/IGreatCircle";
import { usePanelCollapsed } from "../utils/usePanelCollapsed";
import { ACCENT, BUTTON_STYLE, CHECKBOX_STYLE, COLLAPSED_PANEL_STYLE, CONTROL_HEIGHT, GROW_INPUT_STYLE, ICON_BUTTON_STYLE, ITEM_STYLE, PANEL_STYLE, ROW_STYLE, SECTION_STYLE, SLIDER_SX, WARNING_COLOR, COLOR_INPUT_STYLE, toRowTitleStyle } from "./panelStyles";
import { NotificationUtil } from "../utils/NotificationUtil";
import { EclipseUtil, IEclipse } from "../utils/EclipseUtil";
import { IEclipseItem } from "./types/IEclipseItem";
import { IKeyframeSample } from "../utils/IKeyframe";
import LabelSymbolSwatches from "./LabelSymbolComponent";
import RouteSymbolSwatch from "./RouteSymbolComponent";
import { IWindSettings, IWindStyle, useWindLevels, WindUtil } from "../utils/WindUtil";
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
     * solar and lunar eclipses added from the list
     */
    eclipses: IEclipseItem[];
    onEclipsesChange: (eclipses: IEclipseItem[]) => void;
    /**
     * false if the eclipses could not be stored (they are lost on reload)
     */
    eclipsesStored?: boolean;
    /**
     * the levels of the wind shown and the styles of their ranges, by level and range (see WindUtil.toStyleKey)
     */
    windSettings: IWindSettings;
    onWindSettingsChange: (settings: IWindSettings) => void;
    /**
     * false if the wind settings could not be stored (they are lost on reload)
     */
    windSettingsStored?: boolean;
    /**
     * the color of the particles where a range sets none, by the base (see WindUtil.toTrailColor)
     */
    windAutoColor: number;
    /**
     * the element last clicked on the globe, selected in its section (the panel opens if it is collapsed), a new count selects again
     */
    selectRequest?: ISceneSelection & { count: number };
    /**
     * set the scene's instant ("go" to an eclipse's peak, to the start of a wind range)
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

/**
 * the titles of the lines of an item: label, symbol, opacity, dep, arr, text, leader, from, to
 */
const styleLabelStyle = toRowTitleStyle('42px');


/**
 * legend rows shown before "show all", and at most with it
 */
const LEGEND_ROWS_COLLAPSED = 8;
const LEGEND_ROWS_MAX = 200;

/**
 * the visibility of an element, before its name in a section's dropdown: shown, shown without its label(s), hidden
 */
const SHOWN = '☑';
const SHOWN_WITHOUT_LABEL = '–';
const HIDDEN = '☐';
const toVisibilityPrefix = (visible: boolean, labelVisible: boolean = true): string => !visible ? HIDDEN : labelVisible ? SHOWN : SHOWN_WITHOUT_LABEL;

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
    onChange: (change: Partial<IGeoJsonLayer>) => void;
    onRemove: () => void;
}

/**
 * the symbol dialog open in a layer: of the base symbol (no key) or of a single value
 */
interface ISymbolEditing {
    key?: string;
    anchor: DOMRect;
}

/**
 * one uploaded geojson file: visibility, symbology (a base symbol, or unique values of a field, each with its own symbol) and the layer's opacity
 */
function GeoJsonLayerItem(props: IGeoJsonLayerItemProps) {

    const { layer, onChange, onRemove } = props;

    const [legendExpanded, setLegendExpanded] = useState<boolean>(false);
    const [editing, setEditing] = useState<ISymbolEditing>();
    /**
     * the swatch of the names on the ground while its dialog is open
     */
    const [namesAnchor, setNamesAnchor] = useState<DOMRect>();

    // eslint-disable-next-line react-hooks/exhaustive-deps
    const counts = useMemo(() => GeoJsonLayerUtil.countGeometries(layer), [layer.features]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const fields = useMemo(() => GeoJsonLayerUtil.fieldsOf(layer), [layer.features]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const numericFields = useMemo(() => fields.filter(field => layer.features.some(f => typeof f.properties[field] === 'number')), [fields]);
    const kind = GeoJsonLayerUtil.kindOf(layer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const values = useMemo(() => GeoJsonLayerUtil.distinctValues(layer), [layer.features, layer.symbol, layer.field, layer.scheme, layer.reversed, layer.period, layer.overrides]);
    /**
     * the base symbol as drawn without a field (a fill's outline color resolved)
     */
    const baseSymbol = useMemo(() => GeoJsonLayerUtil.resolveSymbol(layer.symbol, undefined, layer.symbol.color), [layer.symbol]);

    const toggleEditing = (key: string | undefined, anchor: DOMRect) => {
        setEditing(current => current && current.key === key ? undefined : { key, anchor });
    };

    const changeBase = (prop: TSymbolProp, value: TSymbolValue) => {
        let symbol = SymbolUtil.set(layer.symbol, prop, value);
        // a color picked for the outline is its own
        if (prop === 'outline.color' && symbol.type === 'fill') {
            symbol = { ...symbol, outlineFromFill: false };
        }
        onChange({ symbol });
    };
    const changeOutlineFromFill = (outlineFromFill: boolean) => {
        if (layer.symbol.type === 'fill') {
            // the outline keeps the color it had, so it does not jump when it gets its own
            onChange({ symbol: { ...layer.symbol, outlineFromFill, outline: outlineFromFill ? layer.symbol.outline : { ...layer.symbol.outline, color: baseSymbol.type === 'fill' ? baseSymbol.outline.color : layer.symbol.outline.color } } });
        }
    };
    const changeValue = (key: string, prop: TSymbolProp, value: TSymbolValue) => {
        onChange({ overrides: { ...layer.overrides, [key]: SymbolUtil.setOverride(layer.overrides[key], prop, value) } });
    };
    const resetValue = (key: string, prop?: TSymbolProp) => {
        const { [key]: override, ...rest } = layer.overrides;
        const reset = prop ? SymbolUtil.resetOverride(override, prop) : undefined;
        onChange({ overrides: reset ? { ...rest, [key]: reset } : rest });
    };
    const editedValue = editing?.key !== undefined ? values.find(v => v.key === editing.key) : undefined;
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
    ].filter(text => text.length > 0).join(' · ') || (layer.builtIn === 'mgrs' ? 'made for the view' : layer.builtIn ? 'loading…' : '');

    const shownValues = values.slice(0, legendExpanded ? LEGEND_ROWS_MAX : LEGEND_ROWS_COLLAPSED);
    const symbolName = { point: 'marker', line: 'line', fill: 'fill' }[layer.symbol.type];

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
                    title={'the field that names a feature when a label (+ in labels) is placed on it, none to leave the layer out (layers are searched top down, the first feature within a few pixels gives the label)'}
                    onChange={e => onChange({ labelField: e.target.value || undefined })}
                >
                    <option value="">none</option>
                    {/* a built-in layer's field is listed before its features are loaded */}
                    {(layer.labelField && !fields.includes(layer.labelField) ? [layer.labelField, ...fields] : fields).map(field => <option key={field} value={field}>{field}</option>)}
                </select>
                {/* the names of the features on the ground, from the label field */}
                <input
                    type="checkbox"
                    style={CHECKBOX_STYLE}
                    checked={layer.areaLabels.shown}
                    disabled={!layer.labelField}
                    title={layer.labelField ? `show the names (${layer.labelField}) on the ground, like printed on a globe (names that would overlap one of a layer higher in the list are left out)` : 'choose a label field to show names on the ground'}
                    onChange={e => onChange({ areaLabels: { ...layer.areaLabels, shown: e.target.checked } })}
                />
                <SymbolSwatch
                    symbol={layer.areaLabels}
                    active={!!namesAnchor}
                    title="the names on the ground"
                    onClick={anchor => setNamesAnchor(current => current ? undefined : anchor)}
                />
                {namesAnchor ? (
                    <SymbolDialog
                        anchor={namesAnchor}
                        title={`${layer.fileName}: names`}
                        symbol={layer.areaLabels}
                        // only the names of lines are beside something they can be moved off
                        hidden={kind === 'line' ? undefined : ['offset']}
                        onChange={(prop, value) => onChange({ areaLabels: SymbolUtil.set(layer.areaLabels, prop, value) })}
                        onClose={() => setNamesAnchor(undefined)}
                    />
                ) : null}
            </div>

            {kind !== 'polygon' ? (
                // the order the names are placed in (polygons go by their area)
                <div style={ROW_STYLE}>
                    <span style={styleLabelStyle}>rank</span>
                    <select
                        style={GROW_INPUT_STYLE}
                        value={layer.labelRank?.field ?? ''}
                        title={`the numeric field whose values decide which names are placed first, where they would overlap (none: ${kind === 'point' ? 'in the order of the features' : 'the longer lines first'})`}
                        onChange={e => onChange({ labelRank: e.target.value ? { field: e.target.value, descending: layer.labelRank?.descending ?? true } : undefined })}
                    >
                        <option value="">none</option>
                        {/* a built-in layer's field is listed before its features are loaded */}
                        {(layer.labelRank && !numericFields.includes(layer.labelRank.field) ? [layer.labelRank.field, ...numericFields] : numericFields).map(field => <option key={field} value={field}>{field}</option>)}
                    </select>
                    <button
                        style={ICON_BUTTON_STYLE}
                        disabled={!layer.labelRank}
                        title={layer.labelRank?.descending === false ? 'the lowest values first (i.e. a scale rank), click for the highest first' : 'the highest values first (i.e. a population), click for the lowest first'}
                        onClick={() => layer.labelRank && onChange({ labelRank: { ...layer.labelRank, descending: !layer.labelRank.descending } })}
                    >{layer.labelRank?.descending === false ? '↑' : '↓'}</button>
                </div>
            ) : null}

            <div style={ROW_STYLE}>
                <span style={styleLabelStyle}>symbol</span>
                <select
                    style={GROW_INPUT_STYLE}
                    value={layer.field ?? ''}
                    title="one symbol for all features, or a symbol for every distinct value of a field (each value's color from the scheme, the rest from the base symbol, unless the value sets it)"
                    // overrides and period belong to the values of the previous field
                    onChange={e => onChange({ field: e.target.value || undefined, overrides: {}, period: undefined })}
                >
                    <option value="">single symbol</option>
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
                ) : null}
                <SymbolSwatch
                    symbol={baseSymbol}
                    active={!!editing && editing.key === undefined}
                    title={layer.field ? `base symbol: what all values share, unless a value sets its own (the colors come from the scheme)` : `${symbolName} symbol of all features`}
                    onClick={anchor => toggleEditing(undefined, anchor)}
                />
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
                            <SymbolSwatch
                                symbol={value.symbol}
                                active={editing?.key === value.key}
                                title={`${symbolName} symbol of ${value.label}${value.override ? ' (sets its own properties)' : ''}`}
                                onClick={anchor => toggleEditing(value.key, anchor)}
                            />
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontStyle: value.key === '' ? 'italic' : undefined }} title={value.label}>{value.label}</span>
                            {value.override ? <span style={{ color: ACCENT, flexShrink: 0 }} title="sets its own symbol properties">•</span> : null}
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

            <div style={ROW_STYLE}>
                <span style={styleLabelStyle}>opacity</span>
                <NumberField min={0} max={100} step={5} value={Math.round(layer.opacity * 100)} title="opacity of the whole layer, applied over the opacities of its symbols" onChange={value => onChange({ opacity: value / 100 })} />
                <span style={{ opacity: 0.6 }}>%</span>
            </div>

            {editing && editing.key === undefined ? (
                <SymbolDialog
                    anchor={editing.anchor}
                    title={layer.field ? `${layer.fileName}: base symbol` : layer.fileName}
                    symbol={baseSymbol}
                    colorsFromScheme={!!layer.field}
                    onChange={changeBase}
                    derivedColor={baseSymbol.type === 'fill' ? {
                        prop: 'outline.color',
                        label: 'from fill',
                        title: layer.field ? "the outline takes the color of each value's fill, lightened" : "the outline takes the fill's color, lightened",
                        checked: baseSymbol.outlineFromFill,
                        onChange: changeOutlineFromFill,
                    } : undefined}
                    onClose={() => setEditing(undefined)}
                />
            ) : null}
            {editing && editedValue ? (
                <SymbolDialog
                    anchor={editing.anchor}
                    title={`${layer.field} ${editedValue.label}`}
                    symbol={editedValue.symbol}
                    derivedColor={editedValue.symbol.type === 'fill' ? { prop: 'outline.color', label: 'from fill', title: "the outline takes the color of the value's fill, lightened", checked: editedValue.symbol.outlineFromFill } : undefined}
                    value={{ override: editedValue.override, onReset: prop => resetValue(editedValue.key, prop) }}
                    onChange={(prop, value) => changeValue(editedValue.key, prop, value)}
                    onClose={() => setEditing(undefined)}
                />
            ) : null}

        </div>
    );

}

/**
 * features shown on the globe: flights, geojson layers and labels on the ground
 * the drop target takes FlightAware style kml files (flights) and geojson files (layers, up to GeoJsonLayerUtil.MAX_FILE_BYTES), files are read in the browser, nothing is sent to a server
 * flights: lists the uploaded flights with takeoff and landing times
 * layers: points, lines and polygons on the terrain (a layer per kind), with a single symbol or a symbol per distinct value of a field
 * labels: placed by clicking the globe, text, leader line direction and length are edited here
 * rendered as dom (outside the webgl canvas), so it does not appear in captured frames
 *
 * @author deprojected
 * @since 05.12.2026
 */
function FeaturePanelComponent(props: IFeaturePanelProps) {

    const { flights, onChange, stored = true, geoJsonLayers, onGeoJsonLayersChange, geoJsonLayersStored = true, labels, onLabelsChange, labelsStored = true, picking, onPickingChange, focusLabelId, onLabelFocused, greatCircles, onGreatCirclesChange, greatCirclesStored = true, eclipses, onEclipsesChange, eclipsesStored = true, windSettings, onWindSettingsChange, windSettingsStored = true, windAutoColor, selectRequest, onApply, renderActive } = props;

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

    // the eclipses around today, searched once (a few milliseconds per eclipse), and those stored, also outside that window
    const eclipseCatalog = useMemo(() => EclipseUtil.list(toYearsFromToday(-ECLIPSE_LIST_YEARS_BACK), toYearsFromToday(ECLIPSE_LIST_YEARS_AHEAD)), []);
    const eclipseOptions = useMemo(() => {
        const listed = new Map<string, IEclipse | IEclipseItem>(eclipseCatalog.map(e => [toEclipseKey(e), e]));
        eclipses.forEach(e => listed.set(toEclipseKey(e), e));
        return Array.from(listed.values()).sort((a, b) => a.peak - b.peak);
    }, [eclipseCatalog, eclipses]);
    const [eclipseKey, setEclipseKey] = useState<string>('');
    const storedEclipse = eclipses.find(e => toEclipseKey(e) === eclipseKey);
    // an eclipse not stored yet is hidden, it is stored once it is changed (i.e. shown), so its path is only built then
    const defaultEclipse = useMemo(() => {
        const listed = eclipseCatalog.find(e => toEclipseKey(e) === eclipseKey);
        return listed ? { ...EclipseUtil.createItem(listed), visible: false } : undefined;
    }, [eclipseCatalog, eclipseKey]);
    const selectedEclipse = storedEclipse ?? defaultEclipse;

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
            const eclipse = eclipses.find(e => e.id === id);
            if (eclipse) {
                setEclipseKey(toEclipseKey(eclipse));
            }
        }
        setCollapsed(false);
        // once its editor is there, it is scrolled into the panel's view
        const frame = requestAnimationFrame(() => document.querySelector(`[data-select="${kind}"]`)?.scrollIntoView({ block: 'nearest' }));
        return () => cancelAnimationFrame(frame);
    }, [selectRequest]); // eslint-disable-line react-hooks/exhaustive-deps

    // the wind's levels and the ranges of the level chosen, where wind was fetched locally (see WindUtil), the range chosen shows its style
    const windLevels = useWindLevels();
    const [windLevelKey, setWindLevelKey] = useState<string>('');
    const windLevel = windLevels.find(index => String(index.level) === windLevelKey) ?? windLevels[0];
    const windLevelKeyShown = windLevel ? String(windLevel.level) : '';
    const windStyles = windSettings.styles[windLevelKeyShown] ?? {};
    const windRanges = useMemo(() => WindUtil.toRanges(windLevel), [windLevel]);
    const [windKey, setWindKey] = useState<string>('');
    const windRange = windRanges.find(r => r.key === windKey);
    const windStyle = WindUtil.toStyle(windRange, windStyles, windLevel ? WindUtil.toDefaultStyle(windLevel) : WindUtil.DEFAULT_STYLE);
    const changeWindStyle = (change: Partial<IWindStyle>) => {
        if (!windRange || !windLevel) {
            return;
        }
        const key = WindUtil.toStyleKey(windRange, windStyles);
        onWindSettingsChange({ ...windSettings, styles: { ...windSettings.styles, [windLevelKeyShown]: { ...windStyles, [key]: WindUtil.toSanitizedStyle({ ...windStyles[key], ...change }) } } });
    };
    const changeWindShown = (shown: boolean) => onWindSettingsChange({ ...windSettings, shown: { ...windSettings.shown, [windLevelKeyShown]: shown } });
    /**
     * change an eclipse, one not stored yet is stored with the change
     */
    const changeEclipse = (id: string, change: Partial<IEclipseItem>) => {
        if (eclipses.some(e => e.id === id)) {
            onEclipsesChange(eclipses.map(e => e.id === id ? { ...e, ...change } : e));
        } else if (defaultEclipse && defaultEclipse.id === id) {
            onEclipsesChange([...eclipses, { ...defaultEclipse, ...change }].sort((a, b) => a.peak - b.peak));
        }
    };
    /**
     * an eclipse's visibility in its dropdown: shown with or without its label, or hidden (also where it is not stored)
     */
    const eclipsePrefix = (eclipse: IEclipse | IEclipseItem): string => {
        const item = eclipses.find(e => toEclipseKey(e) === toEclipseKey(eclipse));
        return item ? toVisibilityPrefix(item.visible, item.body === 'lunar' || item.label.visible) : HIDDEN;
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

    // a label is drawn while its owner and the label itself are shown
    const flightLabelShown = (flight: IFlightTrack) => flight.visible !== false && FlightUtil.labelOf(flight).visible;
    const circleLabelsShown = (circle: IGreatCircle) => circle.visible && circle.labelsVisible;
    const eclipseLabelShown = (eclipse: IEclipseItem) => eclipse.visible && eclipse.label.visible;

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

            <SectionRow
                title="flights"
                count={String(flights.length)}
                hint="drop a FlightAware .kml above"
                options={flights.map(f => ({ value: f.id, label: `${toVisibilityPrefix(f.visible !== false, FlightUtil.labelOf(f).visible)} ${FlightUtil.toLabelText(f)} ${f.route ?? ''}`.trim() }))}
                value={flightId}
                onChange={setFlightId}
                tooltip="the flights dropped above, choose one to edit it"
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
                        <input type="checkbox" style={{ ...CHECKBOX_STYLE, flexShrink: 0 }} checked={flight.visible !== false} title="show the route, the marker and the label" onChange={e => changeFlight(flight, { visible: e.target.checked })} />
                        <span style={{ fontWeight: 'bold' }}>{flight.name}</span>
                        <span style={{ opacity: 0.6, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{flight.route}</span>
                        <span style={{ marginLeft: 'auto', flexShrink: 0, display: 'inline-flex' }}>
                            <RouteSymbolSwatch
                                title={flight.name}
                                color={flight.color}
                                onColorChange={color => changeFlight(flight, { color })}
                                override={flight.routeSymbol}
                                onChange={routeSymbol => changeFlight(flight, { routeSymbol })}
                            />
                        </span>
                        <button
                            style={ICON_BUTTON_STYLE}
                            title={`remove ${flight.fileName} and its keyframes`}
                            onClick={() => onChange(flights.filter(f => f.id !== flight.id))}
                        >✕</button>
                    </div>
                    <div style={ROW_STYLE}><span style={styleLabelStyle}>dep</span><span>{formatInstant(flight.start)}</span></div>
                    <div style={ROW_STYLE}><span style={styleLabelStyle}>arr</span><span>{formatInstant(flight.end)}</span><span style={{ opacity: 0.6, marginLeft: 'auto' }}>{formatDuration(flight.end - flight.start)}</span></div>
                    {(() => {
                        const label = FlightUtil.labelOf(flight);
                        return (
                            <div style={ROW_STYLE}>
                                <span style={styleLabelStyle}>label</span>
                                <NumberField
                                    min={0}
                                    step={10}
                                    value={label.length}
                                    disabled={!flightLabelShown(flight)}
                                    title="length of the leader line, which points away from the surface, in pixels of the exported frame (shorter when seen from above)"
                                    onChange={value => changeLabel(flight, { length: value })}
                                />
                                <span style={{ opacity: 0.6 }}>px</span>
                                <LabelSymbolSwatches
                                    title={flight.name}
                                    kind="flight"
                                    owner="flight"
                                    ownerColor={flight.color}
                                    override={label.labelSymbol}
                                    onChange={labelSymbol => changeLabel(flight, { labelSymbol })}
                                    shown={{ checked: label.visible, onChange: visible => changeLabel(flight, { visible }) }}
                                />
                            </div>
                        );
                    })()}
                </div>
            ))}

            {/* geojson layers */}
            <SectionRow
                title="geodata"
                count={`${geoJsonLayers.filter(l => l.visible).length} shown`}
                hint="drop a .geojson above"
                options={geoJsonLayers.map(l => ({ value: l.id, label: `${toVisibilityPrefix(l.visible)} ${l.fileName}` }))}
                value={layerId}
                onChange={setLayerId}
                tooltip="the layers that come with the app and those dropped above, listed as drawn (a layer higher in the list over those below it), choose one to edit it"
            />

            {!geoJsonLayersStored ? (
                <div style={{ color: WARNING_COLOR }}>browser storage full, layers will be lost on reload</div>
            ) : null}

            {geoJsonLayers.filter(l => l.id === layerId).map(layer => (
                <GeoJsonLayerItem
                    key={layer.id}
                    layer={layer}
                    onChange={change => changeGeoJsonLayer(layer.id, change)}
                    onRemove={() => onGeoJsonLayersChange(geoJsonLayers.filter(l => l.id !== layer.id))}
                />
            ))}

            {/* labels on the ground */}
            <SectionRow
                title="labels"
                count={String(labels.length)}
                hint="+ then click on the globe"
                status={picking === 'label' ? 'click on the globe' : undefined}
                options={labels.map(l => ({ value: l.id, label: `${toVisibilityPrefix(l.visible)} ${l.text || GroundLabelUtil.formatCoordinates(l.lon, l.lat)}` }))}
                value={labelId}
                onChange={setLabelId}
                tooltip="the labels placed on the globe, choose one to edit it"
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
                        <LabelSymbolSwatches
                            title={label.text || 'label'}
                            kind="ground"
                            override={label.labelSymbol}
                            onChange={labelSymbol => changeGroundLabel(label.id, { labelSymbol })}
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
                options={greatCircles.map(c => ({ value: c.id, label: `${toVisibilityPrefix(c.visible, c.labelsVisible)} ${c.from.text} – ${c.to.text}` }))}
                value={circleId}
                onChange={setCircleId}
                tooltip="the great circles placed on the globe, choose one to edit it"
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
                        <input type="checkbox" style={{ ...CHECKBOX_STYLE, flexShrink: 0 }} checked={circle.visible} title="show the great circle and its labels" onChange={e => changeGreatCircle(circle.id, { visible: e.target.checked })} />
                        <span style={{ fontWeight: 'bold', whiteSpace: 'nowrap' }} title="distance between the ends, the short way">{Math.round(GreatCircleUtil.toDistanceKm(circle.from, circle.to)).toLocaleString('en-US')} km</span>
                        <span style={{ opacity: 0.6, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>{circle.from.text} – {circle.to.text}</span>
                        <span style={{ marginLeft: 'auto', flexShrink: 0, display: 'inline-flex' }}>
                            <RouteSymbolSwatch
                                title={`${circle.from.text} – ${circle.to.text}`}
                                color={circle.color}
                                onColorChange={color => changeGreatCircle(circle.id, { color })}
                                override={circle.routeSymbol}
                                onChange={routeSymbol => changeGreatCircle(circle.id, { routeSymbol })}
                            />
                        </span>
                        <button
                            style={ICON_BUTTON_STYLE}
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
                            disabled={!circleLabelsShown(circle)}
                            title="length of the leader lines, which point away from the surface, in pixels of the exported frame (shorter when seen from above)"
                            onChange={value => changeGreatCircle(circle.id, { length: value })}
                        />
                        <span style={{ opacity: 0.6 }}>px</span>
                        <LabelSymbolSwatches
                            title={`${circle.from.text} – ${circle.to.text}`}
                            kind="circle"
                            owner="circle"
                            ownerColor={circle.color}
                            override={circle.labelSymbol}
                            onChange={labelSymbol => changeGreatCircle(circle.id, { labelSymbol })}
                            shown={{ checked: circle.labelsVisible, onChange: labelsVisible => changeGreatCircle(circle.id, { labelsVisible }) }}
                        />
                    </div>
                </div>
            ))}

            {/* solar and lunar eclipses, all listed, hidden until shown */}
            <SectionRow
                title="eclipses"
                count={`${eclipses.filter(e => e.visible).length} shown`}
                options={eclipseOptions.map(e => ({ value: toEclipseKey(e), label: `${eclipsePrefix(e)} ${formatInstant(e.peak).substring(0, 10)} ${EclipseUtil.toLabel(e)}` }))}
                value={selectedEclipse ? eclipseKey : ''}
                onChange={setEclipseKey}
                tooltip={`total and annular solar eclipses (with a path on the ground) and lunar eclipses from ${ECLIPSE_LIST_YEARS_BACK} years ago to ${ECLIPSE_LIST_YEARS_AHEAD} years ahead, and those changed before, choose one to show or edit it`}
            />

            {!eclipsesStored ? (
                <div style={{ color: WARNING_COLOR }}>browser storage full, eclipses will be lost on reload</div>
            ) : null}

            {(selectedEclipse ? [selectedEclipse] : []).map(eclipse => (
                <div key={eclipse.id} style={ITEM_STYLE} data-select="eclipse">
                    <div style={ROW_STYLE}>
                        {eclipse.body === 'solar' ? (
                            <input
                                type="checkbox"
                                style={{ ...CHECKBOX_STYLE, flexShrink: 0 }}
                                checked={eclipse.visible}
                                title="show the center line, the limits, the shadows and the label"
                                onChange={e => changeEclipse(eclipse.id, { visible: e.target.checked })}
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
                        <span style={{ marginLeft: 'auto', flexShrink: 0, display: 'inline-flex' }}>
                            <RouteSymbolSwatch
                                title={EclipseUtil.toLabel(eclipse)}
                                color={EclipseUtil.colorOf(eclipse)}
                                onColorChange={color => changeEclipse(eclipse.id, { color })}
                                override={eclipse.routeSymbol}
                                onChange={routeSymbol => changeEclipse(eclipse.id, { routeSymbol })}
                            />
                        </span>
                        <button style={BUTTON_STYLE} disabled={renderActive} title="set the instant to the greatest eclipse" onClick={() => onApply({ instant: eclipse.peak })}>go</button>
                        <button
                            style={ICON_BUTTON_STYLE}
                            disabled={!eclipses.some(e => e.id === eclipse.id)}
                            title="set this eclipse back to its defaults (hidden) and remove its keyframes"
                            onClick={() => onEclipsesChange(eclipses.filter(e => e.id !== eclipse.id))}
                        >↻</button>
                    </div>
                    {eclipse.body === 'solar' ? (
                        <div style={ROW_STYLE}>
                            <span style={styleLabelStyle}>label</span>
                            <NumberField
                                min={0}
                                max={100}
                                step={1}
                                value={eclipse.label.position}
                                disabled={!eclipseLabelShown(eclipse)}
                                title="where the leader line attaches, in percent of the center line's length"
                                onChange={value => changeEclipse(eclipse.id, { label: { ...eclipse.label, position: value } })}
                            />
                            <span style={{ opacity: 0.6 }}>%</span>
                            <NumberField
                                min={0}
                                step={10}
                                value={eclipse.label.length}
                                disabled={!eclipseLabelShown(eclipse)}
                                title="length of the leader line, which points away from the surface, in pixels of the exported frame (shorter when seen from above)"
                                onChange={value => changeEclipse(eclipse.id, { label: { ...eclipse.label, length: value } })}
                            />
                            <span style={{ opacity: 0.6 }}>px</span>
                            <LabelSymbolSwatches
                                title={EclipseUtil.toLabel(eclipse)}
                                kind="eclipse"
                                owner="eclipse"
                                ownerColor={EclipseUtil.colorOf(eclipse)}
                                override={eclipse.label.labelSymbol}
                                onChange={labelSymbol => changeEclipse(eclipse.id, { label: { ...eclipse.label, labelSymbol } })}
                                shown={{ checked: eclipse.label.visible, onChange: visible => changeEclipse(eclipse.id, { label: { ...eclipse.label, visible } }) }}
                            />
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

            {/* the wind's ranges, the dropdown is the section's title until a range is chosen, then its style shows below */}
            {windRanges.length > 0 ? (
                <SectionRow
                    title="wind"
                    count={String(windRanges.length)}
                    options={windRanges.map(range => ({ value: range.key, label: `${formatInstant(range.start).substring(0, 16)} – ${formatInstant(range.end)} (${range.steps} ${range.steps === 1 ? 'step' : 'steps'})` }))}
                    value={windRange ? windKey : ''}
                    onChange={setWindKey}
                    tooltip="the time ranges wind was fetched for at the level below (npm run fetch:wind), choose one to set how its particles look"
                >
                    <button
                        style={BUTTON_STYLE}
                        disabled={!windRange || renderActive}
                        title={windRange ? 'set the instant to the start of the range' : 'choose a range in the list first'}
                        onClick={() => windRange && onApply({ instant: windRange.start })}
                    >go</button>
                </SectionRow>
            ) : null}

            {/* the levels, where more than one was fetched (npm run fetch:wind -- ... --level 850), each shown or not, its ranges styled on their own */}
            {windLevels.length > 1 && windLevel ? (
                <div style={ROW_STYLE}>
                    <span style={styleLabelStyle}>level</span>
                    <select
                        style={{ ...GROW_INPUT_STYLE, minWidth: 0 }}
                        value={windLevelKeyShown}
                        title="the level of the wind whose ranges are listed above, each level is shown and styled on its own"
                        onChange={e => {
                            // the range chosen stays chosen, as the range of the new level that overlaps it
                            const level = windLevels.find(index => String(index.level) === e.target.value);
                            setWindLevelKey(e.target.value);
                            setWindKey(WindUtil.toOverlappingRange(WindUtil.toRanges(level), windRange)?.key ?? '');
                        }}
                    >
                        {windLevels.map(index => <option key={index.level} value={String(index.level)}>{`${WindUtil.isShown(windSettings, index) ? '☑' : '☐'} ${WindUtil.toLevelLabel(index.level)}`}</option>)}
                    </select>
                    <label style={{ ...ROW_STYLE, gap: '4px', cursor: 'pointer', flexShrink: 0 }} title="show the particles of this level (while the wind is shown, see display)">
                        <input type="checkbox" style={CHECKBOX_STYLE} checked={WindUtil.isShown(windSettings, windLevel)} onChange={e => changeWindShown(e.target.checked)} />
                        <span style={{ opacity: 0.6 }}>shown</span>
                    </label>
                </div>
            ) : null}

            {windRange ? (
                <div style={ITEM_STYLE}>
                    <div style={ROW_STYLE}>
                        <span style={styleLabelStyle}>opacity</span>
                        <NumberField
                            min={0}
                            max={100}
                            step={5}
                            value={Math.round(windStyle.opacity * 100)}
                            title="opacity of the particles and their trails"
                            onChange={value => changeWindStyle({ opacity: value / 100 })}
                        />
                        <span style={{ opacity: 0.6 }}>%</span>
                        <span style={{ ...styleLabelStyle, marginLeft: '8px' }}>advance</span>
                        <NumberField
                            min={WindUtil.ADVANCE_MIN * 100}
                            max={WindUtil.ADVANCE_MAX * 100}
                            step={10}
                            value={Math.round(windStyle.advance * 100)}
                            title="how far the particles move per step, 100 % as by default; more gives longer trails and faster motion in videos"
                            onChange={value => changeWindStyle({ advance: value / 100 })}
                        />
                        <span style={{ opacity: 0.6 }}>%</span>
                    </div>
                    <div style={ROW_STYLE}>
                        <span style={styleLabelStyle}>color</span>
                        <input
                            type="color"
                            style={COLOR_INPUT_STYLE}
                            title={windStyle.color === undefined ? 'color of the particles, now chosen by the base (dark on bright, white on dark)' : 'color of the particles'}
                            aria-label="wind color"
                            value={`#${(windStyle.color ?? windAutoColor).toString(16).padStart(6, '0')}`}
                            onChange={e => changeWindStyle({ color: parseInt(e.target.value.substring(1), 16) })}
                        />
                        {/* the level's default color unless the range sets its own (see WindUtil.DEFAULT_STYLE, FURTHER_STYLE) */}
                        {windRange && windStyles[WindUtil.toStyleKey(windRange, windStyles)]?.color !== undefined ? (
                            <button style={ICON_BUTTON_STYLE} title="back to the default color of the level" onClick={() => changeWindStyle({ color: undefined })}>↻</button>
                        ) : <span style={{ opacity: 0.6 }}>{windStyle.color === undefined ? 'by the base' : 'default'}</span>}
                    </div>
                    <div style={ROW_STYLE}>
                        <span style={styleLabelStyle}>count</span>
                        <Slider
                            size="small"
                            sx={{ ...SLIDER_SX, flexGrow: 1, margin: '0 6px' }}
                            min={WindUtil.PARTICLES_MIN}
                            max={WindUtil.PARTICLES_MAX}
                            step={WindUtil.PARTICLES_MIN}
                            value={windStyle.particles}
                            title="the number of particles"
                            onChange={(_e, value) => changeWindStyle({ particles: value as number })}
                        />
                        <span style={{ opacity: 0.6, minWidth: '36px', textAlign: 'right' }}>{Math.round(windStyle.particles / 1024)}k</span>
                    </div>
                </div>
            ) : null}

            {!windSettingsStored ? (
                <div style={{ color: WARNING_COLOR }}>browser storage full, wind styles will be lost on reload</div>
            ) : null}

        </div>
    );

}

export default FeaturePanelComponent;

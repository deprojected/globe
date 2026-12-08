import { ChangeEvent, DragEvent, useEffect, useMemo, useRef, useState } from "react";
import { FlightUtil } from "../utils/FlightUtil";
import { KmlUtil } from "../utils/KmlUtil";
import { GeoJsonLayerUtil } from "../utils/GeoJsonLayerUtil";
import { IGeoJsonLayer, TColorScheme } from "./types/IGeoJsonLayer";
import { SampleFlightUtil } from "../utils/SampleFlightUtil";
import { IFlightLabel, IFlightTrack } from "./types/IFlightTrack";
import { IGroundLabel } from "./types/IGroundLabel";
import { GroundLabelUtil } from "../utils/GroundLabelUtil";
import { GreatCircleUtil } from "../utils/GreatCircleUtil";
import { IGreatCircle, IGreatCircleEnd, TPickMode } from "./types/IGreatCircle";
import { usePanelCollapsed } from "../utils/usePanelCollapsed";
import { COLLAPSED_PANEL_STYLE } from "./collapsedPanelStyle";
import { FONT_FAMILY } from "../utils/FontUtil";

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
     * true while a keyframe sequence renders, no labels or great circles can be placed then
     */
    renderActive: boolean;
}

const panelStyle: React.CSSProperties = {
    position: 'absolute',
    bottom: '12px',
    left: '12px',
    width: '300px',
    maxHeight: 'calc(50% - 24px)',
    overflowY: 'auto',
    padding: '8px 10px',
    backgroundColor: 'rgba(30, 30, 28, 0.85)',
    border: '1px solid rgba(255, 255, 255, 0.15)',
    borderRadius: '4px',
    color: '#e6e6e6',
    fontFamily: FONT_FAMILY,
    fontSize: '11px',
    lineHeight: '17px',
    userSelect: 'none',
    boxSizing: 'border-box',
};
const rowStyle: React.CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    minHeight: '22px',
};
const buttonStyle: React.CSSProperties = {
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    border: '1px solid rgba(255, 255, 255, 0.2)',
    borderRadius: '2px',
    color: '#e6e6e6',
    fontFamily: 'inherit',
    fontSize: '11px',
    padding: '1px 6px',
    cursor: 'pointer',
};
const numberInputStyle: React.CSSProperties = {
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    border: '1px solid rgba(255, 255, 255, 0.2)',
    borderRadius: '2px',
    color: '#e6e6e6',
    fontFamily: 'inherit',
    fontSize: '11px',
    padding: '1px 4px',
    colorScheme: 'dark',
    width: '42px',
    boxSizing: 'border-box',
};
const sectionTitleStyle: React.CSSProperties = {
    borderTop: '1px solid rgba(255, 255, 255, 0.3)',
    marginTop: '8px',
    paddingTop: '4px',
};
const textInputStyle: React.CSSProperties = {
    ...numberInputStyle,
    width: 'auto',
    flexGrow: 1,
    minWidth: 0,
};
const labelStyle: React.CSSProperties = {
    opacity: 0.6,
    width: '24px',
    flexShrink: 0,
};

const formatInstant = (instant: number): string => {
    return new Date(instant).toISOString().substring(0, 16).replace('T', ' ') + ' UTC';
};

const formatDuration = (millis: number): string => {
    const minutes = Math.round(millis / 60000);
    return `${Math.floor(minutes / 60)}h ${(minutes % 60).toString().padStart(2, '0')}m`;
};

const toCssColor = (color: number): string => `#${color.toString(16).padStart(6, '0')}`;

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
            style={numberInputStyle}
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

const colorInputStyle: React.CSSProperties = {
    width: '18px',
    height: '14px',
    padding: 0,
    border: '1px solid rgba(255, 255, 255, 0.3)',
    borderRadius: '2px',
    backgroundColor: 'transparent',
    cursor: 'pointer',
    flexShrink: 0,
};
const selectStyle: React.CSSProperties = {
    ...numberInputStyle,
    width: 'auto',
    flexGrow: 1,
    minWidth: 0,
};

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
        <div style={{ borderTop: '1px solid rgba(255, 255, 255, 0.15)', marginTop: '4px', paddingTop: '4px' }}>

            <div style={rowStyle}>
                <input
                    type="checkbox"
                    style={{ accentColor: '#e6c84a', margin: 0, cursor: 'pointer' }}
                    checked={layer.visible}
                    title="show the layer"
                    onChange={e => onChange({ visible: e.target.checked })}
                />
                <span style={{ fontWeight: 'bold', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={layer.fileName}>{layer.fileName}</span>
                {layer.builtIn ? (
                    // built-in layers can not be removed, only hidden and set back to their default style
                    <button style={{ ...buttonStyle, marginLeft: 'auto' }} title={`the default style of ${layer.fileName} again`} onClick={() => onChange(GeoJsonLayerUtil.builtInStyle(layer.builtIn!))}>reset</button>
                ) : (
                    <button style={{ ...buttonStyle, marginLeft: 'auto' }} title={`remove ${layer.fileName}`} onClick={onRemove}>✕</button>
                )}
            </div>
            <div style={{ ...rowStyle, opacity: 0.6 }}>{summary}</div>

            <div style={rowStyle}>
                <span style={{ opacity: 0.6, width: '36px', flexShrink: 0 }}>color</span>
                <select
                    style={selectStyle}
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
                        style={{ ...selectStyle, flexGrow: 0 }}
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
                    <input type="color" style={colorInputStyle} value={toCssColor(layer.color)} title="color" onChange={e => onChange({ color: fromCssColor(e.target.value) })} />
                )}
            </div>

            {layer.field ? (
                <div style={{ margin: '2px 0 2px 8px' }}>
                    {GeoJsonLayerUtil.isContinuous(layer.scheme) ? (
                        <>
                            <div style={rowStyle}>
                                <div style={{ flexGrow: 1, height: '10px', borderRadius: '2px', border: '1px solid rgba(255, 255, 255, 0.3)', background: GeoJsonLayerUtil.toCssGradient(layer.scheme, layer.reversed) }} />
                                <label style={{ ...rowStyle, gap: '4px', cursor: 'pointer' }} title="run the ramp the other way">
                                    <input
                                        type="checkbox"
                                        style={{ accentColor: '#e6c84a', margin: 0, cursor: 'pointer' }}
                                        checked={layer.reversed}
                                        onChange={e => onChange({ reversed: e.target.checked })}
                                    />
                                    <span style={{ opacity: 0.6 }}>reverse</span>
                                </label>
                            </div>
                            <div style={{ ...rowStyle, minHeight: '14px', lineHeight: '14px', opacity: 0.6 }}>
                                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{rampEnds[0]}</span>
                                <span style={{ marginLeft: 'auto', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{rampEnds[1]}</span>
                                <span style={{ width: '62px', flexShrink: 0 }} />
                            </div>
                            {cyclic && range ? (
                                <div style={rowStyle}>
                                    <span style={{ opacity: 0.6 }} title="the values one full turn of the ramp covers, values this far apart get the same color (i.e. 24 for time zones in hours, 360 for directions in degrees); empty for the field's range">period</span>
                                    <NumberField
                                        min={0}
                                        step={1}
                                        value={layer.period ?? Number(period.toPrecision(6))}
                                        onChange={value => onChange({ period: value > 0 ? value : undefined })}
                                    />
                                    {layer.period !== undefined ? (
                                        <button style={buttonStyle} title="one turn over the field's range again" onClick={() => onChange({ period: undefined })}>range</button>
                                    ) : <span style={{ opacity: 0.6 }}>(range)</span>}
                                </div>
                            ) : null}
                        </>
                    ) : null}
                    {shownValues.map(value => (
                        <div key={value.key} style={{ ...rowStyle, minHeight: '18px' }}>
                            <input
                                type="color"
                                style={colorInputStyle}
                                value={toCssColor(value.color)}
                                title={`color of ${value.label}`}
                                onChange={e => onChange({ overrides: { ...layer.overrides, [value.key]: fromCssColor(e.target.value) } })}
                            />
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontStyle: value.key === '' ? 'italic' : undefined }} title={value.label}>{value.label}</span>
                            <span style={{ opacity: 0.6, marginLeft: 'auto' }}>{value.count}</span>
                        </div>
                    ))}
                    <div style={{ ...rowStyle, minHeight: '18px' }}>
                        {values.length > LEGEND_ROWS_COLLAPSED ? (
                            <button style={buttonStyle} onClick={() => setLegendExpanded(expanded => !expanded)}>
                                {legendExpanded ? 'show less' : `show all ${values.length} values`}
                            </button>
                        ) : null}
                        {legendExpanded && values.length > LEGEND_ROWS_MAX ? <span style={{ opacity: 0.6 }}>first {LEGEND_ROWS_MAX} shown</span> : null}
                        {Object.keys(layer.overrides).length > 0 ? (
                            <button style={{ ...buttonStyle, marginLeft: 'auto' }} title="colors from the scheme again" onClick={() => onChange({ overrides: {} })}>reset colors</button>
                        ) : null}
                    </div>
                </div>
            ) : null}

            <div style={rowStyle}>
                <span style={{ opacity: 0.6, width: '36px', flexShrink: 0 }}>label</span>
                <select
                    style={selectStyle}
                    value={layer.labelField ?? ''}
                    title={'the field that names a feature when "add label" is clicked on it, none to leave the layer out (layers are searched top down, the first feature within a few pixels gives the label)'}
                    onChange={e => onChange({ labelField: e.target.value || undefined })}
                >
                    <option value="">none</option>
                    {/* a built-in layer's field is listed before its features are loaded */}
                    {(layer.labelField && !fields.includes(layer.labelField) ? [layer.labelField, ...fields] : fields).map(field => <option key={field} value={field}>{field}</option>)}
                </select>
            </div>

            <div style={rowStyle}>
                {hasPolygons ? (
                    <>
                        <span style={{ opacity: 0.6 }} title="opacity of polygon fills">fill</span>
                        <NumberField min={0} max={100} step={5} value={Math.round(layer.fillOpacity * 100)} onChange={value => onChange({ fillOpacity: value / 100 })} />
                        <span style={{ opacity: 0.6 }}>%</span>
                    </>
                ) : null}
                <span style={{ opacity: 0.6 }} title="opacity of lines, polygon outlines and points">line</span>
                <NumberField min={0} max={100} step={5} value={Math.round(layer.lineOpacity * 100)} onChange={value => onChange({ lineOpacity: value / 100 })} />
                <span style={{ opacity: 0.6 }}>%</span>
                <label style={{ ...rowStyle, gap: '4px', cursor: 'pointer', marginLeft: 'auto' }} title="darken on the night side of the globe">
                    <input
                        type="checkbox"
                        style={{ accentColor: '#e6c84a', margin: 0, cursor: 'pointer' }}
                        checked={layer.nightDim}
                        onChange={e => onChange({ nightDim: e.target.checked })}
                    />
                    <span style={{ opacity: 0.6 }}>night</span>
                </label>
            </div>
            <div style={rowStyle}>
                {hasLines ? (
                    <>
                        <span style={{ opacity: 0.6 }} title="width of lines and polygon outlines in pixels">width</span>
                        <NumberField min={0.5} max={20} step={0.5} value={layer.lineWidth} onChange={value => onChange({ lineWidth: value })} />
                    </>
                ) : null}
                {hasPoints ? (
                    <>
                        <span style={{ opacity: 0.6 }} title="diameter of points in pixels">point</span>
                        <NumberField min={1} max={50} step={1} value={layer.pointSize} onChange={value => onChange({ pointSize: value })} />
                    </>
                ) : null}
                <span style={{ opacity: 0.6 }}>px</span>
            </div>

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

    const { flights, onChange, stored = true, geoJsonLayers, onGeoJsonLayersChange, geoJsonLayersStored = true, labels, onLabelsChange, labelsStored = true, picking, onPickingChange, focusLabelId, onLabelFocused, greatCircles, onGreatCirclesChange, greatCirclesStored = true, renderActive } = props;

    const [dragOver, setDragOver] = useState<boolean>(false);
    const [errors, setErrors] = useState<string[]>([]);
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

        setErrors(failed);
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

    const sampleLoaded = SampleFlightUtil.isLoaded(flights);
    const addSample = () => {
        setErrors([]);
        onChange(SampleFlightUtil.addTo(flights));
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
                <button style={buttonStyle} onClick={() => setCollapsed(false)}>features ({flights.length + geoJsonLayers.length + labels.length + greatCircles.length}) ▴</button>
            </div>
        );
    }

    return (
        <div style={{ ...panelStyle, zIndex }}>

            <div style={{ ...rowStyle, justifyContent: 'space-between' }}>
                <span>features</span>
                <button style={buttonStyle} onClick={() => setCollapsed(true)} title="collapse">▾</button>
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
                    border: `1px dashed ${dragOver ? '#e6c84a' : 'rgba(255, 255, 255, 0.3)'}`,
                    borderRadius: '2px',
                    backgroundColor: dragOver ? 'rgba(230, 200, 74, 0.12)' : 'transparent',
                    color: dragOver ? '#e6c84a' : 'rgba(230, 230, 230, 0.6)',
                    cursor: 'pointer',
                }}
            >
                drop FlightAware .kml or .geojson (up to {GeoJsonLayerUtil.formatBytes(GeoJsonLayerUtil.MAX_FILE_BYTES)}) here or click to choose
                <input ref={fileInputRef} type="file" accept=".kml,.geojson,.json" multiple style={{ display: 'none' }} onChange={handleFileInput} />
            </div>

            {errors.map(error => (
                <div key={error} style={{ color: '#e6744a', wordBreak: 'break-word' }}>{error}</div>
            ))}

            <div style={{ ...rowStyle, ...sectionTitleStyle }}><span style={{ opacity: 0.6 }}>flights</span></div>

            {!sampleLoaded ? (
                <div style={{ ...rowStyle, justifyContent: 'space-between' }}>
                    <span style={{ opacity: 0.6 }}>no kml file at hand?</span>
                    <button style={buttonStyle} onClick={addSample} title={`a generated flight ${SampleFlightUtil.ROUTE}, not recorded data`}>load sample flight</button>
                </div>
            ) : null}

            {!stored ? (
                <div style={{ color: '#e6744a' }}>browser storage full, flights will be lost on reload</div>
            ) : null}

            {flights.map(flight => (
                <div key={flight.id} style={{ borderTop: '1px solid rgba(255, 255, 255, 0.15)', marginTop: '4px', paddingTop: '4px' }}>
                    <div style={rowStyle}>
                        <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: toCssColor(flight.color), flexShrink: 0 }} />
                        <span style={{ fontWeight: 'bold' }}>{flight.name}</span>
                        <span style={{ opacity: 0.6, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{flight.route}</span>
                        <button
                            style={{ ...buttonStyle, marginLeft: 'auto' }}
                            title={`remove ${flight.fileName} and its keyframes`}
                            onClick={() => onChange(flights.filter(f => f.id !== flight.id))}
                        >✕</button>
                    </div>
                    <div style={rowStyle}><span style={labelStyle}>dep</span><span>{formatInstant(flight.start)}</span></div>
                    <div style={rowStyle}><span style={labelStyle}>arr</span><span>{formatInstant(flight.end)}</span><span style={{ opacity: 0.6, marginLeft: 'auto' }}>{formatDuration(flight.end - flight.start)}</span></div>
                    {(() => {
                        const label = FlightUtil.labelOf(flight, flights);
                        return (
                            <div style={rowStyle}>
                                <label style={{ ...rowStyle, gap: '4px', cursor: 'pointer' }} title={`show the label (${FlightUtil.toLabelText(flight)})`}>
                                    <input
                                        type="checkbox"
                                        style={{ accentColor: '#e6c84a', margin: 0, cursor: 'pointer' }}
                                        checked={label.visible}
                                        onChange={e => changeLabel(flight, { visible: e.target.checked })}
                                    />
                                    <span style={{ opacity: 0.6 }}>label</span>
                                </label>
                                <span style={{ opacity: 0.6, marginLeft: 'auto' }} title="where the leader line attaches, in percent of the route's length">at</span>
                                <NumberField
                                    min={0}
                                    max={100}
                                    step={1}
                                    value={label.position}
                                    disabled={!label.visible}
                                    onChange={value => changeLabel(flight, { position: value })}
                                />
                                <span style={{ opacity: 0.6 }}>%</span>
                                <span style={{ opacity: 0.6 }} title="length of the leader line, which points away from the surface, in pixels of the exported frame (shorter when seen from above)">len</span>
                                <NumberField
                                    min={0}
                                    step={10}
                                    value={label.length}
                                    disabled={!label.visible}
                                    onChange={value => changeLabel(flight, { length: value })}
                                />
                            </div>
                        );
                    })()}
                </div>
            ))}

            {/* geojson layers */}
            <div style={{ ...rowStyle, ...sectionTitleStyle }}>
                <span style={{ opacity: 0.6 }}>layers</span>
                {geoJsonLayers.every(l => l.builtIn) ? <span style={{ opacity: 0.6, marginLeft: 'auto' }}>drop a .geojson above</span> : null}
            </div>

            {!geoJsonLayersStored ? (
                <div style={{ color: '#e6744a' }}>browser storage full, layers will be lost on reload</div>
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
            <div style={{ ...rowStyle, ...sectionTitleStyle }}>
                <span style={{ opacity: 0.6 }}>labels</span>
                {picking === 'label' ? (
                    <>
                        <span style={{ color: '#e6c84a', marginLeft: 'auto' }}>click on the globe</span>
                        <button style={buttonStyle} title="stop placing a label [esc]" onClick={() => onPickingChange(undefined)}>cancel</button>
                    </>
                ) : (
                    <button style={{ ...buttonStyle, marginLeft: 'auto' }} disabled={renderActive} title="place a label: click this, then click on the globe" onClick={() => onPickingChange('label')}>add label</button>
                )}
            </div>

            {!labelsStored ? (
                <div style={{ color: '#e6744a' }}>browser storage full, labels will be lost on reload</div>
            ) : null}

            {labels.map(label => (
                <div key={label.id} style={{ borderTop: '1px solid rgba(255, 255, 255, 0.15)', marginTop: '4px', paddingTop: '4px' }}>
                    <div style={rowStyle}>
                        <input
                            type="text"
                            style={textInputStyle}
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
                        <button
                            style={buttonStyle}
                            title="remove this label"
                            onClick={() => onLabelsChange(labels.filter(l => l.id !== label.id))}
                        >✕</button>
                    </div>
                    <div style={rowStyle}>
                        <label style={{ ...rowStyle, gap: '4px', cursor: 'pointer' }} title="show the label">
                            <input
                                type="checkbox"
                                style={{ accentColor: '#e6c84a', margin: 0, cursor: 'pointer' }}
                                checked={label.visible}
                                onChange={e => changeGroundLabel(label.id, { visible: e.target.checked })}
                            />
                        </label>
                        <span style={{ opacity: 0.6, whiteSpace: 'nowrap' }}>{GroundLabelUtil.formatCoordinates(label.lon, label.lat)}</span>
                        <span style={{ opacity: 0.6, marginLeft: 'auto' }} title="length of the leader line, which points away from the surface, in pixels of the exported frame (shorter when seen from above)">len</span>
                        <NumberField
                            min={0}
                            step={10}
                            value={label.length}
                            disabled={!label.visible}
                            onChange={value => changeGroundLabel(label.id, { length: value })}
                        />
                    </div>
                </div>
            ))}

            {/* great circles */}
            <div style={{ ...rowStyle, ...sectionTitleStyle }}>
                <span style={{ opacity: 0.6 }}>great circles</span>
                {picking === 'circleFrom' || picking === 'circleTo' ? (
                    <>
                        <span style={{ color: '#e6c84a', marginLeft: 'auto' }}>click the {picking === 'circleFrom' ? 'start' : 'end'}</span>
                        <button style={buttonStyle} title="stop placing a great circle [esc]" onClick={() => onPickingChange(undefined)}>cancel</button>
                    </>
                ) : (
                    <button style={{ ...buttonStyle, marginLeft: 'auto' }} disabled={renderActive} title="place a great circle: click this, then click its start and its end on the globe" onClick={() => onPickingChange('circleFrom')}>add great circle</button>
                )}
            </div>

            {!greatCirclesStored ? (
                <div style={{ color: '#e6744a' }}>browser storage full, great circles will be lost on reload</div>
            ) : null}

            {greatCircles.map(circle => (
                <div key={circle.id} style={{ borderTop: '1px solid rgba(255, 255, 255, 0.15)', marginTop: '4px', paddingTop: '4px' }}>
                    {(['from', 'to'] as const).map(end => (
                        <div key={end} style={rowStyle}>
                            <span style={labelStyle}>{end}</span>
                            <input
                                type="text"
                                style={textInputStyle}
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
                            {end === 'from' ? (
                                <button
                                    style={buttonStyle}
                                    title="remove this great circle"
                                    onClick={() => onGreatCirclesChange(greatCircles.filter(c => c.id !== circle.id))}
                                >✕</button>
                            ) : (
                                <span style={{ width: '22px', flexShrink: 0 }} />
                            )}
                        </div>
                    ))}
                    <div style={rowStyle}>
                        <label style={{ ...rowStyle, gap: '4px', cursor: 'pointer' }} title="show the great circle">
                            <input
                                type="checkbox"
                                style={{ accentColor: '#e6c84a', margin: 0, cursor: 'pointer' }}
                                checked={circle.visible}
                                onChange={e => changeGreatCircle(circle.id, { visible: e.target.checked })}
                            />
                        </label>
                        <input type="color" style={colorInputStyle} value={toCssColor(circle.color)} title="color" onChange={e => changeGreatCircle(circle.id, { color: fromCssColor(e.target.value) })} />
                        <span style={{ opacity: 0.6, whiteSpace: 'nowrap' }} title="distance between the ends, the short way">{Math.round(GreatCircleUtil.toDistanceKm(circle.from, circle.to)).toLocaleString('en-US')} km</span>
                        <label style={{ ...rowStyle, gap: '4px', cursor: 'pointer', marginLeft: 'auto' }} title="show the labels at both ends">
                            <input
                                type="checkbox"
                                style={{ accentColor: '#e6c84a', margin: 0, cursor: 'pointer' }}
                                checked={circle.labelsVisible}
                                disabled={!circle.visible}
                                onChange={e => changeGreatCircle(circle.id, { labelsVisible: e.target.checked })}
                            />
                            <span style={{ opacity: 0.6 }}>labels</span>
                        </label>
                        <span style={{ opacity: 0.6 }} title="length of the leader lines, which point away from the surface, in pixels of the exported frame (shorter when seen from above)">len</span>
                        <NumberField
                            min={0}
                            step={10}
                            value={circle.length}
                            disabled={!circle.visible || !circle.labelsVisible}
                            onChange={value => changeGreatCircle(circle.id, { length: value })}
                        />
                    </div>
                </div>
            ))}

        </div>
    );

}

export default FeaturePanelComponent;

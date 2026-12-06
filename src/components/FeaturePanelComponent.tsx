import { ChangeEvent, DragEvent, useEffect, useRef, useState } from "react";
import { FlightUtil } from "../utils/FlightUtil";
import { KmlUtil } from "../utils/KmlUtil";
import { SampleFlightUtil } from "../utils/SampleFlightUtil";
import { IFlightLabel, IFlightTrack } from "./types/IFlightTrack";
import { IGroundLabel } from "./types/IGroundLabel";
import { GroundLabelUtil } from "../utils/GroundLabelUtil";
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
     * labels placed on the ground
     */
    labels: IGroundLabel[];
    onLabelsChange: (labels: IGroundLabel[]) => void;
    /**
     * false if the labels could not be stored (they are lost on reload)
     */
    labelsStored?: boolean;
    /**
     * true while the next click on the globe places a label
     */
    picking: boolean;
    onPickingChange: (picking: boolean) => void;
    /**
     * a label just placed, its text field is focused once
     */
    focusLabelId?: string;
    onLabelFocused: () => void;
    /**
     * true while a keyframe sequence renders, no labels can be placed then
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

/**
 * features shown on the globe: flights and labels on the ground
 * flights: drop target for FlightAware style kml files, lists the uploaded flights with takeoff and landing times, files are read in the browser, nothing is sent to a server
 * labels: placed by clicking the globe, text, leader line direction and length are edited here
 * rendered as dom (outside the webgl canvas), so it does not appear in captured frames
 *
 * @author deprojected
 * @since 05.12.2026
 */
function FeaturePanelComponent(props: IFeaturePanelProps) {

    const { flights, onChange, stored = true, labels, onLabelsChange, labelsStored = true, picking, onPickingChange, focusLabelId, onLabelFocused, renderActive } = props;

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
        const failed: string[] = [];
        for (const file of files) {
            if (!file.name.toLowerCase().endsWith('.kml')) {
                failed.push(`${file.name}: not a .kml file`);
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

    };

    /**
     * change the label settings of one flight
     */
    const changeLabel = (flight: IFlightTrack, change: Partial<IFlightLabel>) => {
        onChange(flights.map(f => f.id === flight.id ? { ...f, label: { ...f.label, ...change } } : f));
    };

    const changeGroundLabel = (id: string, change: Partial<IGroundLabel>) => {
        onLabelsChange(labels.map(l => l.id === id ? { ...l, ...change } : l));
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
                <button style={buttonStyle} onClick={() => setCollapsed(false)}>features ({flights.length + labels.length}) ▴</button>
            </div>
        );
    }

    return (
        <div style={{ ...panelStyle, zIndex }}>

            <div style={{ ...rowStyle, justifyContent: 'space-between' }}>
                <span>features</span>
                <button style={buttonStyle} onClick={() => setCollapsed(true)} title="collapse">▾</button>
            </div>

            <div style={{ ...rowStyle, opacity: 0.6 }}>flights</div>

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
                drop FlightAware .kml here or click to choose
                <input ref={fileInputRef} type="file" accept=".kml" multiple style={{ display: 'none' }} onChange={handleFileInput} />
            </div>

            {!sampleLoaded ? (
                <div style={{ ...rowStyle, justifyContent: 'space-between' }}>
                    <span style={{ opacity: 0.6 }}>no kml file at hand?</span>
                    <button style={buttonStyle} onClick={addSample} title={`a generated flight ${SampleFlightUtil.ROUTE}, not recorded data`}>load sample flight</button>
                </div>
            ) : null}

            {!stored ? (
                <div style={{ color: '#e6744a' }}>browser storage full, flights will be lost on reload</div>
            ) : null}

            {errors.map(error => (
                <div key={error} style={{ color: '#e6744a', wordBreak: 'break-word' }}>{error}</div>
            ))}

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

            {/* labels on the ground */}
            <div style={{ ...rowStyle, ...sectionTitleStyle }}>
                <span style={{ opacity: 0.6 }}>labels</span>
                {picking ? (
                    <>
                        <span style={{ color: '#e6c84a', marginLeft: 'auto' }}>click on the globe</span>
                        <button style={buttonStyle} title="stop placing a label [esc]" onClick={() => onPickingChange(false)}>cancel</button>
                    </>
                ) : (
                    <button style={{ ...buttonStyle, marginLeft: 'auto' }} disabled={renderActive} title="place a label: click this, then click on the globe" onClick={() => onPickingChange(true)}>add label</button>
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

        </div>
    );

}

export default FeaturePanelComponent;

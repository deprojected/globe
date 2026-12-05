import { ChangeEvent, DragEvent, useEffect, useRef, useState } from "react";
import { KmlUtil } from "../utils/KmlUtil";
import { SampleFlightUtil } from "../utils/SampleFlightUtil";
import { IFlightTrack } from "./types/IFlightTrack";

/**
 * route colors, assigned to uploaded flights in turn
 */
const FLIGHT_COLORS = [0xe6c84a, 0x4ac8e6, 0xe6744a, 0x8fe64a, 0xc87ae6, 0xffffff];

/**
 * the first palette color not used by the given flights, cycling through the palette once all are in use
 */
const nextFlightColor = (flights: IFlightTrack[]): number => {
    const unused = FLIGHT_COLORS.find(color => !flights.some(f => f.color === color));
    return unused ?? FLIGHT_COLORS[flights.length % FLIGHT_COLORS.length];
};

export interface IFlightPanelProps {
    flights: IFlightTrack[];
    onChange: (flights: IFlightTrack[]) => void;
    /**
     * false if the flights could not be stored (they are lost on reload)
     */
    stored?: boolean;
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
    fontFamily: 'Consolas, "Courier New", monospace',
    fontSize: '11px',
    lineHeight: '17px',
    userSelect: 'none',
    zIndex: 10,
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

/**
 * drop target for FlightAware style kml files, lists the uploaded flights with takeoff and landing times
 * files are read in the browser, nothing is sent to a server
 * rendered as dom (outside the webgl canvas), so it does not appear in captured frames
 *
 * @author deprojected
 * @since 05.12.2026
 */
function FlightPanelComponent(props: IFlightPanelProps) {

    const { flights, onChange, stored = true } = props;

    const [dragOver, setDragOver] = useState<boolean>(false);
    const [errors, setErrors] = useState<string[]>([]);
    const [collapsed, setCollapsed] = useState<boolean>(false);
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
                const color = nextFlightColor([...flights, ...added]);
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

    const sampleLoaded = flights.some(f => f.fileName === SampleFlightUtil.FILE_NAME);
    const addSample = () => {
        setErrors([]);
        onChange([...flights, SampleFlightUtil.create(nextFlightColor(flights))].sort((a, b) => a.start - b.start));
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
            <div style={{ ...panelStyle, width: 'auto' }}>
                <button style={buttonStyle} onClick={() => setCollapsed(false)}>flights ({flights.length}) ▴</button>
            </div>
        );
    }

    return (
        <div style={panelStyle}>

            <div style={{ ...rowStyle, justifyContent: 'space-between' }}>
                <span>flights</span>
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
                </div>
            ))}

        </div>
    );

}

export default FlightPanelComponent;

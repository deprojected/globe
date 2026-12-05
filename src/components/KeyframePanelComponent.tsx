import { LinearProgress, Slider } from "@mui/material";
import { ChangeEvent, KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { IKeyframe, IKeyframeSample, IKeyframeTrack, TKeyframeMode, TVec3 } from "../utils/IKeyframe";
import { FlightUtil, TFlightCameraMode } from "../utils/FlightUtil";
import { KeyframeUtil } from "../utils/KeyframeUtil";
import { ObjectUtil } from "../utils/ObjectUtil";
import { IViewApi } from "./types/IControlsProps";
import { IFlightTrack } from "./types/IFlightTrack";
import { NotificationUtil } from "../utils/NotificationUtil";
import { ScreenshotUtil, TSequenceOutput } from "../utils/ScreenshotUtil";
import { usePanelCollapsed } from "../utils/usePanelCollapsed";
import { COLLAPSED_PANEL_STYLE } from "./collapsedPanelStyle";
import { FONT_FAMILY } from "../utils/FontUtil";

const STORAGE_KEY = 'globe.keyframes.v1';
/**
 * set once the user chose not to see the download notice before rendering again
 */
const RENDER_NOTICE_KEY = 'globe.renderNotice.v1';

const isRenderNoticeSkipped = (): boolean => {
    try {
        return window.localStorage.getItem(RENDER_NOTICE_KEY) === 'skip';
    } catch {
        return false;
    }
};

const formatMegabytes = (bytes: number): string => bytes >= 1024 * 1024 * 1024
    ? `${(bytes / 1024 / 1024 / 1024).toFixed(1)} GB`
    : `${Math.max(1, Math.round(bytes / 1024 / 1024))} MB`;
const DEFAULT_FRAMES = 120;
const PREVIEW_FPS = KeyframeUtil.FPS;
/**
 * the chosen output of rendered sequences
 */
const RENDER_OUTPUT_KEY = 'globe.renderOutput.v1';
const RAD_TO_DEG = 180 / Math.PI;
const DEG_TO_RAD = Math.PI / 180;
/**
 * keep the polar angle off the poles, where the azimuth is undefined (and orbit controls flip)
 */
const POLAR_MIN_DEG = 0.1;
const POLAR_MAX_DEG = 179.9;

interface IOrbitAngles {
    azimuth: number; // degrees, -180 .. 180
    polar: number; // degrees, 0 .. 180
}

/**
 * progress of the current (or last) keyframe render
 */
export interface IKeyframeRenderProgress {
    active: boolean;
    /**
     * frames done (equals totalFrames once complete)
     */
    frame: number;
    totalFrames: number;
    /**
     * wall clock time the render started, in milliseconds
     */
    startedAt: number;
    /**
     * why the render stopped, if it did
     */
    stopReason?: string;
    /**
     * file name prefix of the rendered frames, i.e. globe_20261205-153000
     */
    fileNamePrefix?: string;
    output?: TSequenceOutput;
    /**
     * true while the video is completed after the last frame
     */
    finishing?: boolean;
    /**
     * rate control the video encoder uses, i.e. "avc1.640028, constant quality 18"
     */
    encoder?: string;
}

export interface IKeyframePanelProps {
    /**
     * current instant and degS of the scene
     */
    instant: number;
    degS: number;
    /**
     * progress of the current or last render, undefined if nothing has been rendered yet
     */
    renderProgress?: IKeyframeRenderProgress;
    /**
     * camera access, undefined until the canvas has mounted
     */
    getViewApi: () => IViewApi | undefined;
    /**
     * apply (parts of) a state to the scene, without capturing
     */
    onApply: (state: Partial<IKeyframeSample>) => void;
    onRender: (track: IKeyframeTrack, output: TSequenceOutput) => void;
    onStop: () => void;
    /**
     * uploaded flights, keys can be generated along their routes
     */
    flights?: IFlightTrack[];
    /**
     * called with the current keys whenever they change (also once after loading them)
     */
    onKeysChange?: (keys: IKeyframe[]) => void;
}

/**
 * instant as value of a datetime-local input, interpreted as utc
 */
const toInputValue = (instant: number): string => new Date(instant).toISOString().substring(0, 16);
const fromInputValue = (value: string): number | undefined => {
    const instant = Date.parse(`${value}:00Z`);
    return Number.isFinite(instant) ? instant : undefined;
};
const formatInstant = (instant: number): string => new Date(instant).toISOString().substring(0, 16).replace('T', ' ');
const formatDuration = (ms: number): string => {
    const seconds = Math.max(0, Math.round(ms / 1000));
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return m > 0 ? `${m}m ${s.toString().padStart(2, '0')}s` : `${s}s`;
};

const isVec3 = (value: unknown): value is TVec3 => Array.isArray(value) && value.length === 3 && value.every(v => typeof v === 'number' && Number.isFinite(v));

/**
 * validate keys from storage or an imported file, invalid entries are dropped
 */
const sanitizeKeys = (value: unknown): IKeyframe[] => {
    if (!Array.isArray(value)) {
        return [];
    }
    return value.filter(k => k && Number.isFinite(k.instant) && Number.isFinite(k.degS) && isVec3(k.position) && isVec3(k.target)).map(k => ({
        id: typeof k.id === 'string' ? k.id : ObjectUtil.createId(),
        instant: k.instant,
        degS: Math.max(KeyframeUtil.DEG_S_MIN, Math.min(KeyframeUtil.DEG_S_MAX, k.degS)),
        position: k.position,
        target: k.target,
        framesToNext: Math.max(1, Math.round(Number(k.framesToNext) || DEFAULT_FRAMES)),
        mode: k.mode === 'stop' ? 'stop' : 'smooth',
        flight: typeof k.flight === 'string' ? k.flight : undefined,
        flightId: typeof k.flightId === 'string' ? k.flightId : undefined,
    }));
};

const NO_FLIGHTS: IFlightTrack[] = [];

/**
 * whether a key was generated from the given flight
 * keys generated before flight ids were stored only carry the flight number, they match when no remaining flight has the same number
 */
const isKeyOfFlight = (key: IKeyframe, flight: IFlightTrack, remaining: IFlightTrack[]): boolean => {
    if (key.flightId) {
        return key.flightId === flight.id;
    }
    return key.flight === flight.name && !remaining.some(f => f.name === flight.name);
};

/**
 * the keys stored in local storage, invalid entries are dropped
 */
export const loadKeys = (): IKeyframe[] => {
    try {
        return sanitizeKeys(JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '[]'));
    } catch {
        return [];
    }
};

const panelStyle: React.CSSProperties = {
    position: 'absolute',
    top: '12px',
    right: '12px',
    width: '360px',
    maxHeight: 'calc(100% - 60px)', // leaves room for the help button below
    overflowY: 'auto',
    padding: '8px 10px',
    backgroundColor: 'rgba(30, 30, 28, 0.85)',
    border: '1px solid rgba(255, 255, 255, 0.15)',
    borderRadius: '4px',
    color: '#e6e6e6',
    fontFamily: FONT_FAMILY,
    fontSize: '11px',
    lineHeight: '17px',
    zIndex: 10,
    boxSizing: 'border-box',
};
const rowStyle: React.CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    minHeight: '22px',
};
const labelStyle: React.CSSProperties = {
    opacity: 0.6,
    width: '60px',
    flexShrink: 0,
};
const inputStyle: React.CSSProperties = {
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    border: '1px solid rgba(255, 255, 255, 0.2)',
    borderRadius: '2px',
    color: '#e6e6e6',
    fontFamily: 'inherit',
    fontSize: '11px',
    padding: '1px 4px',
    colorScheme: 'dark',
};
const buttonStyle: React.CSSProperties = {
    ...inputStyle,
    cursor: 'pointer',
    padding: '1px 6px',
};
const sectionStyle: React.CSSProperties = {
    borderTop: '1px solid rgba(255, 255, 255, 0.15)',
    marginTop: '6px',
    paddingTop: '6px',
};
/**
 * curvature, azimuth, polar and frames of the current state share one width
 */
const FIELD_WIDTH = '58px';
const FIELD_HEIGHT = '20px';
const numberInputStyle: React.CSSProperties = {
    ...inputStyle,
    width: FIELD_WIDTH,
    height: FIELD_HEIGHT,
    boxSizing: 'border-box',
};
/**
 * add key, export and import, the same size as the number inputs
 */
const fieldButtonStyle: React.CSSProperties = {
    ...buttonStyle,
    width: FIELD_WIDTH,
    height: FIELD_HEIGHT,
    padding: '0 4px',
    boxSizing: 'border-box',
    flexShrink: 0,
    whiteSpace: 'nowrap',
};
/**
 * curvature, azimuth and polar are shown and applied with one decimal
 */
const DECIMALS = 1;
const roundDecimals = (value: number): number => Math.round(value * 10 ** DECIMALS) / 10 ** DECIMALS;

const sliderSx = {
    color: '#e6c84a',
    padding: '8px 0',
    '& .MuiSlider-thumb': { width: 10, height: 10 },
};

/**
 * ui for defining keys (instant, degS, camera) and rendering an interpolated frame sequence between them
 * rendered as dom (outside the webgl canvas), so it does not appear in captured frames
 *
 * @author deprojected
 * @since 04.12.2026
 */
function KeyframePanelComponent(props: IKeyframePanelProps) {

    const { instant, degS, renderProgress, getViewApi, onApply, onRender, onStop, flights = NO_FLIGHTS, onKeysChange } = props;
    const renderActive = renderProgress?.active ?? false;

    const [keys, setKeys] = useState<IKeyframe[]>(loadKeys);
    const [defaultFrames, setDefaultFrames] = useState<number>(DEFAULT_FRAMES);
    const [previewFrame, setPreviewFrame] = useState<number>(0);
    const [collapsed, setCollapsed] = usePanelCollapsed('keyframes');
    /**
     * notice about the downloads, shown in place of the render button before a render starts
     */
    const [renderNoticeOpen, setRenderNoticeOpen] = useState<boolean>(false);
    const [renderNoticeSkip, setRenderNoticeSkip] = useState<boolean>(isRenderNoticeSkipped);

    /**
     * mp4 (encoded in the browser) when the browser can encode video, png frames otherwise or when chosen
     * undefined until the codec check has completed
     */
    const [videoSupported, setVideoSupported] = useState<boolean>();
    const [renderOutputChoice, setRenderOutputChoice] = useState<TSequenceOutput>(() => {
        try {
            return window.localStorage.getItem(RENDER_OUTPUT_KEY) === 'png' ? 'png' : 'mp4';
        } catch {
            return 'mp4';
        }
    });
    useEffect(() => {
        ScreenshotUtil.getVideoCodec().then(codec => setVideoSupported(!!codec));
    }, []);
    const renderOutput: TSequenceOutput = videoSupported === false ? 'png' : renderOutputChoice;
    const changeRenderOutput = (output: TSequenceOutput) => {
        setRenderOutputChoice(output);
        try {
            window.localStorage.setItem(RENDER_OUTPUT_KEY, output);
        } catch {
            // storage unavailable, the choice is kept until reload
        }
    };

    // degS is edited locally and applied on commit, since every change rebuilds the globe geometry
    const [degSInput, setDegSInput] = useState<string>(degS.toFixed(DECIMALS));
    const [degSSlider, setDegSSlider] = useState<number>(degS);
    useEffect(() => {
        setDegSInput(degS.toFixed(DECIMALS));
        setDegSSlider(degS);
    }, [degS]);

    const importRef = useRef<HTMLInputElement>(null);

    // generation of keys along a flight route
    const [flightId, setFlightId] = useState<string>('');
    const [flightInterval, setFlightInterval] = useState<number>(30);
    const [flightFrames, setFlightFrames] = useState<number>(600);
    const [flightCamera, setFlightCamera] = useState<TFlightCameraMode>('behind');
    const [flightDistance, setFlightDistance] = useState<number>(0.6);
    const [flightTilt, setFlightTilt] = useState<number>(45);
    const selectedFlight = flights.find(f => f.id === flightId) ?? flights[0];

    // camera angles around the target, kept in sync with the camera (mouse, keys, preview, render)
    const [angles, setAngles] = useState<IOrbitAngles>({ azimuth: 0, polar: 90 });
    const [azimuthInput, setAzimuthInput] = useState<string>('0.0');
    const [polarInput, setPolarInput] = useState<string>('90.0');
    const anglesEditingRef = useRef<boolean>(false);

    const readAngles = (): IOrbitAngles | undefined => {
        const view = getViewApi()?.getView();
        if (!view) {
            return undefined;
        }
        const orbit = KeyframeUtil.toOrbit(view.position, view.target);
        return { azimuth: orbit[2] * RAD_TO_DEG, polar: orbit[1] * RAD_TO_DEG };
    };

    useEffect(() => {
        // the canvas mounts after this component, retry until the camera is available
        let unsubscribe: (() => void) | undefined;
        let timeout: ReturnType<typeof setTimeout> | undefined;
        const sync = () => {
            const current = readAngles();
            if (current) {
                setAngles(current);
                if (!anglesEditingRef.current) {
                    setAzimuthInput(current.azimuth.toFixed(DECIMALS));
                    setPolarInput(current.polar.toFixed(DECIMALS));
                }
            }
        };
        const trySubscribe = () => {
            const viewApi = getViewApi();
            if (viewApi) {
                unsubscribe = viewApi.subscribe(sync);
                sync();
            } else {
                timeout = setTimeout(trySubscribe, 100);
            }
        };
        trySubscribe();
        return () => {
            unsubscribe?.();
            if (timeout) {
                clearTimeout(timeout);
            }
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    /**
     * rotate the camera around the target, keeping the distance
     */
    /**
     * move the orbit target back to the center of the globe (panning moves it away), the camera moves along
     * azimuth, polar and distance stay the same, afterwards azimuth and polar rotate around the globe's center again
     */
    const centerView = () => {
        const viewApi = getViewApi();
        const view = viewApi?.getView();
        if (!viewApi || !view) {
            return;
        }
        const [px, py, pz] = view.position;
        const [tx, ty, tz] = view.target;
        viewApi.setView({
            position: [px - tx, py - ty, pz - tz],
            target: [0, 0, 0],
        });
    };

    const applyAngles = (change: Partial<IOrbitAngles>) => {
        const viewApi = getViewApi();
        const view = viewApi?.getView();
        if (!viewApi || !view) {
            return;
        }
        const orbit = KeyframeUtil.toOrbit(view.position, view.target);
        const azimuth = change.azimuth !== undefined && Number.isFinite(change.azimuth) ? change.azimuth * DEG_TO_RAD : orbit[2];
        const polarDeg = change.polar !== undefined && Number.isFinite(change.polar) ? change.polar : orbit[1] * RAD_TO_DEG;
        const polar = Math.max(POLAR_MIN_DEG, Math.min(POLAR_MAX_DEG, polarDeg)) * DEG_TO_RAD;
        viewApi.setView({
            position: KeyframeUtil.fromOrbit(view.target, orbit[0], polar, azimuth),
            target: view.target,
        });
    };

    // when flights are removed, their keys are removed as well
    const previousFlightsRef = useRef<IFlightTrack[]>(flights);
    useEffect(() => {
        const removed = previousFlightsRef.current.filter(f => !flights.some(g => g.id === f.id));
        previousFlightsRef.current = flights;
        if (removed.length > 0) {
            setKeys(prev => {
                const next = prev.filter(k => !removed.some(f => isKeyOfFlight(k, f, flights)));
                if (next.length < prev.length) {
                    console.log(`🗑 removed ${prev.length - next.length} keys of ${removed.map(f => f.name).join(', ')}`);
                }
                return next.length < prev.length ? next : prev;
            });
        }
    }, [flights]);

    useEffect(() => {
        try {
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify(keys));
        } catch (error) {
            // i.e. the storage quota is exceeded, the keys stay usable until reload
            NotificationUtil.warning('keyframes could not be saved in the browser, export them to keep them', error);
        }
        onKeysChange?.(keys);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [keys]);

    const track = useMemo(() => KeyframeUtil.createTrack(keys), [keys]);
    const canRender = keys.length >= 2 && !renderActive;

    useEffect(() => {
        setPreviewFrame(frame => Math.min(frame, Math.max(0, track.totalFrames - 1)));
    }, [track]);

    const applyDegS = (value: number) => {
        if (Number.isFinite(value)) {
            onApply({ degS: Math.max(KeyframeUtil.DEG_S_MIN, Math.min(KeyframeUtil.DEG_S_MAX, roundDecimals(value))) });
            // the field shows the rounded value even if the curvature did not change (i.e. 120.04 typed while at 120.0)
            setDegSInput(roundDecimals(value).toFixed(DECIMALS));
        } else {
            setDegSInput(degS.toFixed(DECIMALS));
        }
    };

    const captureCurrent = (): IKeyframeSample | undefined => {
        const view = getViewApi()?.getView();
        if (!view) {
            NotificationUtil.warning('the camera is not ready yet, try again in a moment');
            return undefined;
        }
        return { instant, degS, ...view };
    };

    const addKey = () => {
        const current = captureCurrent();
        if (current) {
            setKeys(prev => [...prev, { ...current, id: ObjectUtil.createId(), framesToNext: defaultFrames, mode: 'smooth' }]);
        }
    };

    const changeKey = (index: number, change: Partial<IKeyframe>) => {
        setKeys(prev => prev.map((k, i) => i === index ? { ...k, ...change } : k));
    };

    /**
     * keys from takeoff to landing of the selected flight, the camera follows the marker (or stays at the current view)
     */
    const createFlightKeys = (replace: boolean) => {
        const view = getViewApi()?.getView();
        if (!selectedFlight || !view) {
            return;
        }
        const flightKeys = FlightUtil.createKeyframes(selectedFlight, {
            intervalMinutes: flightInterval,
            totalFrames: flightFrames,
            degS,
            cameraMode: flightCamera,
            distance: flightDistance,
            tilt: flightTilt,
            currentView: view,
        });
        console.log(`🔑 created ${flightKeys.length} keys along ${selectedFlight.name}`);
        if (replace) {
            setKeys(flightKeys);
            setPreviewFrame(0);
            onApply(flightKeys[0]);
        } else {
            setKeys(prev => [...prev, ...flightKeys]);
        }
    };

    const removeKey = (index: number) => {
        setKeys(prev => prev.filter((_k, i) => i !== index));
    };

    const removeAllKeys = () => {
        setKeys([]);
        setPreviewFrame(0);
    };

    const preview = (frame: number) => {
        setPreviewFrame(frame);
        if (track.totalFrames > 0) {
            onApply(track.sample(frame));
        }
    };

    const exportKeys = () => {
        const blob = new Blob([JSON.stringify(keys, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = 'keyframes.json';
        link.click();
        URL.revokeObjectURL(url);
    };

    const importKeys = (e: ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) {
            return;
        }
        file.text().then(text => {
            let parsed: unknown;
            try {
                parsed = JSON.parse(text);
            } catch {
                throw new Error('not a valid JSON file');
            }
            const imported = sanitizeKeys(parsed);
            if (imported.length === 0) {
                throw new Error('no usable keyframes found');
            }
            setKeys(imported);
            NotificationUtil.info(`imported ${imported.length} keyframes from ${file.name}`);
        }).catch(error => NotificationUtil.error(`could not import ${file.name}: ${NotificationUtil.toMessage(error)}`, error));
    };

    const blurOnEnter = (e: KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Enter') {
            e.currentTarget.blur();
        }
    };

    const durationSeconds = track.totalFrames / PREVIEW_FPS;

    // the notice belongs to the sequence it was opened for
    useEffect(() => {
        setRenderNoticeOpen(false);
    }, [track, renderActive]);

    const requestRender = () => {
        // the notice is about the many png downloads, a video downloads as one file
        if (renderNoticeSkip || renderOutput === 'mp4') {
            onRender(track, renderOutput);
        } else {
            setRenderNoticeOpen(true);
        }
    };
    const confirmRender = () => {
        if (renderNoticeSkip) {
            try {
                window.localStorage.setItem(RENDER_NOTICE_KEY, 'skip');
            } catch {
                // storage unavailable, the notice shows again after reload
            }
        }
        setRenderNoticeOpen(false);
        onRender(track, renderOutput);
    };
    // size of the last exported png, if any, as an estimate for every frame
    const lastExport = ScreenshotUtil.getInstance().getLastExport();
    const lastExportBytes = lastExport?.type === 'png' ? lastExport.sizeBytes : undefined;

    const renderProgressView = (() => {
        if (!renderProgress) {
            return null;
        }
        const { frame, totalFrames, startedAt, stopReason, fileNamePrefix, output, finishing, encoder } = renderProgress;
        const video = output === 'mp4';
        const ffmpegCommand = fileNamePrefix && !video ? ScreenshotUtil.toFfmpegCommand(fileNamePrefix, PREVIEW_FPS) : undefined;
        const percent = totalFrames > 0 ? Math.min(100, frame / totalFrames * 100) : 0;
        const elapsed = Date.now() - startedAt;
        const remaining = frame > 0 ? elapsed / frame * (totalFrames - frame) : undefined;
        const status = renderActive
            ? finishing ? 'completing video' : `${remaining !== undefined ? `~${formatDuration(remaining)} left` : 'starting'}`
            : `${stopReason ?? 'stopped'} after ${formatDuration(elapsed)}`;
        return (
            <div style={{ marginTop: '6px' }}>
                <LinearProgress
                    variant="determinate"
                    value={percent}
                    sx={{
                        height: '4px',
                        borderRadius: '2px',
                        backgroundColor: 'rgba(255, 255, 255, 0.15)',
                        '& .MuiLinearProgress-bar': {
                            backgroundColor: renderActive ? '#e6c84a' : 'rgba(255, 255, 255, 0.5)',
                            transition: 'none',
                        },
                    }}
                />
                <div style={{ ...rowStyle, justifyContent: 'space-between' }}>
                    <span>{frame} / {totalFrames} ({Math.floor(percent)}%)</span>
                    <span style={{ opacity: 0.6 }}>{status}</span>
                </div>
                {fileNamePrefix ? (
                    <div style={{ ...rowStyle, opacity: 0.85 }}>
                        <span style={{ opacity: 0.6 }}>{video ? 'file' : 'files'}</span>
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {video ? `${fileNamePrefix}.mp4${!renderActive && stopReason !== 'complete' ? ' (discarded)' : ''}` : `${fileNamePrefix}_0000.png …`}
                        </span>
                    </div>
                ) : null}
                {video && encoder ? (
                    <div style={{ ...rowStyle, opacity: 0.85 }}>
                        <span style={{ opacity: 0.6 }}>encoder</span>
                        <span title="constant quality: like ffmpeg's crf, lower is better; Mbit/s: the encoder does not support constant quality and uses this bitrate">{encoder}</span>
                    </div>
                ) : null}
                {!renderActive && ffmpegCommand && frame > 0 ? (
                    <div style={{ ...rowStyle, alignItems: 'flex-start' }}>
                        <code style={{ flexGrow: 1, minWidth: 0, padding: '2px 4px', backgroundColor: 'rgba(255, 255, 255, 0.06)', borderRadius: '2px', wordBreak: 'break-all' }}>{ffmpegCommand}</code>
                        <button
                            style={buttonStyle}
                            title="copy the ffmpeg command, run it in the download folder"
                            onClick={() => navigator.clipboard.writeText(ffmpegCommand).then(
                                () => NotificationUtil.info('ffmpeg command copied'),
                                error => NotificationUtil.error('could not copy to the clipboard', error),
                            )}
                        >copy</button>
                    </div>
                ) : null}
            </div>
        );
    })();

    if (collapsed && !renderActive) {
        return (
            <div style={{ ...panelStyle, ...COLLAPSED_PANEL_STYLE }}>
                <button style={buttonStyle} onClick={() => setCollapsed(false)}>keyframes ({keys.length}) ▾</button>
            </div>
        );
    }

    // while rendering, the collapsed panel keeps the stop button and the progress
    if (collapsed) {
        return (
            <div style={panelStyle}>
                <div style={rowStyle}>
                    <button style={buttonStyle} onClick={() => setCollapsed(false)}>keyframes ({keys.length}) ▾</button>
                    {renderActive ? <button style={{ ...buttonStyle, marginLeft: 'auto' }} onClick={onStop}>stop rendering</button> : null}
                </div>
                {renderActive ? renderProgressView : null}
            </div>
        );
    }

    return (
        <div style={panelStyle}>

            <div style={{ ...rowStyle, justifyContent: 'space-between' }}>
                <span>keyframes</span>
                <button style={buttonStyle} onClick={() => setCollapsed(true)} title="collapse">▴</button>
            </div>

            {/* current state */}
            <div style={rowStyle}>
                <span style={labelStyle}>instant</span>
                <input
                    type="datetime-local"
                    style={{ ...inputStyle, flexGrow: 1 }}
                    value={toInputValue(instant)}
                    disabled={renderActive}
                    onChange={e => {
                        const value = fromInputValue(e.target.value);
                        if (value !== undefined) {
                            onApply({ instant: value });
                        }
                    }}
                />
                <span style={{ opacity: 0.6 }}>UTC</span>
                <button style={buttonStyle} disabled={renderActive} title="set to the current time" onClick={() => onApply({ instant: Date.now() })}>now</button>
            </div>
            <div style={rowStyle}>
                <span style={labelStyle} title="0° flat, 180° globe">curvature</span>
                <Slider
                    size="small"
                    sx={{ ...sliderSx, flexGrow: 1, margin: '0 6px' }}
                    min={KeyframeUtil.DEG_S_MIN}
                    max={KeyframeUtil.DEG_S_MAX}
                    step={0.1}
                    value={degSSlider}
                    disabled={renderActive}
                    onChange={(_e, value) => {
                        setDegSSlider(value as number);
                        setDegSInput((value as number).toFixed(DECIMALS));
                    }}
                    onChangeCommitted={(_e, value) => applyDegS(value as number)}
                />
                <input
                    type="number"
                    style={numberInputStyle}
                    min={KeyframeUtil.DEG_S_MIN}
                    max={KeyframeUtil.DEG_S_MAX}
                    step={0.1}
                    value={degSInput}
                    disabled={renderActive}
                    onChange={e => setDegSInput(e.target.value)}
                    onBlur={() => applyDegS(parseFloat(degSInput))}
                    onKeyDown={blurOnEnter}
                />
            </div>
            <div style={rowStyle}>
                <span style={labelStyle}>azimuth</span>
                <Slider
                    size="small"
                    sx={{ ...sliderSx, flexGrow: 1, margin: '0 6px' }}
                    min={-180}
                    max={180}
                    step={0.1}
                    value={angles.azimuth}
                    disabled={renderActive}
                    onChange={(_e, value) => applyAngles({ azimuth: value as number })}
                />
                <input
                    type="number"
                    style={numberInputStyle}
                    min={-180}
                    max={180}
                    step={0.1}
                    value={azimuthInput}
                    disabled={renderActive}
                    onFocus={() => anglesEditingRef.current = true}
                    onChange={e => setAzimuthInput(e.target.value)}
                    onBlur={() => {
                        anglesEditingRef.current = false;
                        const value = parseFloat(azimuthInput);
                        if (Number.isFinite(value)) {
                            const azimuth = roundDecimals(value);
                            applyAngles({ azimuth });
                            setAzimuthInput(azimuth.toFixed(DECIMALS));
                        } else {
                            setAzimuthInput(angles.azimuth.toFixed(DECIMALS));
                        }
                    }}
                    onKeyDown={blurOnEnter}
                />
            </div>
            <div style={rowStyle}>
                <span style={labelStyle}>polar</span>
                <Slider
                    size="small"
                    sx={{ ...sliderSx, flexGrow: 1, margin: '0 6px' }}
                    min={POLAR_MIN_DEG}
                    max={POLAR_MAX_DEG}
                    step={0.1}
                    value={angles.polar}
                    disabled={renderActive}
                    onChange={(_e, value) => applyAngles({ polar: value as number })}
                />
                <input
                    type="number"
                    style={numberInputStyle}
                    min={POLAR_MIN_DEG}
                    max={POLAR_MAX_DEG}
                    step={0.1}
                    value={polarInput}
                    disabled={renderActive}
                    onFocus={() => anglesEditingRef.current = true}
                    onChange={e => setPolarInput(e.target.value)}
                    onBlur={() => {
                        anglesEditingRef.current = false;
                        const value = parseFloat(polarInput);
                        if (Number.isFinite(value)) {
                            const polar = Math.max(POLAR_MIN_DEG, Math.min(POLAR_MAX_DEG, roundDecimals(value)));
                            applyAngles({ polar });
                            setPolarInput(polar.toFixed(DECIMALS));
                        } else {
                            setPolarInput(angles.polar.toFixed(DECIMALS));
                        }
                    }}
                    onKeyDown={blurOnEnter}
                />
            </div>
            <div style={rowStyle}>
                <span style={labelStyle}>view</span>
                <button
                    style={fieldButtonStyle}
                    disabled={renderActive}
                    title="move the camera target back to the center of the globe, so azimuth and polar rotate around it (right drag moves it away)"
                    onClick={centerView}
                >center</button>
                <span style={{ flexGrow: 1 }} />
                <span style={{ opacity: 0.6 }}>frames</span>
                <input
                    type="number"
                    style={numberInputStyle}
                    min={1}
                    step={1}
                    value={defaultFrames}
                    title="frames to the next key, for newly added keys"
                    onChange={e => setDefaultFrames(Math.max(1, Math.round(Number(e.target.value)) || 1))}
                />
                <button style={fieldButtonStyle} disabled={renderActive} title="store the current time, curvature and camera as a key" onClick={addKey}>add key</button>
            </div>

            {/* keys along a flight route */}
            {flights.length > 0 && selectedFlight ? (
                <div style={sectionStyle}>
                    <div style={rowStyle}>
                        <span style={labelStyle}>flight</span>
                        <select
                            style={{ ...inputStyle, flexGrow: 1, minWidth: 0 }}
                            value={selectedFlight.id}
                            disabled={renderActive}
                            onChange={e => setFlightId(e.target.value)}
                        >
                            {flights.map(f => <option key={f.id} value={f.id}>{f.name} {f.route ?? ''} ({formatInstant(f.start)})</option>)}
                        </select>
                    </div>
                    <div style={rowStyle}>
                        <span style={labelStyle}>key every</span>
                        <input
                            type="number"
                            style={numberInputStyle}
                            min={1}
                            step={1}
                            value={flightInterval}
                            disabled={renderActive}
                            title="simulated minutes between keys, shorter intervals follow the route more closely"
                            onChange={e => setFlightInterval(Math.max(1, Math.round(Number(e.target.value)) || 1))}
                        />
                        <span style={{ opacity: 0.6 }}>min</span>
                        <span style={{ opacity: 0.6, marginLeft: 'auto' }}>frames</span>
                        <input
                            type="number"
                            style={numberInputStyle}
                            min={2}
                            step={1}
                            value={flightFrames}
                            disabled={renderActive}
                            title="frames of the whole flight sequence"
                            onChange={e => setFlightFrames(Math.max(2, Math.round(Number(e.target.value)) || 2))}
                        />
                    </div>
                    <div style={rowStyle}>
                        <span style={labelStyle}>camera</span>
                        <select
                            style={{ ...inputStyle, flexGrow: 1, minWidth: 0 }}
                            value={flightCamera}
                            title="behind: follow the plane from behind, north up: follow it with north up, current: keep the current view"
                            disabled={renderActive}
                            onChange={e => setFlightCamera(e.target.value as TFlightCameraMode)}
                        >
                            <option value="behind">behind</option>
                            <option value="north">north up</option>
                            <option value="current">current</option>
                        </select>
                        {flightCamera !== 'current' ? (
                            <>
                                <span style={{ opacity: 0.6 }} title="camera distance from the marker">dist</span>
                                <input
                                    type="number"
                                    style={numberInputStyle}
                                    min={0.01}
                                    step={0.1}
                                    value={flightDistance}
                                    disabled={renderActive}
                                    onChange={e => setFlightDistance(Math.max(0.01, Number(e.target.value) || 0.01))}
                                />
                                <span style={{ opacity: 0.6 }} title="0° looks straight down">tilt</span>
                                <input
                                    type="number"
                                    style={numberInputStyle}
                                    min={0}
                                    max={85}
                                    step={5}
                                    value={flightTilt}
                                    disabled={renderActive}
                                    onChange={e => setFlightTilt(Math.max(0, Math.min(85, Number(e.target.value) || 0)))}
                                />
                            </>
                        ) : null}
                    </div>
                    <div style={rowStyle}>
                        <span style={{ flexGrow: 1, opacity: 0.6 }}>
                            {Math.max(1, Math.round((selectedFlight.end - selectedFlight.start) / (flightInterval * 60000))) + 1} keys, curvature {degS.toFixed(1)}°
                        </span>
                        <button style={buttonStyle} disabled={renderActive} title="replace all keys with keys along the flight" onClick={() => createFlightKeys(true)}>replace keys</button>
                        <button style={fieldButtonStyle} disabled={renderActive} title="append keys along the flight" onClick={() => createFlightKeys(false)}>append</button>
                    </div>
                </div>
            ) : null}

            {/* key list */}
            <div style={sectionStyle}>
                {keys.length === 0 ? <div style={{ opacity: 0.6 }}>no keys yet, set up a view and press "add key"</div> : (
                    <div style={rowStyle}>
                        <span style={{ flexGrow: 1, opacity: 0.6 }}>{keys.length} keys</span>
                        <button style={buttonStyle} disabled={renderActive} title="remove all keys (export first to keep them)" onClick={removeAllKeys}>remove all</button>
                    </div>
                )}
                {keys.map((k, index) => {
                    const isEnd = index === 0 || index === keys.length - 1;
                    return (
                        <div key={k.id}>
                            <div style={rowStyle}>
                                <span style={{ opacity: 0.6, width: '18px' }}>#{index + 1}</span>
                                <span style={{ flexGrow: 1 }} title={`camera ${k.position.map(v => v.toFixed(2)).join(', ')} → ${k.target.map(v => v.toFixed(2)).join(', ')}`}>
                                    {formatInstant(k.instant)} · {k.degS.toFixed(1)}°{k.flight ? ` · ${k.flight}` : ''}
                                </span>
                                <select
                                    style={inputStyle}
                                    value={isEnd ? 'stop' : k.mode}
                                    disabled={isEnd || renderActive}
                                    title={isEnd ? 'first and last key always stop' : 'smooth: pass through, stop: ease in and out'}
                                    onChange={e => changeKey(index, { mode: e.target.value as TKeyframeMode })}
                                >
                                    <option value="smooth">smooth</option>
                                    <option value="stop">stop</option>
                                </select>
                                <button style={buttonStyle} disabled={renderActive} title="go to this key" onClick={() => onApply(k)}>go</button>
                                <button style={buttonStyle} disabled={renderActive} title="remove" onClick={() => removeKey(index)}>✕</button>
                            </div>
                            {index < keys.length - 1 ? (
                                <div style={{ ...rowStyle, paddingLeft: '24px', opacity: 0.85 }}>
                                    <span style={{ opacity: 0.6 }}>↓ frames</span>
                                    <input
                                        type="number"
                                        style={{ ...inputStyle, width: '56px' }}
                                        min={1}
                                        value={k.framesToNext}
                                        disabled={renderActive}
                                        onChange={e => changeKey(index, { framesToNext: Math.max(1, Math.round(Number(e.target.value)) || 1) })}
                                    />
                                    <span style={{ opacity: 0.6 }}>
                                        {Math.round((keys[index + 1].instant - k.instant) / 60000 / k.framesToNext * 100) / 100} min/frame
                                    </span>
                                </div>
                            ) : null}
                        </div>
                    );
                })}
            </div>

            {/* preview and render */}
            <div style={sectionStyle}>
                <div style={rowStyle}>
                    <span style={labelStyle}>preview</span>
                    <Slider
                        size="small"
                        sx={{ ...sliderSx, flexGrow: 1, margin: '0 6px' }}
                        min={0}
                        max={Math.max(0, track.totalFrames - 1)}
                        step={1}
                        value={previewFrame}
                        disabled={!canRender}
                        marks={track.keyFrames.map(value => ({ value }))}
                        onChange={(_e, value) => setPreviewFrame(value as number)}
                        onChangeCommitted={(_e, value) => preview(value as number)}
                    />
                    <span style={{ width: '76px', textAlign: 'right' }}>{previewFrame} / {Math.max(0, track.totalFrames - 1)}</span>
                </div>
                <div style={rowStyle}>
                    <button style={buttonStyle} disabled={!canRender || previewFrame <= 0} onClick={() => preview(previewFrame - 1)}>◂</button>
                    <button style={buttonStyle} disabled={!canRender || previewFrame >= track.totalFrames - 1} onClick={() => preview(previewFrame + 1)}>▸</button>
                    <span style={{ flexGrow: 1, opacity: 0.6, textAlign: 'right' }}>
                        {track.totalFrames} frames ≈ {durationSeconds.toFixed(1)} s @ {PREVIEW_FPS} fps
                    </span>
                </div>
                <div style={rowStyle}>
                    <span style={labelStyle}>output</span>
                    <select
                        style={{ ...inputStyle, flexGrow: 1, minWidth: 0 }}
                        value={renderOutput}
                        disabled={renderActive}
                        title="mp4: one video file, encoded in the browser, png: one image per frame, to be joined with ffmpeg"
                        onChange={e => changeRenderOutput(e.target.value as TSequenceOutput)}
                    >
                        <option value="mp4" disabled={videoSupported === false}>mp4 video{videoSupported === false ? ' (not supported by this browser)' : ''}</option>
                        <option value="png">png frames</option>
                    </select>
                </div>
                {renderNoticeOpen ? (
                    <div style={{ marginTop: '4px', padding: '6px 8px', border: '1px solid rgba(230, 200, 74, 0.5)', borderRadius: '2px' }}>
                        <div style={{ color: '#e6c84a' }}>
                            render {track.totalFrames} frames
                            {lastExportBytes ? ` (about ${formatMegabytes(lastExportBytes * track.totalFrames)})` : ''}
                        </div>
                        <ul style={{ margin: '4px 0', paddingLeft: '16px', opacity: 0.85 }}>
                            <li>every frame downloads as its own PNG file (globe_&lt;date-time&gt;_0000.png, ...) to the download folder, a new name for every render</li>
                            <li>the browser may ask once to allow multiple downloads, allow it, otherwise only the first frame arrives</li>
                            <li>if the browser asks where to save each file, turn that off in its download settings first</li>
                            <li>keep this tab visible while rendering, the browser slows down hidden tabs</li>
                        </ul>
                        <label style={{ ...rowStyle, cursor: 'pointer', opacity: 0.85 }}>
                            <input type="checkbox" checked={renderNoticeSkip} onChange={e => setRenderNoticeSkip(e.target.checked)} />
                            <span>do not show again</span>
                        </label>
                        <div style={{ ...rowStyle, justifyContent: 'flex-end' }}>
                            <button style={buttonStyle} onClick={() => setRenderNoticeOpen(false)}>cancel</button>
                            <button style={{ ...buttonStyle, borderColor: '#e6c84a', color: '#e6c84a' }} onClick={confirmRender}>start rendering</button>
                        </div>
                    </div>
                ) : null}
                <div style={{ ...rowStyle, marginTop: '4px' }}>
                    {renderActive
                        ? <button style={{ ...buttonStyle, flexGrow: 1 }} onClick={onStop}>stop rendering</button>
                        : <button style={{ ...buttonStyle, flexGrow: 1 }} disabled={!canRender || renderNoticeOpen} onClick={requestRender}>render {track.totalFrames} frames</button>
                    }
                    <button style={fieldButtonStyle} disabled={renderActive || keys.length === 0} onClick={exportKeys}>export</button>
                    <button style={fieldButtonStyle} disabled={renderActive} onClick={() => importRef.current?.click()}>import</button>
                    <input ref={importRef} type="file" accept="application/json,.json" style={{ display: 'none' }} onChange={importKeys} />
                </div>
                {renderProgressView}
            </div>

        </div>
    );

}

export default KeyframePanelComponent;

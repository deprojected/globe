import { LinearProgress, Slider } from "@mui/material";
import { ChangeEvent, useEffect, useMemo, useRef, useState } from "react";
import { IKeyframe, IKeyframeSample, IKeyframeTrack, TKeyframeMode } from "../utils/IKeyframe";
import { FlightUtil, TFlightCameraMode } from "../utils/FlightUtil";
import { KeyframeUtil } from "../utils/KeyframeUtil";
import { KeyframeStorageUtil } from "../utils/KeyframeStorageUtil";
import { ObjectUtil } from "../utils/ObjectUtil";
import { IViewApi } from "./types/IControlsProps";
import { IFlightTrack } from "./types/IFlightTrack";
import { IGreatCircle } from "./types/IGreatCircle";
import { IEclipseItem } from "./types/IEclipseItem";
import { IKeyPath, PathUtil } from "../utils/PathUtil";
import { NotificationUtil } from "../utils/NotificationUtil";
import { ScreenshotUtil, TSequenceOutput } from "../utils/ScreenshotUtil";
import { usePanelCollapsed } from "../utils/usePanelCollapsed";
import { ACCENT, ADD_BUTTON_STYLE, BUTTON_STYLE, COLLAPSED_PANEL_STYLE, CONTROL_HEIGHT, FIELD_BUTTON_STYLE, GROW_INPUT_STYLE, ICON_BUTTON_STYLE, INPUT_STYLE, NUMBER_INPUT_STYLE, PANEL_STYLE, ROW_STYLE, SECTION_STYLE, SLIDER_SX, toRowTitleStyle } from "./panelStyles";

/**
 * a camera drawn with lines in the color of the text, for the screenshot button
 */
const CameraIcon = () => (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" aria-hidden="true">
        <path d="M1.5 5.5 h3 l1.2 -2 h4.6 l1.2 2 h3 v8 h-13 z" />
        <circle cx="8" cy="9.3" r="2.6" />
    </svg>
);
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
const PREVIEW_FPS = KeyframeUtil.FPS;
/**
 * the chosen output of rendered sequences
 */
const RENDER_OUTPUT_KEY = 'globe.renderOutput.v1';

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
     * wall clock time of the last change of the progress (a frame, the end of the video or the stop), in milliseconds
     */
    updatedAt: number;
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
    /**
     * progress is given by the preview, the share of the animation at the sample (0 first frame .. 1 last frame), shown under the title of the frame info, frame is the sample's frame
     */
    onApply: (state: Partial<IKeyframeSample>, progress?: number, frame?: number) => void;
    onRender: (track: IKeyframeTrack, output: TSequenceOutput) => void;
    onStop: () => void;
    /**
     * save the current view as a single png, the camera button is shown while the panel is collapsed too
     */
    onScreenshot: () => void;
    /**
     * uploaded flights, keys can be generated along their routes
     */
    flights?: IFlightTrack[];
    /**
     * great circles and eclipses of the layers panel, keys can be generated along them like along flights (see PathUtil)
     */
    greatCircles?: IGreatCircle[];
    eclipses?: IEclipseItem[];
    /**
     * called with the current keys whenever they change (also once after loading them)
     */
    onKeysChange?: (keys: IKeyframe[]) => void;
    /**
     * whether the earth is shown rotating (see EclipticTiltUtil.toQuaternion), keys following a flight turn their camera with it
     */
    rotatingEarth?: boolean;
    /**
     * the title of the frame info, empty for none, set to the path's name when keys are added along it
     */
    title: string;
    onTitleChange: (title: string) => void;
    /**
     * the subtitle below the title, empty for none, set to "follow" when keys are added along a path
     */
    subtitle: string;
    onSubtitleChange: (subtitle: string) => void;
}

const formatInstant = (instant: number): string => new Date(instant).toISOString().substring(0, 16).replace('T', ' ');
const formatDuration = (ms: number): string => {
    const seconds = Math.max(0, Math.round(ms / 1000));
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return m > 0 ? `${m}m ${s.toString().padStart(2, '0')}s` : `${s}s`;
};

const NO_FLIGHTS: IFlightTrack[] = [];
const NO_CIRCLES: IGreatCircle[] = [];
const NO_ECLIPSES: IEclipseItem[] = [];

/**
 * keys along a path without times of its own (a great circle), at first
 */
const DEFAULT_PATH_KEYS = 10;

/**
 * whether a key was generated from the given path
 * keys generated before flight ids were stored only carry the flight number, they match a flight when no remaining flight has the same number
 */
const isKeyOfPath = (key: IKeyframe, path: IKeyPath, remainingFlights: IFlightTrack[], removedFlights: IFlightTrack[]): boolean => {
    if (key.pathId) {
        return key.pathId === path.id;
    }
    const flight = removedFlights.find(f => f.id === path.id);
    return !!flight && key.flight === flight.name && !remainingFlights.some(f => f.name === flight.name);
};

const panelStyle: React.CSSProperties = {
    ...PANEL_STYLE,
    top: '12px',
    right: '12px',
    maxHeight: 'calc(100% - 60px)', // leaves room for the help button below
};
const labelStyle = toRowTitleStyle('60px');
/**
 * name of a field after another control in a row, of the same width in the rows of the camera, so their fields line up
 */
const FIELD_LABEL_STYLE: React.CSSProperties = { opacity: 0.6, width: '28px', flexShrink: 0 };

/**
 * ui for defining keys (instant, degS, camera) and rendering an interpolated frame sequence between them
 * rendered as dom (outside the webgl canvas), so it does not appear in captured frames
 *
 * @author deprojected
 * @since 04.12.2026
 */
function KeyframePanelComponent(props: IKeyframePanelProps) {

    const { instant, degS, renderProgress, getViewApi, onApply, onRender, onStop, onScreenshot, flights = NO_FLIGHTS, greatCircles = NO_CIRCLES, eclipses = NO_ECLIPSES, onKeysChange, rotatingEarth, title, onTitleChange, subtitle, onSubtitleChange } = props;
    const renderActive = renderProgress?.active ?? false;

    const [keys, setKeys] = useState<IKeyframe[]>(KeyframeStorageUtil.load);
    const [defaultFrames, setDefaultFrames] = useState<number>(KeyframeStorageUtil.DEFAULT_FRAMES);
    const [previewFrame, setPreviewFrame] = useState<number>(0);
    const [collapsed, setCollapsed, zIndex] = usePanelCollapsed('keyframes');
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

    const importRef = useRef<HTMLInputElement>(null);

    // generation of keys along a path: a flight's route, a great circle or an eclipse
    const keyPaths = useMemo(() => PathUtil.toKeyPaths(flights, greatCircles, eclipses), [flights, greatCircles, eclipses]);
    const [pathId, setPathId] = useState<string>('');
    const [flightInterval, setFlightInterval] = useState<number>(30);
    const [pathKeys, setPathKeys] = useState<number>(DEFAULT_PATH_KEYS);
    const [flightFrames, setFlightFrames] = useState<number>(600);
    const [flightCamera, setFlightCamera] = useState<TFlightCameraMode>('behind');
    const [flightDistance, setFlightDistance] = useState<number>(0.6);
    const [flightTilt, setFlightTilt] = useState<number>(45);
    const [flightSide, setFlightSide] = useState<number>(0);
    const selectedPath = keyPaths.find(p => p.id === pathId) ?? keyPaths[0];
    // an eclipse's track takes a while the first time, it is computed for the chosen path only
    const selectedTrack = useMemo(() => selectedPath?.toTrack(), [selectedPath]);
    const pathCamera: TFlightCameraMode = selectedPath?.fixedCamera ? 'current' : flightCamera;
    const pathSegments = selectedTrack && selectedPath
        ? selectedPath.timed ? Math.max(1, Math.round((selectedTrack.end - selectedTrack.start) / (flightInterval * 60000))) : Math.max(1, pathKeys - 1)
        : 0;

    // when paths are removed, their keys are removed as well
    const previousPathsRef = useRef<{ paths: IKeyPath[], flights: IFlightTrack[] }>({ paths: keyPaths, flights });
    useEffect(() => {
        const previous = previousPathsRef.current;
        const removed = previous.paths.filter(p => !keyPaths.some(q => q.id === p.id));
        const removedFlights = previous.flights.filter(f => !flights.some(g => g.id === f.id));
        previousPathsRef.current = { paths: keyPaths, flights };
        if (removed.length > 0) {
            setKeys(prev => {
                const next = prev.filter(k => !removed.some(p => isKeyOfPath(k, p, flights, removedFlights)));
                if (next.length < prev.length) {
                    console.log(`🗑 removed ${prev.length - next.length} keys of ${removed.map(p => p.label).join(', ')}`);
                }
                return next.length < prev.length ? next : prev;
            });
        }
    }, [keyPaths, flights]);

    useEffect(() => {
        try {
            KeyframeStorageUtil.save(keys);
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
     * append keys from the start to the end of the selected path, the camera follows it (or stays at the current view)
     * a path without times of its own keeps the current instant, so only the camera moves
     */
    const addPathKeys = () => {
        const view = getViewApi()?.getView();
        if (!selectedPath || !selectedTrack || !view) {
            return;
        }
        const pathKeyframes = FlightUtil.createKeyframes(selectedTrack, {
            intervalMinutes: flightInterval,
            segmentCount: pathSegments,
            totalFrames: flightFrames,
            degS,
            cameraMode: pathCamera,
            distance: flightDistance,
            tilt: flightTilt,
            side: flightSide,
            currentView: view,
            rotatingEarth,
            fixedInstant: selectedPath.timed ? undefined : instant,
        });
        console.log(`🔑 created ${pathKeyframes.length} keys along ${selectedTrack.name}`);
        const date = selectedPath.date;
        setKeys(prev => [...prev, ...(date === undefined ? pathKeyframes : pathKeyframes.map(k => ({ ...k, pathDate: date })))]);
        // the path's name (without the date, which the frame info shows after the title)
        onTitleChange(selectedTrack.name);
        onSubtitleChange('follow');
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
            onApply(track.sample(frame), track.totalFrames > 1 ? frame / (track.totalFrames - 1) : undefined, frame);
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
            const imported = KeyframeStorageUtil.sanitize(parsed);
            if (imported.length === 0) {
                throw new Error('no usable keyframes found');
            }
            setKeys(imported);
            NotificationUtil.info(`imported ${imported.length} keyframes from ${file.name}`);
        }).catch(error => NotificationUtil.error(`could not import ${file.name}: ${NotificationUtil.toMessage(error)}`, error));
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
        const { frame, totalFrames, startedAt, updatedAt, stopReason, fileNamePrefix, output, finishing, encoder } = renderProgress;
        const video = output === 'mp4';
        const ffmpegCommand = fileNamePrefix && !video ? ScreenshotUtil.toFfmpegCommand(fileNamePrefix, PREVIEW_FPS) : undefined;
        const percent = totalFrames > 0 ? Math.min(100, frame / totalFrames * 100) : 0;
        // up to the last change, so the time shown after a stop does not grow with every render of the panel
        const elapsed = updatedAt - startedAt;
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
                            backgroundColor: renderActive ? ACCENT : 'rgba(255, 255, 255, 0.5)',
                            transition: 'none',
                        },
                    }}
                />
                <div style={{ ...ROW_STYLE, justifyContent: 'space-between' }}>
                    <span>{frame} / {totalFrames} ({Math.floor(percent)}%)</span>
                    <span style={{ opacity: 0.6 }}>{status}</span>
                </div>
                {fileNamePrefix ? (
                    <div style={{ ...ROW_STYLE, opacity: 0.85 }}>
                        <span style={{ opacity: 0.6 }}>{video ? 'file' : 'files'}</span>
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {video ? `${fileNamePrefix}.mp4${!renderActive && stopReason !== 'complete' ? ' (discarded)' : ''}` : `${fileNamePrefix}_0000.png …`}
                        </span>
                    </div>
                ) : null}
                {video && encoder ? (
                    <div style={{ ...ROW_STYLE, opacity: 0.85 }}>
                        <span style={{ opacity: 0.6 }}>encoder</span>
                        <span title="constant quality: like ffmpeg's crf, lower is better; Mbit/s: the encoder does not support constant quality and uses this bitrate">{encoder}</span>
                    </div>
                ) : null}
                {!renderActive && ffmpegCommand && frame > 0 ? (
                    <div style={{ ...ROW_STYLE, alignItems: 'flex-start' }}>
                        <code style={{ flexGrow: 1, minWidth: 0, padding: '2px 4px', backgroundColor: 'rgba(255, 255, 255, 0.06)', borderRadius: '2px', wordBreak: 'break-all' }}>{ffmpegCommand}</code>
                        <button
                            style={BUTTON_STYLE}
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

    // the screenshot button, in the panel's header and next to the open button of the collapsed panel
    const screenshotButton = (
        <button
            style={{ ...ICON_BUTTON_STYLE, height: CONTROL_HEIGHT }}
            disabled={renderActive}
            onClick={onScreenshot}
            title="screenshot: save the current view as a PNG [p]"
            aria-label="screenshot"
        >
            <CameraIcon />
        </button>
    );
    const openButton = (
        <button style={BUTTON_STYLE} onClick={() => setCollapsed(false)} title="keys, animation and video">capture ({keys.length} {keys.length === 1 ? 'key' : 'keys'}) ▾</button>
    );

    if (collapsed && !renderActive) {
        return (
            <div style={{ ...panelStyle, ...COLLAPSED_PANEL_STYLE, gap: '4px', zIndex }}>
                {screenshotButton}
                {openButton}
            </div>
        );
    }

    // while rendering, the collapsed panel keeps the stop button and the progress
    if (collapsed) {
        return (
            <div style={{ ...panelStyle, zIndex }}>
                <div style={ROW_STYLE}>
                    {openButton}
                    {renderActive ? <button style={{ ...BUTTON_STYLE, marginLeft: 'auto' }} onClick={onStop}>stop rendering</button> : null}
                </div>
                {renderActive ? renderProgressView : null}
            </div>
        );
    }

    return (
        <div style={{ ...panelStyle, zIndex }}>

            <div style={ROW_STYLE}>
                <span style={{ flexGrow: 1 }}>capture</span>
                {screenshotButton}
                <button style={{ ...ICON_BUTTON_STYLE, height: CONTROL_HEIGHT }} onClick={() => setCollapsed(true)} title="collapse">▴</button>
            </div>

            <div style={ROW_STYLE}>
                <span style={labelStyle}>frames</span>
                <input
                    type="number"
                    style={NUMBER_INPUT_STYLE}
                    min={1}
                    step={1}
                    value={defaultFrames}
                    title="frames to the next key, for newly added keys"
                    onChange={e => setDefaultFrames(Math.max(1, Math.round(Number(e.target.value)) || 1))}
                />
                <span style={{ flexGrow: 1 }} />
                <button style={ADD_BUTTON_STYLE} disabled={renderActive} title="store the time, curvature and camera of the view panel as a key" onClick={addKey}>add key from view</button>
            </div>

            {/* keys along a path: a flight, a great circle or an eclipse (see PathUtil) */}
            {selectedPath && selectedTrack ? (
                <div style={SECTION_STYLE}>
                    <div style={ROW_STYLE}>
                        <span style={labelStyle}>follow</span>
                        <select
                            style={GROW_INPUT_STYLE}
                            value={selectedPath.id}
                            disabled={renderActive}
                            title="the flight, great circle or eclipse of the layers panel the keys follow"
                            onChange={e => setPathId(e.target.value)}
                        >
                            {(['flights', 'great circles', 'eclipses'] as const).map(group => {
                                const paths = keyPaths.filter(p => p.group === group);
                                return paths.length > 0 ? (
                                    <optgroup key={group} label={group}>
                                        {paths.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
                                    </optgroup>
                                ) : null;
                            })}
                        </select>
                    </div>
                    <div style={ROW_STYLE}>
                        <span style={labelStyle}>frames</span>
                        <input
                            type="number"
                            style={NUMBER_INPUT_STYLE}
                            min={2}
                            step={1}
                            value={flightFrames}
                            disabled={renderActive}
                            title="frames of the whole sequence"
                            onChange={e => setFlightFrames(Math.max(2, Math.round(Number(e.target.value)) || 2))}
                        />
                        {selectedPath.timed ? (
                            <>
                                <span style={{ opacity: 0.6, marginLeft: 'auto' }}>key every (min)</span>
                                <input
                                    type="number"
                                    style={NUMBER_INPUT_STYLE}
                                    min={1}
                                    step={1}
                                    value={flightInterval}
                                    disabled={renderActive}
                                    title="simulated minutes between keys, shorter intervals follow more closely"
                                    onChange={e => setFlightInterval(Math.max(1, Math.round(Number(e.target.value)) || 1))}
                                />
                            </>
                        ) : (
                            <>
                                <span style={{ opacity: 0.6, marginLeft: 'auto' }}>keys</span>
                                <input
                                    type="number"
                                    style={NUMBER_INPUT_STYLE}
                                    min={2}
                                    step={1}
                                    value={pathKeys}
                                    disabled={renderActive}
                                    title="keys spread evenly from the start to the end, more keys follow more closely"
                                    onChange={e => setPathKeys(Math.max(2, Math.round(Number(e.target.value)) || 2))}
                                />
                            </>
                        )}
                    </div>
                    <div style={ROW_STYLE}>
                        <span style={labelStyle}>camera</span>
                        {selectedPath.fixedCamera ? (
                            <span style={{ opacity: 0.6 }} title="a lunar eclipse has nothing on the ground to follow, its keys only move the time">current view, time only</span>
                        ) : (
                            <>
                                <select
                                    style={GROW_INPUT_STYLE}
                                    value={flightCamera}
                                    title="behind: follow from behind, north up: follow with north up, current: keep the current view"
                                    disabled={renderActive}
                                    onChange={e => setFlightCamera(e.target.value as TFlightCameraMode)}
                                >
                                    <option value="behind">behind</option>
                                    <option value="north">north up</option>
                                    <option value="current">current</option>
                                </select>
                                {flightCamera !== 'current' ? (
                                    <>
                                        <span style={FIELD_LABEL_STYLE} title="camera distance from what is followed">dist</span>
                                        <input
                                            type="number"
                                            style={NUMBER_INPUT_STYLE}
                                            min={0.01}
                                            step={0.1}
                                            value={flightDistance}
                                            disabled={renderActive}
                                            onChange={e => setFlightDistance(Math.max(0.01, Number(e.target.value) || 0.01))}
                                        />
                                    </>
                                ) : null}
                            </>
                        )}
                    </div>
                    {!selectedPath.fixedCamera && flightCamera !== 'current' ? (
                        <div style={ROW_STYLE}>
                            <span style={labelStyle} title="0° looks straight down">tilt</span>
                            <input
                                type="number"
                                style={GROW_INPUT_STYLE}
                                min={0}
                                max={85}
                                step={5}
                                value={flightTilt}
                                disabled={renderActive}
                                onChange={e => setFlightTilt(Math.max(0, Math.min(85, Number(e.target.value) || 0)))}
                            />
                            <span style={FIELD_LABEL_STYLE} title="degrees the view's center moves away from what is followed, at right angles to its direction: positive to the right (east with north up), negative to the left; the camera turns with it, so the whole route is seen from its side, bending like the great circle it approximately follows">side</span>
                            <input
                                type="number"
                                style={NUMBER_INPUT_STYLE}
                                min={-90}
                                max={90}
                                step={5}
                                value={flightSide}
                                disabled={renderActive}
                                onChange={e => setFlightSide(Math.max(-90, Math.min(90, Number(e.target.value) || 0)))}
                            />
                        </div>
                    ) : null}
                    <div style={ROW_STYLE}>
                        <span style={{ flexGrow: 1, opacity: 0.6 }} title={selectedPath.timed ? undefined : 'a great circle has no times of its own, its keys keep the current instant'}>
                            {pathSegments + 1} keys{selectedPath.timed ? '' : ' at the current time'}, curvature {degS.toFixed(1)}°
                        </span>
                        <button style={ADD_BUTTON_STYLE} disabled={renderActive} title="append keys that follow the chosen flight, great circle or eclipse to the existing keys" onClick={addPathKeys}>add keys</button>
                    </div>
                </div>
            ) : null}

            {/* key list */}
            <div style={SECTION_STYLE}>
                <div style={ROW_STYLE}>
                    <span style={labelStyle}>title</span>
                    <input
                        type="text"
                        style={GROW_INPUT_STYLE}
                        value={title}
                        placeholder="none"
                        disabled={renderActive}
                        title="the title in the top left corner of the frames, empty: no title; adding keys from follow sets it to the path's name"
                        onChange={e => onTitleChange(e.target.value)}
                    />
                </div>
                <div style={ROW_STYLE}>
                    <span style={labelStyle}>subtitle</span>
                    <input
                        type="text"
                        style={GROW_INPUT_STYLE}
                        value={subtitle}
                        placeholder="none"
                        disabled={renderActive}
                        title="the small line below the title, empty: none; adding keys from follow sets it to &quot;follow&quot;"
                        onChange={e => onSubtitleChange(e.target.value)}
                    />
                </div>
                {keys.length === 0 ? <div style={{ opacity: 0.6 }}>no keys yet, set up the view and press "add key from view"</div> : (
                    <div style={ROW_STYLE}>
                        <span style={{ flexGrow: 1, opacity: 0.6 }}>{keys.length} keys</span>
                        <button style={ADD_BUTTON_STYLE} disabled={renderActive} title="remove all keys (export first to keep them)" onClick={removeAllKeys}>remove all keys</button>
                    </div>
                )}
                {keys.map((k, index) => {
                    const isEnd = index === 0 || index === keys.length - 1;
                    return (
                        <div key={k.id}>
                            <div style={ROW_STYLE}>
                                <span style={{ opacity: 0.6, width: '18px' }}>#{index + 1}</span>
                                <span style={{ flexGrow: 1 }} title={`camera ${k.position.map(v => v.toFixed(2)).join(', ')} → ${k.target.map(v => v.toFixed(2)).join(', ')}`}>
                                    {formatInstant(k.instant)} · {k.degS.toFixed(1)}°{k.flight ? ` · ${k.flight}` : ''}
                                </span>
                                <select
                                    style={{ ...INPUT_STYLE, paddingRight: '29px' }} // 25px wider than its content
                                    value={isEnd ? 'stop' : k.mode}
                                    disabled={isEnd || renderActive}
                                    title={isEnd ? 'first and last key always stop' : 'smooth: pass through, stop: ease in and out'}
                                    onChange={e => changeKey(index, { mode: e.target.value as TKeyframeMode })}
                                >
                                    <option value="smooth">smooth</option>
                                    <option value="stop">stop</option>
                                </select>
                                <button style={BUTTON_STYLE} disabled={renderActive} title="go to this key" onClick={() => onApply(k)}>go</button>
                                <button style={ICON_BUTTON_STYLE} disabled={renderActive} title="remove" onClick={() => removeKey(index)}>✕</button>
                            </div>
                            {index < keys.length - 1 ? (
                                <div style={{ ...ROW_STYLE, paddingLeft: '24px', opacity: 0.85 }}>
                                    <span style={{ opacity: 0.6 }}>↓ frames</span>
                                    <input
                                        type="number"
                                        style={NUMBER_INPUT_STYLE}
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
            <div style={SECTION_STYLE}>
                <div style={ROW_STYLE}>
                    <span style={labelStyle}>preview</span>
                    <Slider
                        size="small"
                        sx={{ ...SLIDER_SX, flexGrow: 1, margin: '0 6px' }}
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
                <div style={ROW_STYLE}>
                    <button style={BUTTON_STYLE} disabled={!canRender || previewFrame <= 0} onClick={() => preview(previewFrame - 1)}>◂</button>
                    <button style={BUTTON_STYLE} disabled={!canRender || previewFrame >= track.totalFrames - 1} onClick={() => preview(previewFrame + 1)}>▸</button>
                    <span style={{ flexGrow: 1, opacity: 0.6, textAlign: 'right' }}>
                        {track.totalFrames} frames ≈ {durationSeconds.toFixed(1)} s @ {PREVIEW_FPS} fps
                    </span>
                </div>
                <div style={ROW_STYLE}>
                    <span style={labelStyle}>output</span>
                    <select
                        style={GROW_INPUT_STYLE}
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
                        <div style={{ color: ACCENT }}>
                            render {track.totalFrames} frames
                            {lastExportBytes ? ` (about ${formatMegabytes(lastExportBytes * track.totalFrames)})` : ''}
                        </div>
                        <ul style={{ margin: '4px 0', paddingLeft: '16px', opacity: 0.85 }}>
                            <li>every frame downloads as its own PNG file (globe_&lt;date-time&gt;_0000.png, ...) to the download folder, a new name for every render</li>
                            <li>the browser may ask once to allow multiple downloads, allow it, otherwise only the first frame arrives</li>
                            <li>if the browser asks where to save each file, turn that off in its download settings first</li>
                            <li>keep this tab visible while rendering, the browser slows down hidden tabs</li>
                        </ul>
                        <label style={{ ...ROW_STYLE, cursor: 'pointer', opacity: 0.85 }}>
                            <input type="checkbox" checked={renderNoticeSkip} onChange={e => setRenderNoticeSkip(e.target.checked)} />
                            <span>do not show again</span>
                        </label>
                        <div style={{ ...ROW_STYLE, justifyContent: 'flex-end' }}>
                            <button style={BUTTON_STYLE} onClick={() => setRenderNoticeOpen(false)}>cancel</button>
                            <button style={{ ...BUTTON_STYLE, borderColor: ACCENT, color: ACCENT }} onClick={confirmRender}>start rendering</button>
                        </div>
                    </div>
                ) : null}
                <div style={{ ...ROW_STYLE, marginTop: '4px' }}>
                    {renderActive
                        ? <button style={{ ...BUTTON_STYLE, flexGrow: 1 }} onClick={onStop}>stop rendering</button>
                        : <button style={{ ...BUTTON_STYLE, flexGrow: 1 }} disabled={!canRender || renderNoticeOpen} onClick={requestRender}>render {track.totalFrames} frames</button>
                    }
                    <button style={FIELD_BUTTON_STYLE} disabled={renderActive || keys.length === 0} onClick={exportKeys}>export</button>
                    <button style={FIELD_BUTTON_STYLE} disabled={renderActive} onClick={() => importRef.current?.click()}>import</button>
                    <input ref={importRef} type="file" accept="application/json,.json" style={{ display: 'none' }} onChange={importKeys} />
                </div>
                {renderProgressView}
            </div>

        </div>
    );

}

export default KeyframePanelComponent;

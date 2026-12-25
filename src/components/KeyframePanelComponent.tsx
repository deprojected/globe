import { Box, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, IconButton, LinearProgress, Menu, MenuItem } from "@mui/material";
import { ChangeEvent, ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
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
import { CaptureFrameUtil } from "../utils/CaptureFrameUtil";
import { ScreenshotUtil, TSequenceOutput } from "../utils/ScreenshotUtil";
import { useCaptureSize } from "../utils/useCaptureSize";
import { FONT_FAMILY } from "../utils/FontUtil";
import { PANEL_DIVIDER, PANEL_TEXT_DIM } from "../utils/ThemeUtil";
import { MoreIcon } from "./PanelIcons";
import { Pane, PaneLabel, PaneNote, PaneNumberField, PaneRow, PaneSection, PaneSelect, PaneSlider, PaneToggleChip } from "./PaneUi";
import { ACCENT } from "./panelStyles";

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
     * uploaded flights, keys can be generated along their routes
     */
    flights?: IFlightTrack[];
    /**
     * great circles and eclipses (stored ones, shown or not), keys can be generated along them like along flights (see PathUtil)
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
     * share of the terrain's relief, keys following a flight target its marker at its height on that scale (see FlightUtil.toAltitudeH)
     */
    reliefHeight: number;
    /**
     * the size of captured frames was chosen (its id, see CaptureFrameUtil.SIZES), the current one is that of the context
     */
    onCaptureSizeChange: (id: string) => void;
    /**
     * the field of view, taken into new keys
     */
    fov: number;
    /**
     * set the title of the frame info (edited in the view tab) to the path's name, and the subtitle to "follow", when keys are added along a path
     */
    onTitleChange: (title: string) => void;
    onSubtitleChange: (subtitle: string) => void;
    /**
     * a flight, great circle or eclipse chosen to follow in the content tab, by its id, a new count chooses again
     */
    followRequest?: { id: string, count: number };
    /**
     * a keyframes file dropped on the window, its keys replace the current ones, a new count imports again
     */
    importRequest?: { text: string, fileName: string, count: number };
    /**
     * where the preview and the render are shown, pinned below the tab (see PanelComponent's footers), in the tab while undefined
     */
    footerTarget?: HTMLElement | null;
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
 * keys along a path, at first
 */
const DEFAULT_PATH_KEYS = 10;
/**
 * frames from a key added from the view to the next one, and between the keys added along a path
 */
const VIEW_KEY_FRAMES = 60;
const PATH_KEY_FRAMES = 30;

type TAddMode = 'view' | 'path';

const CAMERA_MODES: { mode: TFlightCameraMode, label: string, title: string }[] = [
    { mode: 'behind', label: 'behind', title: 'follow from behind, looking along the path' },
    { mode: 'north', label: 'north up', title: 'follow with north up' },
    { mode: 'current', label: 'current', title: 'keep the camera of the view, only the time moves' },
];

const MONO_SX = { fontFamily: FONT_FAMILY, fontSize: '13px' };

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

/**
 * a segmented control of two choices
 */
function Segments<T extends string>(props: { value: T, options: { value: T, label: string }[], label: string, disabled?: boolean, onChange: (value: T) => void }) {
    const { value, options, label, disabled, onChange } = props;
    return (
        <Box role="group" aria-label={label} sx={{ display: 'flex', gap: '4px', mt: 2, p: '4px', background: '#22221f', border: '1px solid #33332f', borderRadius: '12px' }}>
            {options.map(option => (
                <Box
                    key={option.value}
                    component="button"
                    aria-pressed={option.value === value}
                    disabled={disabled}
                    onClick={() => onChange(option.value)}
                    sx={{
                        flex: 1, height: 40, border: 0, borderRadius: '9px', cursor: 'pointer', font: 'inherit', fontWeight: 500,
                        background: option.value === value ? '#3a3a33' : 'transparent', color: option.value === value ? '#f3dc80' : PANEL_TEXT_DIM,
                        '&:disabled': { opacity: 0.5, cursor: 'default' },
                    }}
                >{option.label}</Box>
            ))}
        </Box>
    );
}

/**
 * the capture tab of the panel: defining keys (instant, degS, camera) and rendering an interpolated frame sequence between them
 * rendered as dom (outside the webgl canvas), so it does not appear in captured frames
 *
 * @author deprojected
 * @since 04.12.2026
 */
function KeyframePanelComponent(props: IKeyframePanelProps) {

    const { instant, degS, renderProgress, getViewApi, onApply, onRender, onStop, flights = NO_FLIGHTS, greatCircles = NO_CIRCLES, eclipses = NO_ECLIPSES, onKeysChange, rotatingEarth, reliefHeight, fov, onCaptureSizeChange, onTitleChange, onSubtitleChange, followRequest, importRequest, footerTarget } = props;
    const renderActive = renderProgress?.active ?? false;
    const captureSize = useCaptureSize();

    const [keys, setKeys] = useState<IKeyframe[]>(KeyframeStorageUtil.load);
    const [addMode, setAddMode] = useState<TAddMode>('view');
    const [keysMenu, setKeysMenu] = useState<HTMLElement | null>(null);
    const [previewFrame, setPreviewFrame] = useState<number>(0);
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
        let cancelled = false;
        ScreenshotUtil.getVideoCodec(captureSize).then(codec => {
            if (!cancelled) {
                setVideoSupported(!!codec);
            }
        });
        return () => {
            cancelled = true;
        };
    }, [captureSize]);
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
    const [pathKeys, setPathKeys] = useState<number>(DEFAULT_PATH_KEYS);
    const [flightCamera, setFlightCamera] = useState<TFlightCameraMode>('behind');
    const [flightDistance, setFlightDistance] = useState<number>(0.6);
    const [flightTilt, setFlightTilt] = useState<number>(45);
    const [flightSide, setFlightSide] = useState<number>(0);
    // chosen in the content tab ("follow in capture")
    useEffect(() => {
        if (followRequest) {
            setPathId(followRequest.id);
            setAddMode('path');
        }
    }, [followRequest]);
    const selectedPath = keyPaths.find(p => p.id === pathId) ?? keyPaths[0];
    // an eclipse's track takes a while the first time, it is computed for the chosen path only
    const selectedTrack = useMemo(() => selectedPath?.toTrack(), [selectedPath]);
    const pathCamera: TFlightCameraMode = selectedPath?.fixedCamera ? 'current' : flightCamera;
    // the keys spread evenly from the start to the end of the path
    const pathSegments = Math.max(1, pathKeys - 1);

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
        return { instant, degS, fov, ...view };
    };

    const addKey = () => {
        const current = captureCurrent();
        if (current) {
            setKeys(prev => [...prev, { ...current, id: ObjectUtil.createId(), framesToNext: VIEW_KEY_FRAMES, mode: 'smooth' }]);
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
            // the simulated time between keys, the camera's heading is smoothed over half of it
            intervalMinutes: Math.max(1, (selectedTrack.end - selectedTrack.start) / pathSegments / 60000),
            segmentCount: pathSegments,
            totalFrames: pathSegments * PATH_KEY_FRAMES + 1,
            degS,
            cameraMode: pathCamera,
            distance: flightDistance,
            tilt: flightTilt,
            side: flightSide,
            currentView: view,
            rotatingEarth,
            reliefHeight,
            fov,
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
        file.text().then(text => importKeyText(text, file.name)).catch(error => NotificationUtil.error(`could not import ${file.name}: ${NotificationUtil.toMessage(error)}`, error));
    };
    /**
     * the keys of a keyframes file replace the current ones
     * @throws if the file is no json or holds no usable keyframes
     */
    const importKeyText = (text: string, fileName: string) => {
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
        NotificationUtil.info(`imported ${imported.length} keyframes from ${fileName}`);
    };
    // dropped on the window
    useEffect(() => {
        if (importRequest) {
            try {
                importKeyText(importRequest.text, importRequest.fileName);
            } catch (error) {
                NotificationUtil.error(`could not import ${importRequest.fileName}: ${NotificationUtil.toMessage(error)}`, error);
            }
        }
    }, [importRequest]); // eslint-disable-line react-hooks/exhaustive-deps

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

    const lastFrame = Math.max(0, track.totalFrames - 1);
    const seconds = (frames: number) => (frames / PREVIEW_FPS).toFixed(1);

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
            ? finishing ? 'completing video' : `${remaining !== undefined ? `about ${formatDuration(remaining)} left` : 'starting'} · the view is locked`
            : `${stopReason ?? 'stopped'} after ${formatDuration(elapsed)}`;
        return (
            <Box sx={{ mt: renderActive ? 0 : 1 }}>
                <Box sx={{ ...MONO_SX, display: 'flex', justifyContent: 'space-between', color: '#c9c6bf', mb: 1 }}>
                    <span>{renderActive ? `rendering ${video ? 'mp4' : 'png frames'}` : 'last render'}</span>
                    <span>{frame} / {totalFrames}</span>
                </Box>
                <LinearProgress
                    variant="determinate"
                    value={percent}
                    sx={{
                        height: 8,
                        borderRadius: 4,
                        backgroundColor: '#2a2a27',
                        '& .MuiLinearProgress-bar': { backgroundColor: renderActive ? ACCENT : 'rgba(255, 255, 255, 0.4)', transition: 'none' },
                    }}
                />
                <PaneRow>
                    <Box component="span" sx={{ ...MONO_SX, flex: 1, color: PANEL_TEXT_DIM }}>{status}</Box>
                    {renderActive ? <Button onClick={onStop} sx={{ borderColor: '#c8783c', color: '#f0a46a' }}>stop</Button> : null}
                </PaneRow>
                {fileNamePrefix ? (
                    <Box sx={{ ...MONO_SX, fontSize: '12px', color: PANEL_TEXT_DIM, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={encoder ? `encoder ${encoder} (constant quality: like ffmpeg's crf, lower is better; Mbit/s: the encoder does not support constant quality and uses this bitrate)` : undefined}>
                        {video ? `${fileNamePrefix}.mp4${!renderActive && stopReason !== 'complete' ? ' (discarded)' : ''}` : `${fileNamePrefix}_0000.png …`}{video && encoder ? ` · ${encoder}` : ''}
                    </Box>
                ) : null}
                {!renderActive && ffmpegCommand && frame > 0 ? (
                    <PaneRow>
                        <Box component="span" sx={{ flex: 1, fontSize: '12px', color: PANEL_TEXT_DIM }}>one png per frame, joined with ffmpeg in the download folder</Box>
                        <Button
                            title={ffmpegCommand}
                            onClick={() => navigator.clipboard.writeText(ffmpegCommand).then(
                                () => NotificationUtil.info('ffmpeg command copied'),
                                error => NotificationUtil.error('could not copy to the clipboard', error),
                            )}
                        >copy command</Button>
                    </PaneRow>
                ) : null}
            </Box>
        );
    })();

    const footer: ReactNode = (
        <Box>
            {renderActive ? renderProgressView : (
                <>
                    <PaneRow gap="6px">
                        <IconButton aria-label="previous frame" disabled={!canRender || previewFrame <= 0} onClick={() => preview(previewFrame - 1)}>◂</IconButton>
                        <PaneSlider
                            min={0}
                            max={lastFrame}
                            step={1}
                            value={previewFrame}
                            disabled={!canRender}
                            marks={track.keyFrames.map(value => ({ value }))}
                            aria-label="preview frame"
                            onChange={(_e, value) => setPreviewFrame(value as number)}
                            onChangeCommitted={(_e, value) => preview(value as number)}
                        />
                        <IconButton aria-label="next frame" disabled={!canRender || previewFrame >= lastFrame} onClick={() => preview(previewFrame + 1)}>▸</IconButton>
                        <Box component="span" sx={{ ...MONO_SX, width: 84, textAlign: 'right', color: PANEL_TEXT_DIM }}>{previewFrame} / {lastFrame}</Box>
                    </PaneRow>
                    <PaneRow gap="6px">
                        <PaneToggleChip
                            label="mp4"
                            on={renderOutput === 'mp4'}
                            disabled={videoSupported === false}
                            title={videoSupported === false ? 'this browser can not encode video' : 'one video file, encoded in the browser'}
                            onToggle={() => changeRenderOutput('mp4')}
                        />
                        <PaneToggleChip label="png" on={renderOutput === 'png'} title="one image per frame, to be joined with ffmpeg" onToggle={() => changeRenderOutput('png')} />
                        <Button
                            sx={{ flex: 1, borderColor: canRender ? ACCENT : undefined, color: canRender ? '#f3dc80' : undefined }}
                            disabled={!canRender}
                            title={`${track.totalFrames} frames ≈ ${seconds(track.totalFrames)} s at ${PREVIEW_FPS} fps`}
                            onClick={requestRender}
                        >render {track.totalFrames} frames</Button>
                    </PaneRow>
                    {renderProgressView}
                </>
            )}
        </Box>
    );

    return (
        <Pane>

            <Box sx={{ height: 8 }} />
            <PaneRow>
                <PaneLabel title="the size of screenshots, frames and videos, the dashed frame shows its shape; the field of view spans the shorter side">size</PaneLabel>
                <PaneSelect value={captureSize.id} disabled={renderActive} aria-label="size of screenshots, frames and videos" onChange={e => onCaptureSizeChange(e.target.value)}>
                    {CaptureFrameUtil.SIZES.map(({ id, width, height }) => <option key={id} value={id}>{`${id} · ${width} × ${height}`}</option>)}
                </PaneSelect>
            </PaneRow>

            <Segments<TAddMode>
                label="how to add keys"
                value={addMode}
                options={[{ value: 'view', label: 'from the view' }, { value: 'path', label: 'follow a path' }]}
                disabled={renderActive}
                onChange={setAddMode}
            />

            {addMode === 'view' ? (
                <>
                    <PaneNote>Set the time, curvature and camera in view, then store them as a key, {VIEW_KEY_FRAMES} frames after the last one.</PaneNote>
                    <Button fullWidth sx={{ mt: 1 }} disabled={renderActive} title="store the instant, curvature and camera of the view as a key" onClick={addKey}>+ add key from view</Button>
                </>
            ) : null}

            {/* keys along a path: a flight, a great circle or an eclipse (see PathUtil) */}
            {addMode === 'path' && !(selectedPath && selectedTrack) ? (
                <PaneNote>Nothing to follow yet: drop a flight, place a great circle or show an eclipse in content.</PaneNote>
            ) : null}
            {addMode === 'path' && selectedPath && selectedTrack ? (
                <>
                    <PaneRow>
                        <PaneLabel>follow</PaneLabel>
                        <PaneSelect value={selectedPath.id} disabled={renderActive} aria-label="the path to follow" title="the flight, great circle or eclipse the keys follow" onChange={e => setPathId(e.target.value)}>
                            {(['flights', 'great circles', 'eclipses'] as const).map(group => {
                                const paths = keyPaths.filter(p => p.group === group);
                                return paths.length > 0 ? (
                                    <optgroup key={group} label={group}>
                                        {paths.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
                                    </optgroup>
                                ) : null;
                            })}
                        </PaneSelect>
                    </PaneRow>
                    <PaneRow>
                        <PaneLabel title="keys spread evenly from the start to the end, more keys follow more closely">keys</PaneLabel>
                        <PaneNumberField label="keys along the path" min={2} max={500} step={1} value={pathKeys} disabled={renderActive} onChange={setPathKeys} />
                        <Box component="span" sx={{ color: PANEL_TEXT_DIM, fontSize: '13px' }}>spread evenly</Box>
                    </PaneRow>
                    {!selectedPath.timed ? <PaneNote>A great circle has no times of its own: its keys keep the current time.</PaneNote> : null}
                    <PaneSection title="camera" />
                    {selectedPath.fixedCamera ? (
                        <PaneNote>A lunar eclipse has nothing on the ground to follow: its keys only move the time, the camera stays where it is.</PaneNote>
                    ) : (
                        <>
                            <Box role="group" aria-label="camera" sx={{ display: 'flex', gap: '6px' }}>
                                {CAMERA_MODES.map(({ mode, label, title }) => (
                                    <PaneToggleChip key={mode} label={label} title={title} on={flightCamera === mode} disabled={renderActive} onToggle={() => setFlightCamera(mode)} />
                                ))}
                            </Box>
                            {flightCamera !== 'current' ? (
                                <>
                                    <PaneRow>
                                        <PaneLabel title="camera distance from what is followed">distance</PaneLabel>
                                        <PaneSlider min={0.05} max={3} step={0.05} value={flightDistance} disabled={renderActive} aria-label="distance" onChange={(_e, v) => setFlightDistance(v as number)} />
                                        <PaneNumberField label="distance" min={0.01} step={0.01} value={flightDistance} disabled={renderActive} onChange={setFlightDistance} />
                                    </PaneRow>
                                    <PaneRow>
                                        <PaneLabel title="0° looks straight down">tilt</PaneLabel>
                                        <PaneSlider min={0} max={85} step={5} value={flightTilt} disabled={renderActive} aria-label="tilt" onChange={(_e, v) => setFlightTilt(v as number)} />
                                        <PaneNumberField label="tilt in degrees" min={0} max={85} step={1} value={flightTilt} disabled={renderActive} onChange={setFlightTilt} />
                                    </PaneRow>
                                    <PaneRow>
                                        <PaneLabel title="degrees the view's center moves away from what is followed, at right angles to its direction: positive to the right (east with north up), negative to the left; the camera turns with it, so the whole route is seen from its side, bending like the great circle it approximately follows">side</PaneLabel>
                                        <PaneSlider min={-90} max={90} step={5} value={flightSide} disabled={renderActive} aria-label="side" onChange={(_e, v) => setFlightSide(v as number)} />
                                        <PaneNumberField label="side in degrees" min={-90} max={90} step={1} value={flightSide} disabled={renderActive} onChange={setFlightSide} />
                                    </PaneRow>
                                </>
                            ) : <PaneNote>The keys keep the camera of the view, only the time moves along the path.</PaneNote>}
                        </>
                    )}
                    <Button fullWidth sx={{ mt: 1.5 }} disabled={renderActive} title="append keys that follow the chosen flight, great circle or eclipse to the existing keys" onClick={addPathKeys}>+ add {pathSegments + 1} keys</Button>
                    <PaneNote>Appended to the keys below, {PATH_KEY_FRAMES} frames apart, at curvature {degS.toFixed(1)}°. The title becomes the path's name.</PaneNote>
                </>
            ) : null}

            {/* key list */}
            <Box sx={{ display: 'flex', alignItems: 'center', mt: '14px' }}>
                <Box sx={{ flex: 1 }}><PaneSection title={`keys · ${keys.length}`} /></Box>
                <IconButton aria-label="export, import, remove all keys" title="export, import, remove all keys" onClick={e => setKeysMenu(e.currentTarget)}><MoreIcon fontSize="small" /></IconButton>
            </Box>
            <Menu anchorEl={keysMenu} open={!!keysMenu} onClose={() => setKeysMenu(null)}>
                <MenuItem disabled={renderActive || keys.length === 0} onClick={() => { setKeysMenu(null); exportKeys(); }}>export keys</MenuItem>
                <MenuItem disabled={renderActive} onClick={() => { setKeysMenu(null); importRef.current?.click(); }}>import keys…</MenuItem>
                <MenuItem disabled={renderActive || keys.length === 0} onClick={() => { setKeysMenu(null); removeAllKeys(); }}>remove all keys (export first to keep them)</MenuItem>
            </Menu>
            <input ref={importRef} type="file" accept="application/json,.json" style={{ display: 'none' }} onChange={importKeys} />

            {keys.length > 1 ? (
                <Box sx={{ borderBottom: `1px solid ${PANEL_DIVIDER}`, pb: '6px' }}>
                    <PaneRow>
                        <PaneLabel title="the frames of the whole sequence, a new total scales the frames between all keys alike">total</PaneLabel>
                        <PaneNumberField label="total frames, scales the frames between the keys" min={keys.length} step={1} value={track.totalFrames} width={84} disabled={renderActive} onChange={total => setKeys(prev => KeyframeUtil.scaleFrames(prev, total))} />
                        <Box component="span" sx={{ ...MONO_SX, color: PANEL_TEXT_DIM }}>frames · {seconds(track.totalFrames)} s</Box>
                        <Box component="span" sx={{ ml: 'auto', fontSize: '12px', color: PANEL_TEXT_DIM }}>scales all</Box>
                    </PaneRow>
                </Box>
            ) : null}
            {keys.length === 0 ? <PaneNote>No keys yet: add one from the view or follow a path.</PaneNote> : null}
            {keys.map((k, index) => {
                const isEnd = index === 0 || index === keys.length - 1;
                const mode = isEnd ? 'stop' : k.mode;
                return (
                    <Box key={k.id}>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: '4px', minHeight: 44, borderBottom: `1px solid ${PANEL_DIVIDER}` }}>
                            <Box component="span" sx={{ ...MONO_SX, width: 28, flex: 'none', color: PANEL_TEXT_DIM }}>#{index + 1}</Box>
                            <Box
                                component="button"
                                disabled={renderActive}
                                title={`go to this key: camera ${k.position.map(v => v.toFixed(2)).join(', ')} → ${k.target.map(v => v.toFixed(2)).join(', ')}`}
                                onClick={() => onApply(k)}
                                sx={{ ...MONO_SX, flex: 1, minWidth: 0, height: 44, textAlign: 'left', background: 'transparent', border: 0, p: 0, color: 'inherit', cursor: 'pointer', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', '&:disabled': { cursor: 'default', opacity: 0.6 } }}
                            >
                                {formatInstant(k.instant).substring(5)} · {k.degS.toFixed(1)}°{k.flight ? ` · ${k.flight}` : ''}
                            </Box>
                            <PaneToggleChip
                                label={mode}
                                on={mode === 'smooth'}
                                disabled={isEnd || renderActive}
                                title={isEnd ? 'the first and the last key always stop' : 'smooth: pass through, stop: ease in and out'}
                                onToggle={() => changeKey(index, { mode: (mode === 'smooth' ? 'stop' : 'smooth') as TKeyframeMode })}
                            />
                            <IconButton aria-label={`remove key ${index + 1}`} title="remove this key" disabled={renderActive} onClick={() => removeKey(index)}>✕</IconButton>
                        </Box>
                        {index < keys.length - 1 ? (
                            <Box sx={{ ...MONO_SX, display: 'flex', alignItems: 'center', gap: '8px', py: '4px', pl: '28px', color: PANEL_TEXT_DIM, borderBottom: `1px solid ${PANEL_DIVIDER}` }}>
                                ↓
                                <PaneNumberField label={`frames from key ${index + 1} to the next`} min={1} step={1} value={KeyframeUtil.getSegmentFrames(k)} width={72} disabled={renderActive} onChange={framesToNext => changeKey(index, { framesToNext })} />
                                <span>frames · {seconds(KeyframeUtil.getSegmentFrames(k))} s</span>
                                <Box component="span" sx={{ ml: 'auto' }} title="simulated minutes per frame">{Math.round((keys[index + 1].instant - k.instant) / 60000 / KeyframeUtil.getSegmentFrames(k) * 100) / 100} min/f</Box>
                            </Box>
                        ) : null}
                    </Box>
                );
            })}

            {footerTarget ? createPortal(footer, footerTarget) : <Box sx={{ mt: 2 }}>{footer}</Box>}

            <Dialog open={renderNoticeOpen} onClose={() => setRenderNoticeOpen(false)} slotProps={{ paper: { sx: { maxWidth: 420 } } }}>
                <DialogTitle sx={{ fontSize: '17px' }}>
                    render {track.totalFrames} frames{lastExportBytes ? ` (about ${formatMegabytes(lastExportBytes * track.totalFrames)})` : ''}
                </DialogTitle>
                <DialogContent sx={{ fontSize: '14px', lineHeight: 1.5 }}>
                    <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
                        <li>every frame downloads as its own PNG file (globe_&lt;date-time&gt;_0000.png, ...) to the download folder, a new name for every render</li>
                        <li>the browser may ask once to allow multiple downloads, allow it, otherwise only the first frame arrives</li>
                        <li>if the browser asks where to save each file, turn that off in its download settings first</li>
                        <li>keep this tab visible while rendering, the browser slows down hidden tabs</li>
                    </Box>
                    <FormControlLabel sx={{ mt: 1 }} control={<Checkbox checked={renderNoticeSkip} onChange={e => setRenderNoticeSkip(e.target.checked)} />} label="do not show again" />
                </DialogContent>
                <DialogActions sx={{ px: 3, pb: 2 }}>
                    <Button onClick={() => setRenderNoticeOpen(false)}>cancel</Button>
                    <Button sx={{ borderColor: ACCENT, color: '#f3dc80' }} onClick={confirmRender}>start rendering</Button>
                </DialogActions>
            </Dialog>

        </Pane>
    );

}

export default KeyframePanelComponent;

import { LinearProgress, Slider } from "@mui/material";
import { ChangeEvent, KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { IKeyframe, IKeyframeSample, IKeyframeTrack, TKeyframeMode, TVec3 } from "../utils/IKeyframe";
import { KeyframeUtil } from "../utils/KeyframeUtil";
import { ObjectUtil } from "../utils/ObjectUtil";
import { IViewApi } from "./types/IControlsProps";

const STORAGE_KEY = 'globe.keyframes.v1';
const DEFAULT_FRAMES = 120;
const PREVIEW_FPS = 30;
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
    onRender: (track: IKeyframeTrack) => void;
    onStop: () => void;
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
    }));
};

const loadKeys = (): IKeyframe[] => {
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
    maxHeight: 'calc(100% - 24px)',
    overflowY: 'auto',
    padding: '8px 10px',
    backgroundColor: 'rgba(30, 30, 28, 0.85)',
    border: '1px solid rgba(255, 255, 255, 0.15)',
    borderRadius: '4px',
    color: '#e6e6e6',
    fontFamily: 'Consolas, "Courier New", monospace',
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

    const { instant, degS, renderProgress, getViewApi, onApply, onRender, onStop } = props;
    const renderActive = renderProgress?.active ?? false;

    const [keys, setKeys] = useState<IKeyframe[]>(loadKeys);
    const [defaultFrames, setDefaultFrames] = useState<number>(DEFAULT_FRAMES);
    const [previewFrame, setPreviewFrame] = useState<number>(0);
    const [collapsed, setCollapsed] = useState<boolean>(false);

    // degS is edited locally and applied on commit, since every change rebuilds the globe geometry
    const [degSInput, setDegSInput] = useState<string>(degS.toFixed(2));
    const [degSSlider, setDegSSlider] = useState<number>(degS);
    useEffect(() => {
        setDegSInput(degS.toFixed(2));
        setDegSSlider(degS);
    }, [degS]);

    const importRef = useRef<HTMLInputElement>(null);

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
                    setAzimuthInput(current.azimuth.toFixed(1));
                    setPolarInput(current.polar.toFixed(1));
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

    useEffect(() => {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(keys));
    }, [keys]);

    const track = useMemo(() => KeyframeUtil.createTrack(keys), [keys]);
    const canRender = keys.length >= 2 && !renderActive;

    useEffect(() => {
        setPreviewFrame(frame => Math.min(frame, Math.max(0, track.totalFrames - 1)));
    }, [track]);

    const applyDegS = (value: number) => {
        if (Number.isFinite(value)) {
            onApply({ degS: Math.max(KeyframeUtil.DEG_S_MIN, Math.min(KeyframeUtil.DEG_S_MAX, value)) });
        } else {
            setDegSInput(degS.toFixed(2));
        }
    };

    const captureCurrent = (): IKeyframeSample | undefined => {
        const view = getViewApi()?.getView();
        if (!view) {
            console.warn('camera not available yet');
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

    const updateKey = (index: number) => {
        const current = captureCurrent();
        if (current) {
            setKeys(prev => prev.map((k, i) => i === index ? { ...k, ...current } : k));
        }
    };

    const changeKey = (index: number, change: Partial<IKeyframe>) => {
        setKeys(prev => prev.map((k, i) => i === index ? { ...k, ...change } : k));
    };

    const moveKey = (index: number, offset: number) => {
        setKeys(prev => {
            const target = index + offset;
            if (target < 0 || target >= prev.length) {
                return prev;
            }
            const next = [...prev];
            [next[index], next[target]] = [next[target], next[index]];
            return next;
        });
    };

    const removeKey = (index: number) => {
        setKeys(prev => prev.filter((_k, i) => i !== index));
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
            const imported = sanitizeKeys(JSON.parse(text));
            console.log(`📂 imported ${imported.length} keyframes`);
            setKeys(imported);
        }).catch(error => console.error('failed to import keyframes', error));
    };

    const blurOnEnter = (e: KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Enter') {
            e.currentTarget.blur();
        }
    };

    const durationSeconds = track.totalFrames / PREVIEW_FPS;

    const renderProgressView = (() => {
        if (!renderProgress) {
            return null;
        }
        const { frame, totalFrames, startedAt, stopReason } = renderProgress;
        const percent = totalFrames > 0 ? Math.min(100, frame / totalFrames * 100) : 0;
        const elapsed = Date.now() - startedAt;
        const remaining = frame > 0 ? elapsed / frame * (totalFrames - frame) : undefined;
        const status = renderActive
            ? `${remaining !== undefined ? `~${formatDuration(remaining)} left` : 'starting'}`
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
            </div>
        );
    })();

    if (collapsed) {
        return (
            <div style={{ ...panelStyle, width: renderActive ? panelStyle.width : 'auto' }}>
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
                    step={0.01}
                    value={degSSlider}
                    disabled={renderActive}
                    onChange={(_e, value) => {
                        setDegSSlider(value as number);
                        setDegSInput((value as number).toFixed(2));
                    }}
                    onChangeCommitted={(_e, value) => applyDegS(value as number)}
                />
                <input
                    type="number"
                    style={{ ...inputStyle, width: '58px' }}
                    min={KeyframeUtil.DEG_S_MIN}
                    max={KeyframeUtil.DEG_S_MAX}
                    step={0.01}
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
                    style={{ ...inputStyle, width: '58px' }}
                    min={-180}
                    max={180}
                    step={0.1}
                    value={azimuthInput}
                    disabled={renderActive}
                    onFocus={() => anglesEditingRef.current = true}
                    onChange={e => setAzimuthInput(e.target.value)}
                    onBlur={() => {
                        anglesEditingRef.current = false;
                        applyAngles({ azimuth: parseFloat(azimuthInput) });
                        setAzimuthInput(angles.azimuth.toFixed(1));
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
                    style={{ ...inputStyle, width: '58px' }}
                    min={POLAR_MIN_DEG}
                    max={POLAR_MAX_DEG}
                    step={0.1}
                    value={polarInput}
                    disabled={renderActive}
                    onFocus={() => anglesEditingRef.current = true}
                    onChange={e => setPolarInput(e.target.value)}
                    onBlur={() => {
                        anglesEditingRef.current = false;
                        applyAngles({ polar: parseFloat(polarInput) });
                        setPolarInput(angles.polar.toFixed(1));
                    }}
                    onKeyDown={blurOnEnter}
                />
            </div>
            <div style={rowStyle}>
                <span style={labelStyle}>view</span>
                <span style={{ flexGrow: 1, opacity: 0.6 }}>current camera</span>
                <span style={{ opacity: 0.6 }}>frames</span>
                <input
                    type="number"
                    style={{ ...inputStyle, width: '48px' }}
                    min={1}
                    value={defaultFrames}
                    title="frames to the next key, for newly added keys"
                    onChange={e => setDefaultFrames(Math.max(1, Math.round(Number(e.target.value)) || 1))}
                />
                <button style={buttonStyle} disabled={renderActive} onClick={addKey}>add key</button>
            </div>

            {/* key list */}
            <div style={sectionStyle}>
                {keys.length === 0 ? <div style={{ opacity: 0.6 }}>no keys yet, set up a view and press "add key"</div> : null}
                {keys.map((k, index) => {
                    const isEnd = index === 0 || index === keys.length - 1;
                    return (
                        <div key={k.id}>
                            <div style={rowStyle}>
                                <span style={{ opacity: 0.6, width: '18px' }}>#{index + 1}</span>
                                <span style={{ flexGrow: 1 }} title={`camera ${k.position.map(v => v.toFixed(2)).join(', ')} → ${k.target.map(v => v.toFixed(2)).join(', ')}`}>
                                    {formatInstant(k.instant)} · {k.degS.toFixed(1)}°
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
                                <button style={buttonStyle} disabled={renderActive} title="overwrite with the current instant, curvature and camera" onClick={() => updateKey(index)}>set</button>
                                <button style={buttonStyle} disabled={renderActive || index === 0} title="move up" onClick={() => moveKey(index, -1)}>↑</button>
                                <button style={buttonStyle} disabled={renderActive || index === keys.length - 1} title="move down" onClick={() => moveKey(index, 1)}>↓</button>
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
                <div style={{ ...rowStyle, marginTop: '4px' }}>
                    {renderActive
                        ? <button style={{ ...buttonStyle, flexGrow: 1 }} onClick={onStop}>stop rendering</button>
                        : <button style={{ ...buttonStyle, flexGrow: 1 }} disabled={!canRender} onClick={() => onRender(track)}>render {track.totalFrames} frames</button>
                    }
                    <button style={buttonStyle} disabled={renderActive || keys.length === 0} onClick={exportKeys}>export</button>
                    <button style={buttonStyle} disabled={renderActive} onClick={() => importRef.current?.click()}>import</button>
                    <input ref={importRef} type="file" accept="application/json,.json" style={{ display: 'none' }} onChange={importKeys} />
                </div>
                {renderProgressView}
            </div>

        </div>
    );

}

export default KeyframePanelComponent;

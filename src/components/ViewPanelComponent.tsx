import { Slider } from "@mui/material";
import { CenterViewUtil } from "../utils/CenterViewUtil";
import { EclipticTiltUtil } from "../utils/EclipticTiltUtil";
import { KeyboardEvent, useEffect, useRef, useState } from "react";
import { IKeyframeSample } from "../utils/IKeyframe";
import { KeyframeUtil } from "../utils/KeyframeUtil";
import { IViewApi } from "./types/IControlsProps";
import { ILayerSettings, TLayerKey } from "./types/ILayerSettings";
import { usePanelCollapsed } from "../utils/usePanelCollapsed";
import { COLLAPSED_PANEL_STYLE } from "./collapsedPanelStyle";
import { FONT_FAMILY } from "../utils/FontUtil";

const RAD_TO_DEG = 180 / Math.PI;
const DEG_TO_RAD = Math.PI / 180;
/**
 * keep the polar angle off the poles, where the azimuth is undefined (and orbit controls flip)
 */
const POLAR_MIN_DEG = 0.1;
const POLAR_MAX_DEG = 179.9;

const LAYER_LABELS: { key: TLayerKey, label: string }[] = [
    { key: 'terminator', label: 'terminator' },
    { key: 'atmosphere', label: 'atmosphere' },
    { key: 'axis', label: 'axis' },
    { key: 'rotation', label: 'rotation' },
];

interface IOrbitAngles {
    azimuth: number; // degrees, -180 .. 180
    polar: number; // degrees, 0 .. 180
}

export interface IViewPanelProps {
    /**
     * current instant and degS of the scene
     */
    instant: number;
    degS: number;
    /**
     * true while a keyframe sequence renders, the view can not be changed then
     */
    renderActive: boolean;
    /**
     * camera access, undefined until the canvas has mounted
     */
    getViewApi: () => IViewApi | undefined;
    /**
     * apply (parts of) a state to the scene, without capturing
     */
    onApply: (state: Partial<IKeyframeSample>) => void;
    layers: ILayerSettings;
    onLayersChange: (layers: ILayerSettings) => void;
}

/**
 * instant as value of a datetime-local input, interpreted as utc
 */
const toInputValue = (instant: number): string => new Date(instant).toISOString().substring(0, 16);
const fromInputValue = (value: string): number | undefined => {
    const instant = Date.parse(`${value}:00Z`);
    return Number.isFinite(instant) ? instant : undefined;
};

const panelStyle: React.CSSProperties = {
    position: 'absolute',
    top: '12px',
    left: '12px',
    width: '360px',
    maxHeight: 'calc(50% - 24px)', // the layers panel takes the lower half
    overflowY: 'auto',
    padding: '8px 10px',
    backgroundColor: 'rgba(30, 30, 28, 0.85)',
    border: '1px solid rgba(255, 255, 255, 0.15)',
    borderRadius: '4px',
    color: '#e6e6e6',
    fontFamily: FONT_FAMILY,
    fontSize: '11px',
    lineHeight: '17px',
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
/**
 * curvature, azimuth and polar share one width
 * FIELD_HEIGHT is the height of every input, dropdown and button of the panel (as in the layers panel)
 */
const FIELD_WIDTH = '58px';
const FIELD_HEIGHT = '20px';
const inputStyle: React.CSSProperties = {
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    border: '1px solid rgba(255, 255, 255, 0.2)',
    borderRadius: '2px',
    color: '#e6e6e6',
    fontFamily: 'inherit',
    fontSize: '11px',
    padding: '1px 4px',
    colorScheme: 'dark',
    height: FIELD_HEIGHT,
    boxSizing: 'border-box',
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
const numberInputStyle: React.CSSProperties = {
    ...inputStyle,
    width: FIELD_WIDTH,
    height: FIELD_HEIGHT,
    boxSizing: 'border-box',
};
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
 * ui for the current view: instant, curvature, camera angles and layer visibility
 * rendered as dom (outside the webgl canvas), so it does not appear in captured frames
 *
 * @author deprojected
 * @since 05.12.2026
 */
function ViewPanelComponent(props: IViewPanelProps) {

    const { instant, degS, renderActive, getViewApi, onApply, layers, onLayersChange } = props;

    const [collapsed, setCollapsed, zIndex] = usePanelCollapsed('view');

    // degS is edited locally and applied on commit, since every change rebuilds the globe geometry
    const [degSInput, setDegSInput] = useState<string>(degS.toFixed(DECIMALS));
    const [degSSlider, setDegSSlider] = useState<number>(degS);
    useEffect(() => {
        setDegSInput(degS.toFixed(DECIMALS));
        setDegSSlider(degS);
    }, [degS]);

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
     * center the globe in the view (panning moves it away), azimuth, polar and distance stay the same
     * the target goes back to the globe's center, for a tilted flat or curved display it is then moved along the ground until the outline is centered on screen (see CenterViewUtil)
     * centering works in the geographic frame, which is turned in the scene (see EclipticTiltUtil)
     */
    const centerView = () => {
        const viewApi = getViewApi();
        const view = viewApi?.getView();
        if (!viewApi || !view) {
            return;
        }
        const tilt = EclipticTiltUtil.toQuaternion(instant, degS, layers.rotation);
        const local = EclipticTiltUtil.toLocalView(view, tilt);
        viewApi.setView(EclipticTiltUtil.toSceneView(CenterViewUtil.toCenteredView(local.position, local.target, degS), tilt));
    };

    /**
     * rotate the camera around the target, keeping the distance
     * a centered view (see centerView) rotates around the globe's center and stays centered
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
        // a centered view stays centered: the angles turn around the globe's center, then the outline is centered again
        // (after "center" the target of a tilted flat disk is off the globe's center, turning around it would swing the disk)
        const tilt = EclipticTiltUtil.toQuaternion(instant, degS, layers.rotation);
        const local = EclipticTiltUtil.toLocalView(view, tilt);
        if (CenterViewUtil.isCentered(local.position, local.target, degS)) {
            const orbited = EclipticTiltUtil.toLocalView({ position: KeyframeUtil.fromOrbit([0, 0, 0], orbit[0], polar, azimuth), target: [0, 0, 0] }, tilt);
            viewApi.setView(EclipticTiltUtil.toSceneView(CenterViewUtil.toCenteredView(orbited.position, orbited.target, degS), tilt));
            return;
        }
        viewApi.setView({
            position: KeyframeUtil.fromOrbit(view.target, orbit[0], polar, azimuth),
            target: view.target,
        });
    };

    /**
     * switch a display setting
     * switching the rotation turns the globe around the vertical (see EclipticTiltUtil.toQuaternion), the camera is turned along, so the view looks the same
     * the camera moves before the scene updates, both are drawn in the same next frame
     */
    const changeLayer = (key: TLayerKey, value: boolean) => {
        const viewApi = getViewApi();
        const view = viewApi?.getView();
        if (key === 'rotation' && viewApi && view && value !== layers.rotation) {
            const local = EclipticTiltUtil.toLocalView(view, EclipticTiltUtil.toQuaternion(instant, degS, layers.rotation));
            viewApi.setView(EclipticTiltUtil.toSceneView(local, EclipticTiltUtil.toQuaternion(instant, degS, value)));
        }
        onLayersChange({ ...layers, [key]: value });
    };

    const applyDegS = (value: number) => {
        if (Number.isFinite(value)) {
            onApply({ degS: Math.max(KeyframeUtil.DEG_S_MIN, Math.min(KeyframeUtil.DEG_S_MAX, roundDecimals(value))) });
            // the field shows the rounded value even if the curvature did not change (i.e. 120.04 typed while at 120.0)
            setDegSInput(roundDecimals(value).toFixed(DECIMALS));
        } else {
            setDegSInput(degS.toFixed(DECIMALS));
        }
    };

    const blurOnEnter = (e: KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Enter') {
            e.currentTarget.blur();
        }
    };

    if (collapsed) {
        return (
            <div style={{ ...panelStyle, ...COLLAPSED_PANEL_STYLE, zIndex }}>
                <button style={buttonStyle} onClick={() => setCollapsed(false)}>view ▾</button>
            </div>
        );
    }

    return (
        <div style={{ ...panelStyle, zIndex }}>

            <div style={{ ...rowStyle, justifyContent: 'space-between' }}>
                <span>view</span>
                <button style={buttonStyle} onClick={() => setCollapsed(true)} title="collapse">▴</button>
            </div>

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
                <span style={labelStyle}>target</span>
                <button
                    style={fieldButtonStyle}
                    disabled={renderActive}
                    title="center the globe in the view: the camera target goes back to the globe's center (right drag moves it away), a tilted flat disk is moved until its outline is centered on screen"
                    onClick={centerView}
                >center</button>
            </div>

            {/* display settings are not part of keys, they apply to every frame */}
            <div style={{ ...sectionStyle, userSelect: 'none' }}>
                <div style={{ ...rowStyle, alignItems: 'flex-start' }}>
                    <span style={{ ...labelStyle, lineHeight: '22px' }} title="not stored in keys, applies to every rendered frame">display</span>
                    {/* the checkboxes wrap onto a second line rather than widening the panel */}
                    <div style={{ display: 'flex', flexWrap: 'wrap', columnGap: '12px', minWidth: 0 }}>
                        {LAYER_LABELS.map(({ key, label }) => (
                            <label key={key} style={{ ...rowStyle, gap: '4px', cursor: 'pointer' }}>
                                <input
                                    type="checkbox"
                                    style={{ accentColor: '#e6c84a', margin: 0, cursor: 'pointer' }}
                                    checked={layers[key]}
                                    onChange={e => changeLayer(key, e.target.checked)}
                                />
                                <span style={{ opacity: layers[key] ? 1 : 0.6 }}>{label}</span>
                            </label>
                        ))}
                    </div>
                </div>
            </div>

        </div>
    );

}

export default ViewPanelComponent;

import { Slider } from "@mui/material";
import { CenterViewUtil } from "../utils/CenterViewUtil";
import { EclipticTiltUtil } from "../utils/EclipticTiltUtil";
import { KeyboardEvent, useEffect, useRef, useState } from "react";
import { IKeyframeSample } from "../utils/IKeyframe";
import { KeyframeUtil } from "../utils/KeyframeUtil";
import { IViewApi } from "./types/IControlsProps";
import { ILayerSettings, TLayerAmountKey, TLayerKey } from "./types/ILayerSettings";
import { useWindIndex, WindUtil } from "../utils/WindUtil";
import { IStyle, IStyleState } from "../utils/StyleUtil";
import { ISceneSelection } from "../utils/SceneSelectUtil";
import StyleSectionComponent from "./StyleSectionComponent";
import StyleItemsComponent from "./StyleItemsComponent";
import { usePanelCollapsed } from "../utils/usePanelCollapsed";
import { BUTTON_STYLE, CHECKBOX_STYLE, COLLAPSED_PANEL_STYLE, COLOR_INPUT_STYLE, CONTROL_HEIGHT, ICON_BUTTON_STYLE, INPUT_STYLE, NUMBER_INPUT_STYLE, PANEL_STYLE, ROW_STYLE, SECTION_STYLE, SLIDER_SX, toRowTitleStyle } from "./panelStyles";

/**
 * a crosshair drawn with lines in the color of the text, for the center button, the size of the capture panel's camera icon
 */
const CenterIcon = () => (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" aria-hidden="true">
        <circle cx="8" cy="8" r="4.5" />
        <path d="M8 1 v3 M8 12 v3 M1 8 h3 M12 8 h3" />
        <circle cx="8" cy="8" r="0.9" fill="currentColor" stroke="none" />
    </svg>
);

const RAD_TO_DEG = 180 / Math.PI;
const DEG_TO_RAD = Math.PI / 180;
/**
 * keep the polar angle off the poles, where the azimuth is undefined (and orbit controls flip)
 */
const POLAR_MIN_DEG = 0.1;
const POLAR_MAX_DEG = 179.9;
/**
 * the polar angle is shown as an elevation, the camera's height above the scene's horizontal plane: 90 looking straight down, 0 level, -90 looking straight up (as on the frame info's scale, see FrameInfoUtil)
 * the horizontal plane is the ecliptic on the globe (see EclipticTiltUtil), the equator on the flat disc, so this is not a geographic latitude
 */
const ELEVATION_MIN_DEG = 90 - POLAR_MAX_DEG;
const ELEVATION_MAX_DEG = 90 - POLAR_MIN_DEG;
const toElevation = (polar: number) => 90 - polar;
const toPolar = (elevation: number) => 90 - elevation;

/**
 * the display checkboxes, the rotation is not among them: it changes how the globe moves rather than what is drawn, its checkbox has a row of its own
 */
const LAYER_LABELS: { key: TLayerKey, label: string }[] = [
    { key: 'dayNight', label: 'day / night' },
    { key: 'terminator', label: 'terminator' },
    { key: 'atmosphere', label: 'atmosphere' },
    { key: 'axis', label: 'axis' },
    { key: 'storms', label: 'storms' },
];

/**
 * the display sliders, in percent
 */
const AMOUNT_LABELS: { key: TLayerAmountKey, label: string, title: string }[] = [
    { key: 'reliefHeight', label: 'relief', title: 'height of the terrain, scaled around sea level (100 % is already exaggerated, about 11 times)' },
    { key: 'reliefShading', label: 'shading', title: 'light and shadow on the slopes of the terrain' },
    { key: 'wash', label: 'wash', title: 'the color image washed out towards a faint base of the wash color' },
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
    /**
     * what a style decides about (see StyleUtil), the look and the visibility of the content are edited here
     */
    styleState: IStyleState;
    onStyleStateChange: (change: Partial<IStyleState>) => void;
    /**
     * what could not be stored in the browser (i.e. "eclipses"), lost on reload
     */
    unstored: string[];
    /**
     * an eclipse clicked on the globe, chosen in the style's items (the panel and the section open)
     */
    selectRequest?: ISceneSelection & { count: number };
    /**
     * the color of the wind's particles where a level sets none, by the base (see WindUtil.toTrailColor)
     */
    windAutoColor: number;
    onApplyStyle: (style: IStyle) => void;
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
    ...PANEL_STYLE,
    top: '12px',
    left: '12px',
    maxHeight: 'calc(50% - 24px)', // the content panel takes the lower half
};
const labelStyle = toRowTitleStyle('60px');
/**
 * checkboxes start where the slider tracks above them start (the sliders have a margin of this width, so their thumbs stay inside the row)
 */
const CHECKBOX_INSET = '6px';
/**
 * curvature, azimuth and polar are shown and applied with one decimal
 */
const DECIMALS = 1;
const toCssColor = (color: number): string => `#${color.toString(16).padStart(6, '0')}`;
const fromCssColor = (color: string): number => parseInt(color.substring(1), 16);
const roundDecimals = (value: number): number => Math.round(value * 10 ** DECIMALS) / 10 ** DECIMALS;


/**
 * ui for the current view: instant, curvature, camera angles and layer visibility
 * rendered as dom (outside the webgl canvas), so it does not appear in captured frames
 *
 * @author deprojected
 * @since 05.12.2026
 */
/**
 * a number field in percent for a value 0..1, next to its slider, as wide as the fields of curvature and camera angles
 * edited locally, applied on blur or enter (clamped to 0..100, whole percent), the slider's changes show while not editing
 */
function PercentField(props: { value: number, onChange: (value: number) => void }) {
    const { value, onChange } = props;
    const [input, setInput] = useState<string>(String(Math.round(value * 100)));
    const editingRef = useRef<boolean>(false);
    useEffect(() => {
        if (!editingRef.current) {
            setInput(String(Math.round(value * 100)));
        }
    }, [value]);
    return (
        <input
            type="number"
            style={NUMBER_INPUT_STYLE}
            min={0}
            max={100}
            step={5}
            value={input}
            onFocus={() => editingRef.current = true}
            onChange={e => setInput(e.target.value)}
            onBlur={() => {
                editingRef.current = false;
                const parsed = parseFloat(input);
                if (Number.isFinite(parsed)) {
                    const percent = Math.max(0, Math.min(100, Math.round(parsed)));
                    onChange(percent / 100);
                    setInput(String(percent));
                } else {
                    setInput(String(Math.round(value * 100)));
                }
            }}
            onKeyDown={e => {
                if (e.key === 'Enter') {
                    e.currentTarget.blur();
                }
            }}
        />
    );
}

function ViewPanelComponent(props: IViewPanelProps) {

    const { instant, degS, renderActive, getViewApi, onApply, layers, onLayersChange, styleState, onStyleStateChange, unstored, selectRequest, windAutoColor, onApplyStyle } = props;

    // the storms can only be switched where the wind was fetched with the reflectivity (see WindUtil)
    const windIndex = useWindIndex();

    const [collapsed, setCollapsed, zIndex] = usePanelCollapsed('view');
    // an element clicked on the globe opens the panel, its style section shows it
    useEffect(() => {
        if (selectRequest) {
            setCollapsed(false);
        }
    }, [selectRequest]); // eslint-disable-line react-hooks/exhaustive-deps

    // degS is edited locally and applied on commit, since every change rebuilds the globe geometry
    const [degSInput, setDegSInput] = useState<string>(degS.toFixed(DECIMALS));
    const [degSSlider, setDegSSlider] = useState<number>(degS);
    // a new degS from outside resets the local values, during render rather than in an effect, so there is no extra render with stale values
    const [prevDegS, setPrevDegS] = useState<number>(degS);
    if (degS !== prevDegS) {
        setPrevDegS(degS);
        setDegSInput(degS.toFixed(DECIMALS));
        setDegSSlider(degS);
    }

    // camera angles around the target, kept in sync with the camera (mouse, keys, preview, render)
    const [angles, setAngles] = useState<IOrbitAngles>({ azimuth: 0, polar: 90 });
    const [azimuthInput, setAzimuthInput] = useState<string>('0.0');
    const [elevationInput, setElevationInput] = useState<string>('0.0');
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
                    setElevationInput(toElevation(current.polar).toFixed(DECIMALS));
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
     * switching the rotation turns the globe (see EclipticTiltUtil.toQuaternion), the camera is turned along, so the view looks the same apart from a slight roll of the horizon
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

    // the center button, in the panel's header and next to the open button of the collapsed panel, as the capture panel's screenshot button
    const centerButton = (
        <button
            style={{ ...ICON_BUTTON_STYLE, height: CONTROL_HEIGHT }}
            disabled={renderActive}
            title="center the globe in the view: the camera target goes back to the globe's center (right drag moves it away), a tilted flat disk is moved until its outline is centered on screen"
            aria-label="center"
            onClick={centerView}
        >
            <CenterIcon />
        </button>
    );

    if (collapsed) {
        return (
            <div style={{ ...panelStyle, ...COLLAPSED_PANEL_STYLE, gap: '4px', zIndex }}>
                {centerButton}
                <button style={BUTTON_STYLE} onClick={() => setCollapsed(false)}>view ▾</button>
            </div>
        );
    }

    return (
        <div style={{ ...panelStyle, zIndex }}>

            <div style={ROW_STYLE}>
                <span style={{ flexGrow: 1 }}>view</span>
                {centerButton}
                <button style={{ ...ICON_BUTTON_STYLE, height: CONTROL_HEIGHT }} onClick={() => setCollapsed(true)} title="collapse">▴</button>
            </div>

            <div style={ROW_STYLE}>
                <span style={labelStyle}>instant</span>
                <input
                    type="datetime-local"
                    style={{ ...INPUT_STYLE, flexGrow: 1 }}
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
                <button style={{ ...ICON_BUTTON_STYLE, height: CONTROL_HEIGHT }} disabled={renderActive} title="now: set to the current time" aria-label="now" onClick={() => onApply({ instant: Date.now() })}>↻</button>
            </div>
            <div style={ROW_STYLE}>
                <span style={labelStyle} title="0° flat, 180° globe">curvature</span>
                <Slider
                    size="small"
                    sx={{ ...SLIDER_SX, flexGrow: 1, margin: '0 6px' }}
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
                    style={NUMBER_INPUT_STYLE}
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
            <div style={ROW_STYLE}>
                <span style={labelStyle}>azimuth</span>
                <Slider
                    size="small"
                    sx={{ ...SLIDER_SX, flexGrow: 1, margin: '0 6px' }}
                    min={-180}
                    max={180}
                    step={0.1}
                    value={angles.azimuth}
                    disabled={renderActive}
                    onChange={(_e, value) => applyAngles({ azimuth: value as number })}
                />
                <input
                    type="number"
                    style={NUMBER_INPUT_STYLE}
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
            <div style={ROW_STYLE}>
                <span style={labelStyle} title="the camera's height above the scene's horizontal plane: 90° looking straight down, 0° level, -90° looking straight up; on the globe the horizontal plane is the ecliptic (the earth's axis leans by about 23.4°), on the flat disc it is the equator">elevation</span>
                <Slider
                    size="small"
                    sx={{ ...SLIDER_SX, flexGrow: 1, margin: '0 6px' }}
                    min={ELEVATION_MIN_DEG}
                    max={ELEVATION_MAX_DEG}
                    step={0.1}
                    value={toElevation(angles.polar)}
                    disabled={renderActive}
                    onChange={(_e, value) => applyAngles({ polar: toPolar(value as number) })}
                />
                <input
                    type="number"
                    style={NUMBER_INPUT_STYLE}
                    min={ELEVATION_MIN_DEG}
                    max={ELEVATION_MAX_DEG}
                    step={0.1}
                    value={elevationInput}
                    disabled={renderActive}
                    onFocus={() => anglesEditingRef.current = true}
                    onChange={e => setElevationInput(e.target.value)}
                    onBlur={() => {
                        anglesEditingRef.current = false;
                        const value = parseFloat(elevationInput);
                        if (Number.isFinite(value)) {
                            const elevation = Math.max(ELEVATION_MIN_DEG, Math.min(ELEVATION_MAX_DEG, roundDecimals(value)));
                            applyAngles({ polar: toPolar(elevation) });
                            setElevationInput(elevation.toFixed(DECIMALS));
                        } else {
                            setElevationInput(toElevation(angles.polar).toFixed(DECIMALS));
                        }
                    }}
                    onKeyDown={blurOnEnter}
                />
            </div>
            <div style={ROW_STYLE}>
                <span style={labelStyle}>motion</span>
                {/* not stored in keys either, like the display settings */}
                <label
                    style={{ ...ROW_STYLE, gap: '4px', cursor: 'pointer', userSelect: 'none', marginLeft: CHECKBOX_INSET }}
                    title="on: the earth turns under a resting sun, off: the earth rests and the sun moves around it (not stored in keys, applies to every rendered frame)"
                >
                    <input
                        type="checkbox"
                        style={CHECKBOX_STYLE}
                        checked={layers.rotation}
                        onChange={e => changeLayer('rotation', e.target.checked)}
                    />
                    <span style={{ opacity: layers.rotation ? 1 : 0.6 }}>rotation</span>
                </label>
            </div>

            {/* display settings are not part of keys, they apply to every frame, they are part of a style */}
            <StyleSectionComponent state={styleState} onApplyStyle={onApplyStyle} openRequest={selectRequest?.count}>
                <div style={{ ...ROW_STYLE, alignItems: 'flex-start' }}>
                    <span style={{ ...labelStyle, lineHeight: '22px' }} title="not stored in keys, applies to every rendered frame">display</span>
                    {/* the checkboxes wrap onto a second line rather than widening the panel */}
                    <div style={{ display: 'flex', flexWrap: 'wrap', columnGap: '12px', minWidth: 0, marginLeft: CHECKBOX_INSET }}>
                        {LAYER_LABELS.filter(({ key }) => key === 'storms' ? WindUtil.hasStorms(windIndex) : true).map(({ key, label }) => (
                            <label key={key} style={{ ...ROW_STYLE, gap: '4px', cursor: 'pointer' }}>
                                <input
                                    type="checkbox"
                                    style={CHECKBOX_STYLE}
                                    checked={layers[key]}
                                    onChange={e => changeLayer(key, e.target.checked)}
                                />
                                <span style={{ opacity: layers[key] ? 1 : 0.6 }}>{label}</span>
                            </label>
                        ))}
                    </div>
                </div>
                {AMOUNT_LABELS.map(({ key, label, title }) => (
                    <div key={key} style={ROW_STYLE} title={title}>
                        <span style={labelStyle}>{label}</span>
                        {key === 'wash' && (
                            <input
                                type="color"
                                style={COLOR_INPUT_STYLE}
                                title="the color the image is washed out towards: white for a bright base, i.e. parchment or a dark slate for others"
                                aria-label="wash color"
                                value={toCssColor(layers.washColor)}
                                onChange={e => onLayersChange({ ...layers, washColor: fromCssColor(e.target.value) })}
                            />
                        )}
                        <Slider
                            size="small"
                            sx={{ ...SLIDER_SX, flexGrow: 1, margin: '0 6px' }}
                            min={0}
                            max={100}
                            step={5}
                            value={Math.round(layers[key] * 100)}
                            onChange={(_e, value) => onLayersChange({ ...layers, [key]: (value as number) / 100 })}
                        />
                        <PercentField value={layers[key]} onChange={value => onLayersChange({ ...layers, [key]: value })} />
                    </div>
                ))}
                {/* a separator between the display settings and the items */}
                <div style={SECTION_STYLE}>
                    <StyleItemsComponent state={styleState} onChange={onStyleStateChange} windAutoColor={windAutoColor} unstored={unstored} selectRequest={selectRequest} onApply={onApply} renderActive={renderActive} />
                </div>
            </StyleSectionComponent>

        </div>
    );

}

export default ViewPanelComponent;

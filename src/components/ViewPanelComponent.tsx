import { Box, Button, Chip, Switch, useMediaQuery } from "@mui/material";
import { CenterViewUtil } from "../utils/CenterViewUtil";
import { EclipticTiltUtil } from "../utils/EclipticTiltUtil";
import { useEffect, useRef, useState } from "react";
import { IKeyframeSample } from "../utils/IKeyframe";
import { KeyframeUtil } from "../utils/KeyframeUtil";
import { IViewApi } from "./types/IControlsProps";
import { DEFAULT_LAYER_SETTINGS, FOV_MAX, FOV_MIN, ILayerSettings, TLayerKey } from "./types/ILayerSettings";
import { PANEL_TEXT_DIM, PHONE_QUERY } from "../utils/ThemeUtil";
import { Pane, PaneField, PaneLabel, PaneNote, PaneRow, PaneSection, PaneSlider } from "./PaneUi";
import { blurOnEnter } from "./panelStyles";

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
    /**
     * the display settings, only the rotation and the readout are switched here (the others are in the style tab)
     */
    layers: ILayerSettings;
    onLayersChange: (layers: ILayerSettings) => void;
    /**
     * the title of the frame info and the subtitle below it, empty for none (set to a path's name and "follow" when keys are added along it in capture)
     */
    title: string;
    onTitleChange: (title: string) => void;
    subtitle: string;
    onSubtitleChange: (subtitle: string) => void;
}

/**
 * instant as value of a datetime-local input, interpreted as utc
 */
const toInputValue = (instant: number): string => new Date(instant).toISOString().substring(0, 16);
const fromInputValue = (value: string): number | undefined => {
    const instant = Date.parse(`${value}:00Z`);
    return Number.isFinite(instant) ? instant : undefined;
};

/**
 * the value fields next to the sliders
 */
const VALUE_FIELD_SX = { width: 76, flex: 'none' };
const HOUR_MS = 60 * 60 * 1000;
/**
 * the buttons below the instant
 */
const INSTANT_STEPS = [
    { label: '−1 d', hours: -24 },
    { label: '−1 h', hours: -1 },
    { label: '+1 h', hours: 1 },
    { label: '+1 d', hours: 24 },
];
/**
 * curvature, azimuth and polar are shown and applied with one decimal
 */
const DECIMALS = 1;
const roundDecimals = (value: number): number => Math.round(value * 10 ** DECIMALS) / 10 ** DECIMALS;

/**
 * the view tab of the panel: instant, curvature, camera angles, the motion and the titles of the frame info
 * rendered as dom (outside the webgl canvas), so it does not appear in captured frames
 *
 * @author deprojected
 * @since 05.12.2026
 */
function ViewPanelComponent(props: IViewPanelProps) {

    const { instant, degS, renderActive, getViewApi, onApply, layers, onLayersChange, title, onTitleChange, subtitle, onSubtitleChange } = props;
    const phone = useMediaQuery(PHONE_QUERY);

    const [fovInput, setFovInput] = useState<string>(String(layers.fov));
    // a field of view set from outside (i.e. stored) resets the field, during render as for degS below
    const [prevFov, setPrevFov] = useState<number>(layers.fov);
    if (layers.fov !== prevFov) {
        setPrevFov(layers.fov);
        setFovInput(String(layers.fov));
    }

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
     * rotate the camera around the target, keeping the distance
     * a centered view (see CenterViewUtil.centerView) rotates around the globe's center and stays centered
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
     * switch the rotation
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

    /**
     * change the curvature, the surface stays at its place on screen (see CenterViewUtil.toViewAtDegS)
     * the camera moves before the scene updates, like when the rotation is switched
     */
    const applyDegS = (value: number) => {
        if (Number.isFinite(value)) {
            const nextDegS = Math.max(KeyframeUtil.DEG_S_MIN, Math.min(KeyframeUtil.DEG_S_MAX, roundDecimals(value)));
            const viewApi = getViewApi();
            const view = viewApi?.getView();
            if (viewApi && view && nextDegS !== degS) {
                viewApi.setView(CenterViewUtil.toViewAtDegS(view, instant, degS, nextDegS, layers.rotation));
            }
            onApply({ degS: nextDegS });
            // the field shows the rounded value even if the curvature did not change (i.e. 120.04 typed while at 120.0)
            setDegSInput(roundDecimals(value).toFixed(DECIMALS));
        } else {
            setDegSInput(degS.toFixed(DECIMALS));
        }
    };

    const stepInstant = (hours: number) => onApply({ instant: instant + hours * HOUR_MS });

    return (
        <Pane>

            <PaneSection title="time" />
            <PaneRow>
                <PaneField
                    type="datetime-local"
                    sx={{ flex: 1, minWidth: 0 }}
                    value={toInputValue(instant)}
                    disabled={renderActive}
                    inputProps={{ 'aria-label': 'instant (UTC)' }}
                    onChange={e => {
                        const value = fromInputValue(e.target.value);
                        if (value !== undefined) {
                            onApply({ instant: value });
                        }
                    }}
                />
                <Box component="span" sx={{ color: PANEL_TEXT_DIM, fontSize: '13px' }}>UTC</Box>
                <Button disabled={renderActive} title="set the instant to the current time" onClick={() => onApply({ instant: Date.now() })}>now</Button>
            </PaneRow>
            <PaneRow gap="6px">
                {INSTANT_STEPS.map(step => (
                    <Button key={step.label} sx={{ flex: 1, px: 0 }} disabled={renderActive} title={`move the instant by ${step.label}`} onClick={() => stepInstant(step.hours)}>{step.label}</Button>
                ))}
            </PaneRow>

            <PaneSection title="camera" />
            <PaneRow>
                <PaneLabel title="0° flat, 180° globe">curvature</PaneLabel>
                <PaneSlider
                    min={KeyframeUtil.DEG_S_MIN}
                    max={KeyframeUtil.DEG_S_MAX}
                    step={0.1}
                    value={degSSlider}
                    disabled={renderActive}
                    aria-label="curvature"
                    onChange={(_e, value) => {
                        setDegSSlider(value as number);
                        setDegSInput((value as number).toFixed(DECIMALS));
                    }}
                    onChangeCommitted={(_e, value) => applyDegS(value as number)}
                />
                <PaneField
                    type="number"
                    sx={VALUE_FIELD_SX}
                    inputProps={{ min: KeyframeUtil.DEG_S_MIN, max: KeyframeUtil.DEG_S_MAX, step: 0.1, 'aria-label': 'curvature in degrees' }}
                    value={degSInput}
                    disabled={renderActive}
                    onChange={e => setDegSInput(e.target.value)}
                    onBlur={() => applyDegS(parseFloat(degSInput))}
                    onKeyDown={blurOnEnter}
                />
            </PaneRow>
            <PaneRow>
                <PaneLabel>azimuth</PaneLabel>
                <PaneSlider
                    min={-180}
                    max={180}
                    step={0.1}
                    value={angles.azimuth}
                    disabled={renderActive}
                    aria-label="azimuth"
                    onChange={(_e, value) => applyAngles({ azimuth: value as number })}
                />
                <PaneField
                    type="number"
                    sx={VALUE_FIELD_SX}
                    inputProps={{ min: -180, max: 180, step: 0.1, 'aria-label': 'azimuth in degrees' }}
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
            </PaneRow>
            <PaneRow>
                <PaneLabel title="the camera's height above the scene's horizontal plane: 90° looking straight down, 0° level, -90° looking straight up; on the globe the horizontal plane is the ecliptic (the earth's axis leans by about 23.4°), on the flat disc it is the equator">elevation</PaneLabel>
                <PaneSlider
                    min={ELEVATION_MIN_DEG}
                    max={ELEVATION_MAX_DEG}
                    step={0.1}
                    value={toElevation(angles.polar)}
                    disabled={renderActive}
                    aria-label="elevation"
                    onChange={(_e, value) => applyAngles({ polar: toPolar(value as number) })}
                />
                <PaneField
                    type="number"
                    sx={VALUE_FIELD_SX}
                    inputProps={{ min: ELEVATION_MIN_DEG, max: ELEVATION_MAX_DEG, step: 0.1, 'aria-label': 'elevation in degrees' }}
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
            </PaneRow>
            {/* stored in keys, which set it as it was (see UserInterfaceComponent.applyState) */}
            <PaneRow>
                <PaneLabel title={`the camera's vertical field of view, the globe keeps its size on screen: narrow like a long lens from afar (the globe looks flatter), wide like a short one from close by (the edges stretch); ${DEFAULT_LAYER_SETTINGS.fov}° at first; stored in keys`}>field of view</PaneLabel>
                <PaneSlider
                    min={FOV_MIN}
                    max={FOV_MAX}
                    step={1}
                    value={layers.fov}
                    disabled={renderActive}
                    aria-label="field of view"
                    onChange={(_e, value) => {
                        setFovInput(String(value as number));
                        onLayersChange({ ...layers, fov: value as number });
                    }}
                />
                <PaneField
                    type="number"
                    sx={VALUE_FIELD_SX}
                    inputProps={{ min: FOV_MIN, max: FOV_MAX, step: 1, 'aria-label': 'field of view in degrees' }}
                    value={fovInput}
                    disabled={renderActive}
                    onChange={e => setFovInput(e.target.value)}
                    onBlur={() => {
                        const value = parseFloat(fovInput);
                        const fov = Number.isFinite(value) ? Math.max(FOV_MIN, Math.min(FOV_MAX, Math.round(value))) : layers.fov;
                        setFovInput(String(fov));
                        onLayersChange({ ...layers, fov });
                    }}
                    onKeyDown={blurOnEnter}
                />
            </PaneRow>
            <PaneRow gap="6px">
                <PaneLabel>presets</PaneLabel>
                <Chip variant="outlined" label="globe" disabled={renderActive} title="curvature 180°: the full globe" onClick={() => applyDegS(KeyframeUtil.DEG_S_MAX)} />
                <Chip variant="outlined" label="flat" disabled={renderActive} title="curvature 0°: a flat map" onClick={() => applyDegS(KeyframeUtil.DEG_S_MIN)} />
                <Chip variant="outlined" label="above" disabled={renderActive} title="elevation 90°: looking straight down" onClick={() => applyAngles({ polar: POLAR_MIN_DEG })} />
                <Chip variant="outlined" label={`${DEFAULT_LAYER_SETTINGS.fov}°`} disabled={renderActive} title={`field of view ${DEFAULT_LAYER_SETTINGS.fov}°, as at first`} onClick={() => onLayersChange({ ...layers, fov: DEFAULT_LAYER_SETTINGS.fov })} />
            </PaneRow>

            <PaneSection title="motion" />
            {/* not stored in keys either, like the display settings */}
            <PaneRow>
                <Box component="label" htmlFor="view-rotation" sx={{ flex: 1, cursor: 'pointer' }} title="on: the earth turns under a resting sun, off: the earth rests and the sun moves around it (not stored in keys, applies to every rendered frame)">
                    {layers.rotation ? 'earth rotates, sun rests' : 'earth rests, sun moves'}
                </Box>
                <Switch
                    id="view-rotation"
                    checked={layers.rotation}
                    onChange={e => changeLayer('rotation', e.target.checked)}
                />
            </PaneRow>

            {/* a touch screen has no pointer resting over a place */}
            {phone ? null : (
                <>
                    <PaneSection title="readout" />
                    <PaneRow>
                        <Box component="label" htmlFor="view-readout" sx={{ flex: 1, cursor: 'pointer' }} title="the place under the pointer, next to it: coordinates, elevation, local solar time and the sun's altitude with the phase of the day (never in captured frames)">
                            values under the pointer
                        </Box>
                        <Switch
                            id="view-readout"
                            checked={layers.readout}
                            onChange={e => changeLayer('readout', e.target.checked)}
                        />
                    </PaneRow>
                </>
            )}

            <PaneSection title="titles" />
            <PaneRow>
                <PaneLabel>title</PaneLabel>
                <PaneField
                    mono={false}
                    sx={{ flex: 1, minWidth: 0 }}
                    placeholder="none"
                    value={title}
                    disabled={renderActive}
                    inputProps={{ 'aria-label': 'title' }}
                    onChange={e => onTitleChange(e.target.value)}
                    onKeyDown={blurOnEnter}
                />
            </PaneRow>
            <PaneRow>
                <PaneLabel>subtitle</PaneLabel>
                <PaneField
                    mono={false}
                    sx={{ flex: 1, minWidth: 0 }}
                    placeholder="none"
                    value={subtitle}
                    disabled={renderActive}
                    inputProps={{ 'aria-label': 'subtitle' }}
                    onChange={e => onSubtitleChange(e.target.value)}
                    onKeyDown={blurOnEnter}
                />
            </PaneRow>
            <PaneNote>Shown in the top left corner of screenshots and videos. Following a path in capture sets them to its name and "follow".</PaneNote>

        </Pane>
    );

}

export default ViewPanelComponent;

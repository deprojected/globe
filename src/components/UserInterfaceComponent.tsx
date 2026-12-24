import { IStyle, IStyleState, StyleUtil } from "../utils/StyleUtil";
import { Box, Button, ThemeProvider } from "@mui/material";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { IKeyframe, IKeyframeSample, IKeyframeTrack } from "../utils/IKeyframe";
import { ObjectUtil } from "../utils/ObjectUtil";
import { IFrameInfo } from "../utils/FrameInfoUtil";
import { ScreenshotUtil, TSequenceOutput } from "../utils/ScreenshotUtil";
import { KeyframeUtil } from "../utils/KeyframeUtil";
import { NotificationUtil } from "../utils/NotificationUtil";
import { FlightStorageUtil } from "../utils/FlightStorageUtil";
import { GeoJsonLayerUtil } from "../utils/GeoJsonLayerUtil";
import { ThemeUtil } from "../utils/ThemeUtil";
import CaptureFrameComponent from "./CaptureFrameComponent";
import HudComponent from "./HudComponent";
import HelpComponent from "./HelpComponent";
import PanelComponent from "./PanelComponent";
import StylePanelComponent from "./StylePanelComponent";
import StyleSectionComponent from "./StyleSectionComponent";
import LoadingComponent from "./LoadingComponent";
import NotificationComponent from "./NotificationComponent";
import SceneErrorBoundary from "./SceneErrorBoundary";
import { TPanelTab, usePanelState } from "../utils/usePanelState";
import { FileImportUtil } from "../utils/FileImportUtil";
import { KmlUtil } from "../utils/KmlUtil";
import DropOverlayComponent from "./DropOverlayComponent";
import ReadoutComponent from "./ReadoutComponent";
import { CenterViewUtil } from "../utils/CenterViewUtil";
import FeaturePanelComponent from "./FeaturePanelComponent";
import KeyframePanelComponent, { IKeyframeRenderProgress } from "./KeyframePanelComponent";
import { KeyframeStorageUtil } from "../utils/KeyframeStorageUtil";
import SceneComponent from "./SceneComponent";
import ViewPanelComponent from "./ViewPanelComponent";
import { IViewApi, IViewState } from "./types/IControlsProps";
import { ViewStorageUtil } from "../utils/ViewStorageUtil";
import { IFlightTrack } from "./types/IFlightTrack";
import { IGeoJsonLayer } from "./types/IGeoJsonLayer";
import { IGroundLabel } from "./types/IGroundLabel";
import { GroundLabelUtil } from "../utils/GroundLabelUtil";
import { GreatCircleUtil } from "../utils/GreatCircleUtil";
import { TJoinRefusal, TriangleStripUtil } from "../utils/TriangleStripUtil";
import { TFaceCorners, TriangleUtil } from "../utils/TriangleUtil";
import { EclipseUtil } from "../utils/EclipseUtil";
import { useWindLevels, WindUtil } from "../utils/WindUtil";
import { CloudUtil, useCloudIndex } from "../utils/CloudUtil";
import { ISymbology } from "./types/ISymbology";
import { SymbologyUtil } from "../utils/SymbologyUtil";
import { ISceneSelection } from "../utils/SceneSelectUtil";
import { MgrsViewUtil } from "../utils/MgrsViewUtil";
import { SceneWorkUtil } from "../utils/SceneWorkUtil";
import { IEclipseItem } from "./types/IEclipseItem";
import { IGreatCircle, IGreatCircleEnd, TPickMode } from "./types/IGreatCircle";
import { ITriangle } from "./types/ITriangle";
import { LabelPickUtil, TLabelProjector } from "../utils/LabelPickUtil";
import { GeoUtil } from "../utils/GeoUtil";
import { AssetUtil } from "../utils/AssetUtil";
import { RasterUtil } from "../raster/RasterUtil";
import { IRasterData } from "../raster/IRasterData";
import { FONT_FAMILY } from "../utils/FontUtil";
import { Vector3 } from "three";
import { DEFAULT_LAYER_SETTINGS, ILayerSettings, sanitizeLayerSetting } from "./types/ILayerSettings";
import { ISceneProps } from "./types/ISceneProps";

/**
 * animation frames to wait after applying a keyframe sample before capturing
 * this lets react commit the new instant, including follow-up state set in effects (i.e. the terminator points), the capture itself renders the scene synchronously
 * the next frame starts as soon as the png has been encoded and handed to the browser (no fixed delay)
 */
const SETTLE_FRAMES = 3;

/**
 * the longest a rendered frame waits for the scene's work (i.e. a layer's lines for a new mgrs grid), see SceneWorkUtil
 */
const SCENE_WORK_MAX_MS = 10000;

const LAYERS_STORAGE_KEY = 'globe.layers.v1';
const TITLE_STORAGE_KEY = 'globe.title.v1';
const SUBTITLE_STORAGE_KEY = 'globe.subtitle.v1';

const loadText = (key: string): string => {
  try {
    return window.localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
};

const storeText = (key: string, text: string): void => {
  try {
    window.localStorage.setItem(key, text);
  } catch {
    // storage unavailable or full, the text is kept until reload
  }
};

/**
 * the wind had a switch of its own among the display settings (before that, its time ranges were shown one by one): stored as off, its levels are hidden instead
 * the switch and the ranges are removed from storage then, so this happens once, later calls change nothing
 */
const migrateWindSwitch = (): void => {
  try {
    const text = window.localStorage.getItem(LAYERS_STORAGE_KEY);
    const stored = text !== null ? JSON.parse(text) : undefined;
    const legacy = WindUtil.loadLegacyShown();
    const off = stored?.wind === false || (!!stored && typeof stored.wind !== 'boolean' && legacy === false);
    if (off) {
      const symbology = SymbologyUtil.load();
      SymbologyUtil.save({ ...symbology, wind: WindUtil.toHidden(symbology.wind) });
    }
    if (stored && typeof stored === 'object' && 'wind' in stored) {
      delete stored.wind;
      window.localStorage.setItem(LAYERS_STORAGE_KEY, JSON.stringify(stored));
    }
    if (legacy !== undefined) {
      WindUtil.removeLegacyShown();
    }
  } catch {
    // storage unavailable or invalid, the settings load with their defaults
  }
};

/**
 * layer visibility from local storage, missing or invalid entries fall back to the defaults
 */
const loadLayers = (): ILayerSettings => {
  migrateWindSwitch();
  try {
    const stored = JSON.parse(window.localStorage.getItem(LAYERS_STORAGE_KEY) ?? '{}');
    const layers = { ...DEFAULT_LAYER_SETTINGS };
    (Object.keys(layers) as (keyof ILayerSettings)[]).forEach(key => {
      // booleans for the checkboxes, numbers 0..1 for the sliders, colors
      const value = sanitizeLayerSetting(key, stored?.[key]);
      if (value !== undefined) {
        (layers as Record<string, unknown>)[key] = value;
      }
    });
    return layers;
  } catch {
    return { ...DEFAULT_LAYER_SETTINGS };
  }
};

/**
 * resolve after the given number of animation frames
 */
const waitForFrames = (count: number): Promise<void> => new Promise(resolve => {
  const tick = () => {
    if (count-- <= 0) {
      resolve();
    } else {
      requestAnimationFrame(tick);
    }
  };
  tick();
});

/**
 * the state shown after a (re)load
 */
interface IInitialState {
  instant: number;
  degS: number;
  flight?: string;
  pathDate?: number;
  view?: IViewState;
}

/**
 * the first stored key if there is one, otherwise the last view (curvature and camera) at the current time, otherwise the defaults
 */
const loadInitialState = (): IInitialState => {
  const firstKey = KeyframeStorageUtil.load()[0];
  if (firstKey) {
    return {
      instant: firstKey.instant,
      degS: firstKey.degS,
      flight: firstKey.flight,
      pathDate: firstKey.pathDate,
      view: { position: firstKey.position, target: firstKey.target },
    };
  }
  const stored = ViewStorageUtil.load();
  return {
    instant: Date.now(),
    degS: stored?.degS ?? 180.00,
    view: stored ? { position: stored.position, target: stored.target } : undefined,
  };
};

/**
 * delay before the view is written to local storage, so dragging the camera does not write on every frame
 */
const VIEW_SAVE_DELAY_MS = 500;
/**
 * how long the camera rests before the mgrs grid is made for the view
 */
const MGRS_DELAY_MS = 250;

const HOUR_MS = 60 * 60 * 1000;

/**
 * why a corner can not be added to a strip of triangles (see TriangleStripUtil.toJoin)
 */
const JOIN_REFUSALS: Record<TJoinRefusal, string> = {
  corner: 'there is a corner of the strip already, pick another place',
  inside: 'that place is inside of the strip, pick one outside of it',
  overlap: 'a triangle to there would overlap the strip, pick another place',
};

/**
 * what the next click on the globe places, for the hints while picking
 */
const PICK_SUBJECTS: Record<TPickMode, string> = {
  label: 'the label',
  circleFrom: 'the start of the great circle',
  circleTo: 'the end of the great circle',
  triangleA: 'corner A of the triangle',
  triangleB: 'corner B of the triangle',
  triangleC: 'corner C of the triangle',
  triangleNext: 'the next corner of the strip',
};

function UserInterfaceComponent() {

  const initialStateRef = useRef<IInitialState>(undefined);
  if (!initialStateRef.current) {
    initialStateRef.current = loadInitialState();
  }

  const degSRef = useRef<number>(initialStateRef.current.degS); // 0.01, 179.9
  const instantRef = useRef<number>(initialStateRef.current.instant);

  /**
   * camera access, filled by the controls component
   */
  const viewApiRef = useRef<IViewApi>(undefined);
  /**
   * the same function on every render, so subscriptions made with it are kept
   */
  const getViewApi = useCallback(() => viewApiRef.current, []);

  /**
   * keyframe render state
   * refs instead of state, since the handlers below are captured in the initial sceneProps (stale closures)
   */
  const renderActiveRef = useRef<boolean>(false);
  const [renderProgress, setRenderProgress] = useState<IKeyframeRenderProgress>();

  /**
   * incremented whenever a running render is superseded (new render, stop, unmount), a waiting frame continues only while its generation is current
   */
  const renderGenerationRef = useRef<number>(0);
  /**
   * resolves the pending capture, called from handleScreenshotCompleted
   */
  const captureResolveRef = useRef<() => void>(undefined);

  /**
   * the shown tab of the panel and whether it is open, the help on the first visit (see usePanelState)
   * mirrored to refs for the keyboard handler (registered once)
   */
  const [panel, setPanelTab, setPanelOpen] = usePanelState();
  const panelRef = useRef(panel);
  panelRef.current = panel;
  const setPanelTabRef = useRef(setPanelTab);
  setPanelTabRef.current = setPanelTab;
  const setPanelOpenRef = useRef(setPanelOpen);
  setPanelOpenRef.current = setPanelOpen;

  /**
   * flight number of the current key, shown in the frame info
   */
  const [frameFlight, setFrameFlight] = useState<string | undefined>(initialStateRef.current.flight);
  /**
   * date of the path the current key follows, shown after its name in the frame info
   */
  const [framePathDate, setFramePathDate] = useState<number | undefined>(initialStateRef.current.pathDate);

  /**
   * the title of the frame info, entered in the view tab (set to a path's name when keys are added along it), persisted to local storage
   */
  const [title, setTitle] = useState<string>(() => loadText(TITLE_STORAGE_KEY));
  useEffect(() => storeText(TITLE_STORAGE_KEY, title), [title]);
  /**
   * the subtitle below the title, entered in the capture panel (set to "follow" when keys are added along a path), persisted to local storage
   */
  const [subtitle, setSubtitle] = useState<string>(() => loadText(SUBTITLE_STORAGE_KEY));
  useEffect(() => storeText(SUBTITLE_STORAGE_KEY, subtitle), [subtitle]);

  /**
   * share of the animation at the current frame (0 .. 1) while rendering or previewing keys, shown as a progress bar under the title of the frame info
   */
  const [frameProgress, setFrameProgress] = useState<number | undefined>();

  /**
   * flight numbers of the current keys, the frame flight is only shown while a key of that flight exists (i.e. not after all keys were removed)
   */
  const [keyFlights, setKeyFlights] = useState<string[]>([]);
  /**
   * the time span of the keys of each followed path, by name, the progress bar shows where the current instant lies in it while nothing is rendered or previewed
   */
  const [keySpans, setKeySpans] = useState<Record<string, { start: number, end: number }>>({});
  const handleKeysChange = (keys: IKeyframe[]) => {
    const flights = Array.from(new Set(keys.map(k => k.flight).filter((f): f is string => !!f)));
    // keep the previous array while the set of flights is unchanged, so the frame info is not rebuilt on every key edit
    setKeyFlights(prev => prev.length === flights.length && prev.every(f => flights.includes(f)) ? prev : flights);
    const spans: Record<string, { start: number, end: number }> = {};
    keys.forEach(k => {
      if (k.flight) {
        const span = spans[k.flight];
        spans[k.flight] = span ? { start: Math.min(span.start, k.instant), end: Math.max(span.end, k.instant) } : { start: k.instant, end: k.instant };
      }
    });
    setKeySpans(prev => {
      const names = Object.keys(spans);
      const same = names.length === Object.keys(prev).length && names.every(n => prev[n] && prev[n].start === spans[n].start && prev[n].end === spans[n].end);
      return same ? prev : spans;
    });
  };

  /**
   * visibility of toggleable layers, persisted to local storage
   */
  const [layers, setLayers] = useState<ILayerSettings>(loadLayers);
  // for the picking handlers, which are set up once per picking
  const reliefHeightRef = useRef<number>(layers.reliefHeight);
  reliefHeightRef.current = layers.reliefHeight;
  useEffect(() => {
    try {
      window.localStorage.setItem(LAYERS_STORAGE_KEY, JSON.stringify(layers));
    } catch {
      // storage unavailable or full, the layers fall back to the defaults after reload
    }
  }, [layers]);

  /**
   * cancel the pending frame, if any
   */
  const cancelPending = () => {
    renderGenerationRef.current++;
    captureResolveRef.current = undefined;
  };

  /**
   * request a capture ('e') and resolve once the png has been handed to the browser
   */
  const requestCapture = (): Promise<void> => new Promise(resolve => {
    captureResolveRef.current = resolve;
    handleActionRequested('e');
  });

  const stopRender = (reason: string) => {
    cancelPending();
    // a video still being encoded is discarded (it is finished before stopRender on completion)
    ScreenshotUtil.getInstance().cancelVideo();
    if (renderActiveRef.current) {
      renderActiveRef.current = false;
      viewApiRef.current?.setInteractive(true);
      console.log(`⏹ keyframe render stopped (${reason})`);
    }
    setRenderProgress(prev => prev ? { ...prev, active: false, stopReason: reason, updatedAt: Date.now() } : prev);
  };

  const handleScreenshotCompleted = () => {
    // continue a waiting render frame (only set while a capture requested by the render is pending)
    const captureResolve = captureResolveRef.current;
    captureResolveRef.current = undefined;
    captureResolve?.();
  };

  /**
   * remember curvature and camera (debounced), restored after a reload when no keys are stored
   */
  const viewSaveTimeoutRef = useRef<number>(undefined);
  const scheduleViewSave = () => {
    window.clearTimeout(viewSaveTimeoutRef.current);
    viewSaveTimeoutRef.current = window.setTimeout(() => {
      const view = viewApiRef.current?.getView();
      if (view) {
        ViewStorageUtil.save({ degS: degSRef.current, ...view });
      }
    }, VIEW_SAVE_DELAY_MS);
  };

  /**
   * once the camera is available (the canvas mounts after this component), show the initial view and follow camera changes
   */
  useEffect(() => {
    let frame = 0;
    let unsubscribe: (() => void) | undefined;
    const tryRestore = () => {
      const viewApi = viewApiRef.current;
      if (!viewApi) {
        frame = requestAnimationFrame(tryRestore);
        return;
      }
      const view = initialStateRef.current?.view;
      if (view) {
        viewApi.setView(view);
      }
      unsubscribe = viewApi.subscribe(scheduleViewSave);
    };
    tryRestore();
    return () => {
      cancelAnimationFrame(frame);
      unsubscribe?.();
      window.clearTimeout(viewSaveTimeoutRef.current);
    };
  }, []);

  /**
   * apply (parts of) a state to the scene without capturing
   * the camera is set synchronously, instant and degS go through the scene props
   * @param frame the frame of the key sequence the state was sampled for, while rendering or previewing keys (see ISceneProps.frame)
   */
  const applyState = (state: Partial<IKeyframeSample>, progress?: number, frame?: number) => {

    if (state.instant !== undefined) {
      instantRef.current = state.instant;
      // a new instant comes either with the flight of its key or from a manual change (no flight), the same for the progress of an animation
      setFrameFlight(state.flight);
      setFramePathDate(state.pathDate);
      setFrameProgress(progress);
    }
    if (state.degS !== undefined) {
      degSRef.current = state.degS;
      scheduleViewSave();
    }
    if (state.position && state.target) {
      // a key's camera was taken with its field of view, set together so the camera is not moved for it
      viewApiRef.current?.setView({ position: state.position, target: state.target, fov: state.fov });
    }
    if (state.fov !== undefined) {
      const fov = state.fov;
      setLayers(prev => prev.fov === fov ? prev : { ...prev, fov });
    }

    setSceneProps(prev => ({
      ...prev,
      instant: instantRef.current,
      degS: degSRef.current,
      frame,
      controlsProps: {
        ...prev.controlsProps,
        instant: instantRef.current,
        action: { stamp: '', key: '' }, // the controls effect re-runs on instant changes, it must not repeat the last action
      }
    }));

  }

  /**
   * render a keyframe sequence
   * mp4: every frame is encoded in the browser, the video downloads as one file once complete (globe_<date-time>.mp4)
   * png: every frame is downloaded as the next numbered png (globe_<date-time>_0000.png, ...)
   */
  const renderKeyframes = async (track: IKeyframeTrack, output: TSequenceOutput) => {

    if (track.totalFrames < 2) {
      return;
    }

    cancelPending();
    renderActiveRef.current = true;
    viewApiRef.current?.setInteractive(false);
    const screenshotUtil = ScreenshotUtil.getInstance();
    const fileNamePrefix = screenshotUtil.resetSequence();

    const generation = renderGenerationRef.current;
    const isCurrent = () => generation === renderGenerationRef.current;
    // eslint-disable-next-line react-hooks/purity -- renderKeyframes runs from the render button, not during render
    const startedAt = Date.now();
    console.log(`▶ keyframe render started (${track.totalFrames} frames, ${output})`);

    if (output === 'mp4') {
      setRenderProgress({ active: true, frame: 0, totalFrames: track.totalFrames, startedAt, updatedAt: startedAt, fileNamePrefix, output });
      try {
        await screenshotUtil.startVideo(KeyframeUtil.FPS);
      } catch (error) {
        NotificationUtil.error(`the video could not be started: ${NotificationUtil.toMessage(error)}`, error);
        stopRender('failed');
        return;
      }
      if (!isCurrent()) {
        screenshotUtil.cancelVideo();
        return;
      }
    }

    for (let frame = 0; frame < track.totalFrames; frame++) {

      const sample = track.sample(frame);
      applyState(sample, frame / (track.totalFrames - 1), frame);
      // eslint-disable-next-line react-hooks/purity -- renderKeyframes runs from the render button, not during render
      setRenderProgress({ active: true, frame, totalFrames: track.totalFrames, startedAt, updatedAt: Date.now(), fileNamePrefix, output, encoder: screenshotUtil.getVideoEncoderDescription() });

      await waitForFrames(SETTLE_FRAMES);
      if (!isCurrent()) {
        return;
      }
      // the mgrs grid for this frame's view (with its instant and curvature committed), and the layer's lines built for it, before the capture
      if (mgrsUpdateRef.current?.()) {
        await waitForFrames(SETTLE_FRAMES);
      }
      if (!SceneWorkUtil.isIdle()) {
        await SceneWorkUtil.whenIdle(SCENE_WORK_MAX_MS);
        await waitForFrames(SETTLE_FRAMES);
      }
      if (!isCurrent()) {
        return;
      }
      console.log(`📷 keyframe requested (frame ${frame}, ${new Date(sample.instant).toISOString()}, degS ${sample.degS.toFixed(2)})`);
      await requestCapture();
      if (!isCurrent()) {
        return;
      }

    }

    setRenderProgress(prev => ({ active: true, frame: track.totalFrames, totalFrames: track.totalFrames, startedAt, updatedAt: Date.now(), fileNamePrefix, output, encoder: prev?.encoder, finishing: output === 'mp4' }));
    if (output === 'mp4') {
      try {
        const fileName = await screenshotUtil.finishVideo();
        if (!isCurrent()) {
          return;
        }
        NotificationUtil.info(`video saved as ${fileName}`);
      } catch (error) {
        NotificationUtil.error(`the video could not be completed: ${NotificationUtil.toMessage(error)}`, error);
        stopRender('failed');
        return;
      }
    }
    setRenderProgress(prev => prev ? { ...prev, finishing: false } : prev);
    stopRender('complete');

  }

  const handleActionRequested = (key: string) => {

    console.log('📞 handling action requested (key)', key);

    setSceneProps(prev => ({
      ...prev,
      instant: instantRef.current,
      degS: degSRef.current,
      controlsProps: {
        ...prev.controlsProps,
        instant: instantRef.current,
        action: {
          stamp: ObjectUtil.createId(), // indicator for export
          key
        },
      }
    }));

  }

  /**
   * flights uploaded as kml through the content panel
   */
  const [flights, setFlights] = useState<IFlightTrack[]>(FlightStorageUtil.load);
  const [flightsStored, setFlightsStored] = useState<boolean>(true);
  useEffect(() => {
    setFlightsStored(FlightStorageUtil.save(flights));
  }, [flights]);

  /**
   * geojson files uploaded through the content panel
   */
  const [geoJsonLayers, setGeoJsonLayers] = useState<IGeoJsonLayer[]>(GeoJsonLayerUtil.load);
  const [geoJsonLayersStored, setGeoJsonLayersStored] = useState<boolean>(true);
  useEffect(() => {
    setGeoJsonLayersStored(GeoJsonLayerUtil.save(geoJsonLayers));
  }, [geoJsonLayers]);
  // the features of the built-in layers come from the app's assets, once
  useEffect(() => {
    geoJsonLayers.filter(l => l.builtIn).forEach(({ builtIn }) => {
      GeoJsonLayerUtil.loadBuiltInFeatures(builtIn!).then(features => {
        setGeoJsonLayers(prev => prev.map(l => l.builtIn === builtIn ? { ...l, features } : l));
      }).catch(error => {
        // a failed download is also listed by the loading indicator
        NotificationUtil.error(`the ${builtIn} layer could not be loaded: ${NotificationUtil.toMessage(error)}`, error);
      });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * labels placed on the ground through the content panel
   */
  const [groundLabels, setGroundLabels] = useState<IGroundLabel[]>(GroundLabelUtil.load);
  const [groundLabelsStored, setGroundLabelsStored] = useState<boolean>(true);
  useEffect(() => {
    setGroundLabelsStored(GroundLabelUtil.save(groundLabels));
  }, [groundLabels]);

  /**
   * great circles through two places picked on the globe
   */
  const [greatCircles, setGreatCircles] = useState<IGreatCircle[]>(GreatCircleUtil.load);
  const [greatCirclesStored, setGreatCirclesStored] = useState<boolean>(true);
  useEffect(() => {
    setGreatCirclesStored(GreatCircleUtil.save(greatCircles));
  }, [greatCircles]);
  /**
   * spherical triangles through three places picked on the globe
   */
  const [triangles, setTriangles] = useState<ITriangle[]>(TriangleUtil.load);
  const [trianglesStored, setTrianglesStored] = useState<boolean>(true);
  useEffect(() => {
    setTrianglesStored(TriangleUtil.save(triangles));
  }, [triangles]);

  /**
   * solar and lunar eclipses shown through the style
   */
  const [eclipses, setEclipses] = useState<IEclipseItem[]>(EclipseUtil.load);
  const [eclipsesStored, setEclipsesStored] = useState<boolean>(true);
  useEffect(() => {
    setEclipsesStored(EclipseUtil.save(eclipses));
  }, [eclipses]);

  /**
   * how the items of the content and the levels of the wind look, all items of a kind alike, set in the style section of the view panel, part of a style
   */
  const [symbology, setSymbology] = useState<ISymbology>(() => {
    // before the symbology is read, the levels of a wind stored as switched off are hidden
    migrateWindSwitch();
    return SymbologyUtil.load();
  });
  useEffect(() => {
    SymbologyUtil.save(symbology);
  }, [symbology]);

  /**
   * what a style decides about (see StyleUtil): set in the style section of the view panel
   */
  const styleState: IStyleState = { layers, geoJsonLayers, symbology, flights, labels: groundLabels, circles: greatCircles, triangles, eclipses };
  const changeStyleState = (change: Partial<IStyleState>) => {
    if (change.layers) setLayers(change.layers);
    if (change.geoJsonLayers) setGeoJsonLayers(change.geoJsonLayers);
    if (change.symbology) setSymbology(change.symbology);
    if (change.flights) setFlights(change.flights);
    if (change.labels) setGroundLabels(change.labels);
    if (change.circles) setGreatCircles(change.circles);
    if (change.triangles) setTriangles(change.triangles);
    if (change.eclipses) setEclipses(change.eclipses);
  };

  /**
   * apply a style (see StyleUtil.apply), on the latest state, the features of the built-in layers may arrive in between
   */
  const applyStyle = (style: IStyle) => {
    setLayers(prev => ({ ...prev, ...style.display }));
    setGeoJsonLayers(prev => StyleUtil.applyGeoJsonLayers(style, prev));
    setSymbology(JSON.parse(JSON.stringify(style.symbology)));
    setFlights(prev => StyleUtil.applyFlights(style, prev));
    setGroundLabels(prev => StyleUtil.applyLabels(style, prev));
    setGreatCircles(prev => StyleUtil.applyCircles(style, prev));
    setTriangles(prev => StyleUtil.applyTriangles(style, prev));
    setEclipses(prev => StyleUtil.applyEclipses(style, prev));
  };

  /**
   * while set, the next click on the globe places a label, the start or the end of a great circle, or a corner of a triangle (a drag still rotates the view)
   */
  const [picking, setPicking] = useState<TPickMode>();
  /**
   * the places picked so far: the start of the great circle being placed, or the first corners of the triangle
   */
  const [picked, setPicked] = useState<IGreatCircleEnd[]>([]);
  useEffect(() => {
    if (picking !== 'circleTo' && picking !== 'triangleB' && picking !== 'triangleC') {
      setPicked(prev => prev.length > 0 ? [] : prev);
    }
  }, [picking]);
  /**
   * the triangle growing into a strip while its next corners are picked, one after the other until picking is stopped
   */
  const [extendTriangleId, setExtendTriangleId] = useState<string>();
  const trianglesRef = useRef<ITriangle[]>(triangles);
  trianglesRef.current = triangles;
  const handleExtendTriangle = (id?: string) => {
    setExtendTriangleId(id);
    setPicking(id !== undefined ? 'triangleNext' : undefined);
  };
  const extending = picking === 'triangleNext';
  const extendable = triangles.some(t => t.id === extendTriangleId);
  useEffect(() => {
    if (extending && !extendable) {
      setPicking(undefined);
    }
  }, [extending, extendable]);
  /**
   * the label just placed, its text field gets the focus
   */
  const [focusLabelId, setFocusLabelId] = useState<string>();
  /**
   * the name of the feature (see LabelPickUtil), or else the coordinates under the mouse while placing a label, shown next to the cursor (not part of captured frames)
   */
  const [pickHover, setPickHover] = useState<{ x: number, y: number, text?: string, named?: boolean }>();
  /**
   * the layers as rendered, for the label search while picking (the picking handlers are set up once per picking)
   */
  const geoJsonLayersRef = useRef<IGeoJsonLayer[]>(geoJsonLayers);
  geoJsonLayersRef.current = geoJsonLayers;
  useEffect(() => {
    if (!picking) {
      return;
    }
    const viewApi = viewApiRef.current;
    if (!viewApi) {
      setPicking(undefined);
      return;
    }
    const subject = PICK_SUBJECTS[picking];
    const canvas = viewApi.getCanvas();
    const previousCursor = canvas.style.cursor;
    canvas.style.cursor = 'crosshair';

    // positions are found on the terrain, where the layers' points and lines are drawn (at sea level until the elevation is loaded)
    let rasterData: IRasterData | undefined;
    RasterUtil.getRasterData(AssetUtil.url(GroundLabelUtil.ELEVATION_PATH)).then(data => {
      rasterData = data;
    }).catch(e => console.warn('elevation for labels not loaded', e));

    /**
     * screen positions of geographic positions on the surface at the labels' height, none on the far side of the globe (its surface facing away from the camera)
     */
    const toProjector = (): TLabelProjector => {
      const baseGeo = GeoUtil.toSphereCapGeo(degSRef.current, 0);
      const sphereCapGeo = { ...baseGeo };
      const camera = new Vector3(...viewApi.getGeoCamera());
      const project = viewApi.getProjector();
      const position = new Vector3();
      const normal = new Vector3();
      const toCamera = new Vector3();
      return (lon, lat) => {
        sphereCapGeo.scale = (baseGeo.radius + GroundLabelUtil.toOffH(lon, lat, rasterData, reliefHeightRef.current)) / baseGeo.radius;
        GeoUtil.degToSphereCapPos(lon - 180, lat, sphereCapGeo, position);
        GeoUtil.degToSphereCapNrm(lon - 180, lat, sphereCapGeo, normal);
        if (normal.dot(toCamera.copy(camera).sub(position)) <= 0) {
          return undefined;
        }
        return project(position.x, position.y, position.z);
      };
    };
    /**
     * the ground under the pointer, and the feature there with its name (searched top down through the layers with a label field)
     */
    const pick = (clientX: number, clientY: number) => {
      const { origin, direction } = viewApi.getRay(clientX, clientY);
      const ground = GroundLabelUtil.intersectSurface(new Vector3(...origin), new Vector3(...direction), degSRef.current, rasterData, reliefHeightRef.current);
      const named = LabelPickUtil.pick(geoJsonLayersRef.current, clientX, clientY, ground, toProjector());
      return { ground, named };
    };
    // the search runs once per frame at most while the pointer moves
    let hoverFrame: number | undefined;
    let hoverEvent: PointerEvent | undefined;
    const handlePointerMove = (e: PointerEvent) => {
      hoverEvent = e;
      if (hoverFrame === undefined) {
        hoverFrame = requestAnimationFrame(() => {
          hoverFrame = undefined;
          if (!hoverEvent) {
            return;
          }
          const { ground, named } = pick(hoverEvent.clientX, hoverEvent.clientY);
          const name = named?.text ?? (ground ? GroundLabelUtil.formatCoordinates(ground.lon, ground.lat) : undefined);
          const strip = picking === 'triangleNext' ? trianglesRef.current.find(t => t.id === extendTriangleId) : undefined;
          if (strip && (named || ground)) {
            // the side it would be joined to
            const side = TriangleStripUtil.toJoin(strip, named ?? ground!);
            const before = typeof side === 'string' ? '' : `${side.map(TriangleUtil.toCornerName).join('')} → `;
            setPickHover({ x: hoverEvent.clientX, y: hoverEvent.clientY, text: `${before}${name}`, named: !!named && typeof side !== 'string' });
            return;
          }
          const before = picking === 'circleFrom' ? 'from ' : picking === 'triangleA' ? 'A: ' : picked.map(end => `${end.text} → `).join('');
          const text = name !== undefined ? `${before}${name}` : name;
          setPickHover({ x: hoverEvent.clientX, y: hoverEvent.clientY, text, named: !!named });
        });
      }
    };
    const handlePointerLeave = () => {
      hoverEvent = undefined;
      setPickHover(undefined);
    };

    // a click is a press and release at (almost) the same place, anything more is a drag of the view
    let down: { x: number, y: number } | undefined;
    const handlePointerDown = (e: PointerEvent) => {
      down = e.button === 0 ? { x: e.clientX, y: e.clientY } : undefined;
    };
    const handlePointerUp = (e: PointerEvent) => {
      if (!down || e.button !== 0 || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) {
        down = undefined;
        return;
      }
      down = undefined;
      const { ground, named } = pick(e.clientX, e.clientY);
      if (!named && !ground) {
        NotificationUtil.info(`click on the globe to place ${subject}`);
        return;
      }
      // on a point the label goes onto the point, on a line onto its closest place, in a polygon or elsewhere where clicked
      const end: IGreatCircleEnd = named ? { text: named.text, lon: named.lon, lat: named.lat } : { text: GroundLabelUtil.formatCoordinates(ground!.lon, ground!.lat), lon: ground!.lon, lat: ground!.lat };
      if (picking === 'label') {
        const label = GroundLabelUtil.create(end.lon, end.lat, end.text);
        console.log(`🏷 label placed at ${label.text}`);
        setGroundLabels(prev => [...prev, label]);
        setFocusLabelId(label.id);
        setPicking(undefined);
      } else if (picking === 'circleFrom') {
        setPicked([end]);
        setPicking('circleTo');
      } else if (picking === 'circleTo') {
        const [from] = picked;
        if (!GreatCircleUtil.isDefined(from, end)) {
          NotificationUtil.info('the end must not be the start or opposite to it, pick another place');
          return;
        }
        console.log(`◯ great circle placed from ${from.text} to ${end.text}`);
        setGreatCircles(prev => [...prev, GreatCircleUtil.create(from, end)]);
        setPicking(undefined);
      } else if (picking === 'triangleNext') {
        const strip = trianglesRef.current.find(t => t.id === extendTriangleId);
        if (!strip) {
          setPicking(undefined);
          return;
        }
        const side = TriangleStripUtil.toJoin(strip, end);
        if (typeof side === 'string') {
          NotificationUtil.info(JOIN_REFUSALS[side]);
          return;
        }
        const name = TriangleUtil.toCornerName(strip.corners.length);
        const extended = TriangleStripUtil.extend(strip, named ? end : { ...end, text: name }, side);
        console.log(`△ corner ${name} joined to ${side.map(TriangleUtil.toCornerName).join('')}`);
        // at once, for a second click before the next render
        trianglesRef.current = trianglesRef.current.map(t => t.id === strip.id ? extended : t);
        setTriangles(prev => prev.map(t => t.id === strip.id ? extended : t));
      } else {
        // a corner without a named place is just A, B or C, its coordinates show in the panel
        const corner: IGreatCircleEnd = named ? end : { ...end, text: TriangleUtil.toCornerName(picked.length) };
        if (picked.some(other => !GreatCircleUtil.isDefined(other, corner))) {
          NotificationUtil.info('a corner must not be another corner or opposite to it, pick another place');
          return;
        }
        if (picked.length < 2) {
          setPicked([...picked, corner]);
          setPicking(picked.length === 0 ? 'triangleB' : 'triangleC');
          return;
        }
        const corners: TFaceCorners = [picked[0], picked[1], corner];
        if (!TriangleUtil.isDefined(corners)) {
          NotificationUtil.info('the three corners lie on one great circle, pick another place');
          return;
        }
        const triangle = TriangleUtil.create(corners);
        console.log(`△ triangle placed at ${TriangleUtil.toListText(triangle)}`);
        setTriangles(prev => [...prev, triangle]);
        setPicking(undefined);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPicking(undefined);
      }
    };
    canvas.addEventListener('pointerdown', handlePointerDown);
    canvas.addEventListener('pointerup', handlePointerUp);
    canvas.addEventListener('pointermove', handlePointerMove);
    canvas.addEventListener('pointerleave', handlePointerLeave);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      canvas.removeEventListener('pointerdown', handlePointerDown);
      canvas.removeEventListener('pointerup', handlePointerUp);
      canvas.removeEventListener('pointermove', handlePointerMove);
      canvas.removeEventListener('pointerleave', handlePointerLeave);
      window.removeEventListener('keydown', handleKeyDown);
      if (hoverFrame !== undefined) {
        cancelAnimationFrame(hoverFrame);
      }
      canvas.style.cursor = previousCursor;
      setPickHover(undefined);
    };
  }, [picking, picked, extendTriangleId]);
  /**
   * the element last clicked on the globe, the content tab selects it, an eclipse the style tab (counted, so clicking the same element again selects it again)
   */
  const [selectRequest, setSelectRequest] = useState<ISceneSelection & { count: number }>();
  const handleSelectElement = useCallback((selection: ISceneSelection) => {
    setSelectRequest(previous => ({ ...selection, count: (previous?.count ?? 0) + 1 }));
    setPanelTabRef.current('content');
  }, []);
  /**
   * a path chosen to follow in the content tab, the capture tab opens with it
   */
  const [followRequest, setFollowRequest] = useState<{ id: string, count: number }>();
  /**
   * the row pinned below the capture tab, the keyframe panel shows its preview and render there
   */
  const [captureFooter, setCaptureFooter] = useState<HTMLDivElement | null>(null);
  const handleFollow = (id: string) => {
    setFollowRequest(previous => ({ id, count: (previous?.count ?? 0) + 1 }));
    setPanelTab('capture');
  };
  /**
   * a geojson layer whose look is opened in the style tab from the content tab
   */
  const [layerRequest, setLayerRequest] = useState<{ id: string, count: number }>();
  const handleStyleLayer = (id: string) => {
    setLayerRequest(previous => ({ id, count: (previous?.count ?? 0) + 1 }));
    setPanelTab('style');
  };
  /**
   * a keyframes file and a style file dropped, imported by the capture tab and the style row (counted, so the same file dropped again imports again)
   */
  const [keyframeImport, setKeyframeImport] = useState<{ text: string, fileName: string, count: number }>();
  const [styleImport, setStyleImport] = useState<{ text: string, fileName: string, count: number }>();
  /**
   * files dropped anywhere on the window or chosen by "browse" in the content tab, each goes where its kind belongs (see FileImportUtil.classify):
   * flights and geodata to the content, keyframes to the capture tab (replacing the keys), a style to the style row (saved and applied)
   * the tab of the first file taken opens, what can not be read is told in a warning
   */
  const importFiles = async (files: File[]) => {
    const addedFlights: IFlightTrack[] = [];
    const addedLayers: IGeoJsonLayer[] = [];
    const failed: string[] = [];
    let openTab: TPanelTab | undefined;
    for (const file of files) {
      try {
        const text = await FileImportUtil.readText(file);
        const kind = FileImportUtil.classify(file.name, text);
        if (kind === 'flight') {
          const flight = KmlUtil.parseFlight(text, file.name);
          addedFlights.push(flight);
          console.log(`✈ loaded ${file.name} (${flight.name}, ${flight.coordinates.length} points)`);
          openTab ??= 'content';
        } else if (kind === 'geojson') {
          if (file.size > GeoJsonLayerUtil.MAX_FILE_BYTES) {
            failed.push(`${file.name}: ${GeoJsonLayerUtil.formatBytes(file.size)}, geojson files can be ${GeoJsonLayerUtil.formatBytes(GeoJsonLayerUtil.MAX_FILE_BYTES)} at most`);
            continue;
          }
          // one layer per kind of geometry in the file, named apart from the layers there are
          const { layers, skipped } = GeoJsonLayerUtil.parse(text, file.name, [...geoJsonLayers, ...addedLayers]);
          addedLayers.push(...layers);
          if (skipped > 0) {
            failed.push(`${file.name}: ${skipped} features with invalid geometry skipped`);
          }
          console.log(`🗺 loaded ${file.name} (${layers.map(l => `${l.features.length} ${GeoJsonLayerUtil.kindOf(l)}s`).join(', ')})`);
          openTab ??= 'content';
        } else if (kind === 'keyframes') {
          setKeyframeImport(previous => ({ text, fileName: file.name, count: (previous?.count ?? 0) + 1 }));
          openTab ??= 'capture';
        } else if (kind === 'style') {
          setStyleImport(previous => ({ text, fileName: file.name, count: (previous?.count ?? 0) + 1 }));
          openTab ??= 'style';
        } else {
          failed.push(`${file.name}: not a flight (.kml, .kmz), geodata (.geojson), keyframes or style file`);
        }
      } catch (error) {
        failed.push(`${file.name}: ${NotificationUtil.toMessage(error)}`);
      }
    }
    // shown in the notifications, which hide by themselves
    failed.forEach(message => NotificationUtil.warning(message));
    if (addedFlights.length > 0) {
      setFlights(previous => [...previous, ...addedFlights].sort((a, b) => a.start - b.start));
    }
    if (addedLayers.length > 0) {
      setGeoJsonLayers(previous => GeoJsonLayerUtil.sortByKind([...previous, ...addedLayers]));
    }
    if (openTab) {
      setPanelTab(openTab);
    }
  };
  // a render takes over the view, placing a label, great circle or triangle stops
  useEffect(() => {
    if (renderProgress?.active) {
      setPicking(undefined);
    }
  }, [renderProgress?.active]);

  const [sceneProps, setSceneProps] = useState<Omit<ISceneProps, 'layers' | 'symbology'>>({
    instant: instantRef.current,
    degS: degSRef.current,
    controlsProps: {
      id: ObjectUtil.createId(),
      action: {
        stamp: '',
        key: ''
      },
      instant: instantRef.current,
      handleScreenshotCompleted,
      viewApiRef
    }
  });

  /**
   * the mgrs grid is made for the view while it is shown, once the camera has come to rest (and when the curvature changes)
   */
  const mgrsShown = geoJsonLayers.some(l => l.builtIn === 'mgrs' && l.visible);
  const mgrsKeyRef = useRef<string>('');
  /**
   * make the mgrs grid for the view now (while it is shown), true if it changed; a rendered frame calls it rather than waiting for the camera to rest (see renderKeyframes)
   */
  const mgrsUpdateRef = useRef<() => boolean>(undefined);
  useEffect(() => {
    if (!mgrsShown) {
      mgrsKeyRef.current = '';
      return;
    }
    let timeout: number | undefined;
    let frame = 0;
    let unsubscribe: (() => void) | undefined;
    const update = (): boolean => {
      window.clearTimeout(timeout);
      const viewApi = viewApiRef.current;
      if (!viewApi) {
        return false;
      }
      const started = performance.now();
      const grid = MgrsViewUtil.toGrid(viewApi, degSRef.current, mgrsKeyRef.current);
      const key = grid?.key ?? '';
      if (key === mgrsKeyRef.current) {
        return false;
      }
      mgrsKeyRef.current = key;
      console.log(`▦ mgrs grid ${key || 'none'} (${grid?.features?.length ?? 0} cells, ${Math.round(performance.now() - started)} ms)`);
      setGeoJsonLayers(prev => prev.map(l => l.builtIn === 'mgrs' ? { ...l, features: grid?.features ?? [] } : l));
      return true;
    };
    mgrsUpdateRef.current = update;
    const schedule = () => {
      window.clearTimeout(timeout);
      timeout = window.setTimeout(update, MGRS_DELAY_MS);
    };
    const attach = () => {
      const viewApi = viewApiRef.current;
      if (!viewApi) {
        frame = requestAnimationFrame(attach);
        return;
      }
      unsubscribe = viewApi.subscribe(schedule);
      schedule();
    };
    attach();
    return () => {
      cancelAnimationFrame(frame);
      unsubscribe?.();
      window.clearTimeout(timeout);
      mgrsUpdateRef.current = undefined;
    };
  }, [mgrsShown, sceneProps.degS]);

  /**
   * information drawn onto captured frames (and onto the capture preview), always on
   */
  // the wind's data is credited while the wind or the storms are shown (see WindUtil.toCredit)
  const windLevels = useWindLevels();
  const windRangesAll = useMemo(() => WindUtil.toAllRanges(windLevels), [windLevels]);
  const windShown = WindUtil.isShownAt(windRangesAll, sceneProps.instant);
  const cloudIndex = useCloudIndex();
  // the clouds come from GFS as well, credited alike
  const credit = WindUtil.toCredit(windShown ? windLevels.filter(index => WindUtil.toLevelLook(symbology.wind, index).shown) : [], windLevels.find(WindUtil.isMain), sceneProps.instant, layers.storms)
    ?? (CloudUtil.isShownAt(cloudIndex, symbology.cloud, sceneProps.instant) ? WindUtil.GFS_CREDIT : undefined);
  const frameInfo = useMemo<IFrameInfo>(() => {
    const flight = frameFlight && keyFlights.includes(frameFlight) ? frameFlight : undefined;
    // rendering and the preview know the frame, otherwise the instant's place in the time span of the followed path's keys (none for a great circle, its keys share one instant)
    const span = flight ? keySpans[flight] : undefined;
    const spanProgress = span && span.end > span.start ? Math.max(0, Math.min(1, (sceneProps.instant - span.start) / (span.end - span.start))) : undefined;
    return {
      instant: sceneProps.instant,
      degS: sceneProps.degS,
      title,
      subtitle,
      flight,
      pathDate: framePathDate,
      progress: frameProgress ?? spanProgress,
      credit,
    };
  }, [sceneProps.instant, sceneProps.degS, title, subtitle, frameFlight, framePathDate, keyFlights, keySpans, frameProgress, credit]);
  useEffect(() => {
    ScreenshotUtil.getInstance().setFrameInfo(frameInfo);
  }, [frameInfo]);

  useEffect(() => {

    console.log('✨ building user interface component (no-props)');

    // p: export a single png of the current view, a / d: rotate
    // h: show / hide the help tab, esc: fold the panel while the help is shown
    const handleKeyUp = (e: KeyboardEvent) => {
      // typing into the keyframe panel must not trigger shortcuts
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) {
        return;
      }
      // help is available at all times, also while rendering
      const helpShown = panelRef.current.open && panelRef.current.tab === 'help';
      if (e.key === 'h') {
        if (helpShown) {
          setPanelOpenRef.current(false);
        } else {
          setPanelTabRef.current('help');
        }
        return;
      } else if (e.key === 'Escape') {
        if (helpShown) {
          setPanelOpenRef.current(false);
        }
        return;
      }
      // while a keyframe sequence renders, shortcuts are ignored (stop from the panel)
      if (renderActiveRef.current) {
        return;
      }
      if (e.key === 'a' || e.key === 'd' || e.key === 'p') {
        handleActionRequested(e.key);
      }
    };
    window.addEventListener('keyup', handleKeyUp);

    return () => {
      window.removeEventListener('keyup', handleKeyUp);
      cancelPending();
    };

  }, []);

  return (
    <ThemeProvider theme={ThemeUtil.getTheme()}>

      <SceneErrorBoundary>
        <SceneComponent {...sceneProps} layers={layers} flights={flights} geoJsonLayers={geoJsonLayers} groundLabels={groundLabels} greatCircles={greatCircles} triangles={triangles} eclipses={eclipses} symbology={symbology} onSelectElement={picking || renderProgress?.active ? undefined : handleSelectElement} style={{ height: '100%', width: '100%' }} />
      </SceneErrorBoundary>
      <HudComponent frameInfo={frameInfo} getViewApi={getViewApi} />
      <CaptureFrameComponent />
      <PanelComponent
        tab={panel.tab}
        open={panel.open}
        onTabChange={setPanelTab}
        onOpenChange={setPanelOpen}
        renderActive={!!renderProgress?.active}
        onCenter={() => CenterViewUtil.centerView(viewApiRef.current, sceneProps.instant, sceneProps.degS, layers.rotation)}
        onScreenshot={() => handleActionRequested('p')}
        peek={
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <Button aria-label="one hour back" disabled={!!renderProgress?.active} onClick={() => applyState({ instant: sceneProps.instant - HOUR_MS })}>−1 h</Button>
            <Box sx={{ flex: 1, height: 44, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: FONT_FAMILY, fontSize: '15px', background: '#2a2a27', border: '1px solid #3a3a36', borderRadius: '10px' }}>
              {new Date(sceneProps.instant).toISOString().substring(5, 16).replace('T', ' ')} UTC
            </Box>
            <Button aria-label="one hour on" disabled={!!renderProgress?.active} onClick={() => applyState({ instant: sceneProps.instant + HOUR_MS })}>+1 h</Button>
          </Box>
        }
        picking={picking ? `Tap ${picking === 'label' ? 'the place of ' : ''}${PICK_SUBJECTS[picking]}` : undefined}
        onCancelPicking={() => setPicking(undefined)}
        footers={{ style: <StyleSectionComponent state={styleState} onApplyStyle={applyStyle} importRequest={styleImport} />, capture: <div ref={setCaptureFooter} /> }}
        panes={{
          view: (
            <ViewPanelComponent
              instant={sceneProps.instant}
              degS={sceneProps.degS}
              renderActive={!!renderProgress?.active}
              getViewApi={() => viewApiRef.current}
              onApply={applyState}
              layers={layers}
              onLayersChange={setLayers}
              title={title}
              onTitleChange={setTitle}
              subtitle={subtitle}
              onSubtitleChange={setSubtitle}
            />
          ),
          style: (
            <StylePanelComponent
              layers={layers}
              onLayersChange={setLayers}
              styleState={styleState}
              onStyleStateChange={changeStyleState}
              layerRequest={layerRequest}
              windAutoColor={WindUtil.toTrailColor(layers.wash, layers.washColor)}
            />
          ),
          content: (
            <FeaturePanelComponent
              onFiles={importFiles}
              flights={flights}
              onChange={setFlights}
              stored={flightsStored}
              geoJsonLayers={geoJsonLayers}
              onGeoJsonLayersChange={layers => setGeoJsonLayers(GeoJsonLayerUtil.sortByKind(layers))}
              geoJsonLayersStored={geoJsonLayersStored}
              labels={groundLabels}
              onLabelsChange={setGroundLabels}
              labelsStored={groundLabelsStored}
              picking={picking}
              onPickingChange={setPicking}
              extendTriangleId={extending ? extendTriangleId : undefined}
              onExtendTriangle={handleExtendTriangle}
              focusLabelId={focusLabelId}
              onLabelFocused={() => setFocusLabelId(undefined)}
              greatCircles={greatCircles}
              onGreatCirclesChange={setGreatCircles}
              greatCirclesStored={greatCirclesStored}
              triangles={triangles}
              onTrianglesChange={setTriangles}
              trianglesStored={trianglesStored}
              eclipses={eclipses}
              onEclipsesChange={setEclipses}
              eclipsesStored={eclipsesStored}
              selectRequest={selectRequest}
              onApply={applyState}
              onFollow={handleFollow}
              onStyleLayer={handleStyleLayer}
              renderActive={!!renderProgress?.active}
            />
          ),
          capture: (
            <KeyframePanelComponent
              instant={sceneProps.instant}
              degS={sceneProps.degS}
              renderProgress={renderProgress}
              getViewApi={() => viewApiRef.current}
              onApply={applyState}
              onRender={renderKeyframes}
              onStop={() => stopRender('stopped')}
              flights={flights}
              greatCircles={greatCircles}
              eclipses={eclipses}
              onKeysChange={handleKeysChange}
              rotatingEarth={layers.rotation}
              reliefHeight={layers.reliefHeight}
              fov={layers.fov}
              onTitleChange={setTitle}
              onSubtitleChange={setSubtitle}
              followRequest={followRequest}
              importRequest={keyframeImport}
              footerTarget={captureFooter}
            />
          ),
          help: <HelpComponent active={panel.open && panel.tab === 'help'} />,
        }}
      />
      {picking && pickHover ? (
        <div style={{
          position: 'fixed',
          left: pickHover.x + 14,
          top: pickHover.y + 14,
          padding: '2px 6px',
          backgroundColor: 'rgba(30, 30, 28, 0.85)',
          border: '1px solid rgba(255, 255, 255, 0.15)',
          borderRadius: '2px',
          color: pickHover.text ? '#e6c84a' : 'rgba(230, 230, 230, 0.6)',
          // the name of a feature, which the label will take
          fontWeight: pickHover.named ? 'bold' : 'normal',
          fontFamily: FONT_FAMILY,
          fontSize: '11px',
          whiteSpace: 'nowrap',
          pointerEvents: 'none',
          zIndex: 12,
        }}>{pickHover.text ?? 'off the globe'}</div>
      ) : null}
      <ReadoutComponent active={layers.readout && !picking && !renderProgress?.active} getViewApi={getViewApi} instant={sceneProps.instant} degS={sceneProps.degS} reliefHeight={layers.reliefHeight} />
      <DropOverlayComponent onFiles={importFiles} disabled={!!renderProgress?.active} />
      <LoadingComponent />
      <NotificationComponent />

    </ThemeProvider >
  );

}

export default UserInterfaceComponent;

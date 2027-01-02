import { IStyle, IStyleState, StyleUtil } from "../utils/StyleUtil";
import { Box, Button, ThemeProvider } from "@mui/material";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { IKeyframe, IKeyframeSample, IKeyframeTrack } from "../utils/IKeyframe";
import { ObjectUtil } from "../utils/ObjectUtil";
import { IFrameInfo } from "../utils/FrameInfoUtil";
import { IGroundPlace } from "./types/IGroundPrint";
import { CaptureFrameUtil } from "../utils/CaptureFrameUtil";
import { ScreenshotUtil, TSequenceOutput } from "../utils/ScreenshotUtil";
import { CaptureSizeContext } from "../utils/useCaptureSize";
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
import { usePanelState } from "../utils/usePanelState";
import { FileImportUtil } from "../utils/FileImportUtil";
import DropOverlayComponent from "./DropOverlayComponent";
import ReadoutComponent from "./ReadoutComponent";
import { CenterViewUtil } from "../utils/CenterViewUtil";
import FeaturePanelComponent from "./FeaturePanelComponent";
import KeyframePanelComponent, { IKeyframeRenderProgress } from "./KeyframePanelComponent";
import SceneComponent from "./SceneComponent";
import ViewPanelComponent from "./ViewPanelComponent";
import { IViewApi } from "./types/IControlsProps";
import { ViewStorageUtil } from "../utils/ViewStorageUtil";
import { GroundLabelUtil } from "../utils/GroundLabelUtil";
import { GreatCircleUtil } from "../utils/GreatCircleUtil";
import { BufferUtil } from "../utils/BufferUtil";
import { SunPathUtil } from "../utils/SunPathUtil";
import { TriangleUtil } from "../utils/TriangleUtil";
import { EclipseUtil } from "../utils/EclipseUtil";
import { useWindLevels, WindUtil } from "../utils/WindUtil";
import { CloudUtil, useCloudIndex } from "../utils/CloudUtil";
import { ISymbology } from "./types/ISymbology";
import { SymbologyUtil } from "../utils/SymbologyUtil";
import { ISceneSelection } from "../utils/SceneSelectUtil";
import { SceneWorkUtil } from "../utils/SceneWorkUtil";
import { FONT_FAMILY } from "../utils/FontUtil";
import { ILayerSettings, toTintStrength } from "./types/ILayerSettings";
import { ISceneProps } from "./types/ISceneProps";
import { IInitialState, UiStorageUtil } from "../utils/UiStorageUtil";
import { useStoredText } from "../utils/useStoredText";
import { useStoredList } from "../utils/useStoredList";
import { GroundPrintUtil } from "../utils/GroundPrintUtil";
import { CompassRoseUtil } from "../utils/CompassRoseUtil";
import { ScaleBarUtil } from "../utils/ScaleBarUtil";
import { TintKeyUtil } from "../utils/TintKeyUtil";
import { PICK_SUBJECTS, usePicking } from "../utils/usePicking";
import ToolsComponent from "./ToolsComponent";
import SnapMarkerComponent from "./SnapMarkerComponent";
import { CreatureUtil } from "../utils/CreatureUtil";
import { DrawingUtil } from "../utils/DrawingUtil";
import { TToolSlot, useTools } from "../utils/useTools";
import { useSnapping } from "../utils/useSnapping";
import { useDrawing } from "../utils/useDrawing";
import { useDrawingEdit } from "../utils/useDrawingEdit";
import { useDrawingSelect } from "../utils/useDrawingSelect";
import { useDrawnLayers } from "../utils/useDrawnLayers";
import { TBuiltInLayer, TGeoJsonLayerKind } from "./types/IGeoJsonLayer";
import { useMgrsView } from "../utils/useMgrsView";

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
 * delay before the view is written to local storage, so dragging the camera does not write on every frame
 */
const VIEW_SAVE_DELAY_MS = 500;

const HOUR_MS = 60 * 60 * 1000;

function UserInterfaceComponent() {

  const initialStateRef = useRef<IInitialState>(undefined);
  if (!initialStateRef.current) {
    initialStateRef.current = UiStorageUtil.loadInitialState();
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
  const [title, setTitle] = useStoredText(UiStorageUtil.TITLE_STORAGE_KEY);
  /**
   * the subtitle below the title, entered in the capture panel (set to "follow" when keys are added along a path), persisted to local storage
   */
  const [subtitle, setSubtitle] = useStoredText(UiStorageUtil.SUBTITLE_STORAGE_KEY);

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
  const [layers, setLayers] = useState<ILayerSettings>(UiStorageUtil.loadLayers);
  // for the picking handlers, which are set up once per picking
  const reliefHeightRef = useRef<number>(layers.reliefHeight);
  reliefHeightRef.current = layers.reliefHeight;
  useEffect(() => UiStorageUtil.saveLayers(layers), [layers]);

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
    ScreenshotUtil.getInstance().endSequence();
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
   * flights uploaded as kml through the content panel, each list is saved on change (see useStoredList)
   */
  const [flights, setFlights, flightsStored] = useStoredList(FlightStorageUtil.load, FlightStorageUtil.save);

  /**
   * geojson files uploaded through the content panel
   */
  const [geoJsonLayers, setGeoJsonLayers, geoJsonLayersStored] = useStoredList(GeoJsonLayerUtil.load, GeoJsonLayerUtil.save);
  // the features of the built-in layers come from the app's assets, once, the large ones when they are first shown
  const requestedBuiltIns = useRef(new Set<TBuiltInLayer>());
  const neededBuiltIns = geoJsonLayers.filter(l => l.builtIn && (l.visible || !GeoJsonLayerUtil.BUILT_IN[l.builtIn].onDemand)).map(l => l.builtIn).join();
  useEffect(() => {
    geoJsonLayers.filter(l => l.builtIn && neededBuiltIns.split(',').includes(l.builtIn) && !requestedBuiltIns.current.has(l.builtIn)).forEach(({ builtIn }) => {
      requestedBuiltIns.current.add(builtIn!);
      GeoJsonLayerUtil.loadBuiltInFeatures(builtIn!).then(features => {
        setGeoJsonLayers(prev => prev.map(l => l.builtIn === builtIn ? { ...l, features } : l));
      }).catch(error => {
        // a failed download is also listed by the loading indicator
        NotificationUtil.error(`the ${builtIn} layer could not be loaded: ${NotificationUtil.toMessage(error)}`, error);
        // showing it again tries again
        requestedBuiltIns.current.delete(builtIn!);
      });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [neededBuiltIns]);

  /**
   * labels placed on the ground through the content panel
   */
  const [groundLabels, setGroundLabels, groundLabelsStored] = useStoredList(GroundLabelUtil.load, GroundLabelUtil.save);

  /**
   * great circles through two places picked on the globe
   */
  const [greatCircles, setGreatCircles, greatCirclesStored] = useStoredList(GreatCircleUtil.load, GreatCircleUtil.save);
  /**
   * spherical triangles through three places picked on the globe
   */
  const [triangles, setTriangles, trianglesStored] = useStoredList(TriangleUtil.load, TriangleUtil.save);
  /**
   * geodetic buffers around features picked on the globe
   */
  const [buffers, setBuffers, buffersStored] = useStoredList(BufferUtil.load, BufferUtil.save);
  /**
   * the course of the sun over places picked on the globe
   */
  const [sunPaths, setSunPaths, sunPathsStored] = useStoredList(SunPathUtil.load, SunPathUtil.save);
  /**
   * points, lines and polygons drawn on the globe, each of their groups is one of the geojson layers
   */
  const [drawings, setDrawings, drawingsStored] = useStoredList(DrawingUtil.load, DrawingUtil.save);
  useDrawnLayers(drawings, setGeoJsonLayers);

  /**
   * solar and lunar eclipses shown through the style
   */
  const [eclipses, setEclipses, eclipsesStored] = useStoredList(EclipseUtil.load, EclipseUtil.save);

  /**
   * where the scale bar lies on the ground, its length, its look and whether it is shown are part of the symbology
   */
  const [scaleBar, setScaleBar] = useState<IGroundPlace>(() => GroundPrintUtil.load(ScaleBarUtil));
  useEffect(() => {
    GroundPrintUtil.save(ScaleBarUtil, scaleBar);
  }, [scaleBar]);
  /**
   * the same for the key of the tints
   */
  const [tintKey, setTintKey] = useState<IGroundPlace>(() => GroundPrintUtil.load(TintKeyUtil));
  useEffect(() => {
    GroundPrintUtil.save(TintKeyUtil, tintKey);
  }, [tintKey]);
  /**
   * and for the compass rose
   */
  const [compassRose, setCompassRose] = useState<IGroundPlace>(() => GroundPrintUtil.load(CompassRoseUtil));
  useEffect(() => {
    GroundPrintUtil.save(CompassRoseUtil, compassRose);
  }, [compassRose]);
  /**
   * the ships and sea creatures, where each is and its size, their overall size and look are part of the symbology
   */
  const [creatures, setCreatures, creaturesStored] = useStoredList(CreatureUtil.load, CreatureUtil.save);

  /**
   * how the items of the content and the levels of the wind look, all items of a kind alike, set in the style section of the view panel, part of a style
   */
  const [symbology, setSymbology] = useState<ISymbology>(UiStorageUtil.loadSymbology);
  useEffect(() => {
    SymbologyUtil.save(symbology);
  }, [symbology]);

  /**
   * what a style decides about (see StyleUtil): set in the style section of the view panel
   */
  const styleState: IStyleState = { layers, geoJsonLayers, symbology, flights, labels: groundLabels, circles: greatCircles, triangles, buffers, sunPaths, eclipses };
  const changeStyleState = (change: Partial<IStyleState>) => {
    if (change.layers) setLayers(change.layers);
    if (change.geoJsonLayers) setGeoJsonLayers(change.geoJsonLayers);
    if (change.symbology) setSymbology(change.symbology);
    if (change.flights) setFlights(change.flights);
    if (change.labels) setGroundLabels(change.labels);
    if (change.circles) setGreatCircles(change.circles);
    if (change.triangles) setTriangles(change.triangles);
    if (change.buffers) setBuffers(change.buffers);
    if (change.sunPaths) setSunPaths(change.sunPaths);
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
    setBuffers(prev => StyleUtil.applyBuffers(style, prev));
    setSunPaths(prev => StyleUtil.applySunPaths(style, prev));
    setEclipses(prev => StyleUtil.applyEclipses(style, prev));
  };

  /**
   * what everything placed below snaps to
   */
  const { snap, setSnap, getSnapContent } = useSnapping({ circles: greatCircles, triangles, buffers, symbology });
  /**
   * placing a label, a great circle, the corners of a triangle, a buffer or a sun path by clicks on the globe, see usePicking
   */
  const { picking, setPicking, extendTriangleId, extending, handleExtendTriangle, extendBufferId, extendingBuffer, handleExtendBuffer, moveCreatureId, handleMoveCreature, focusLabelId, setFocusLabelId, pickHover, rubberband } = usePicking({ viewApiRef, degSRef, reliefHeightRef, geoJsonLayers, getSnapContent, snap, triangles, buffers, setGroundLabels, setGreatCircles, setTriangles, setBuffers, setSunPaths, places: { scaleBar, tintKey, compassRose }, creatures, setScaleBar, setTintKey, setCompassRose, setCreatures });
  /**
   * drawing points, lines and polygons, see useDrawing, and moving the places of one, see useDrawingEdit, either one of these or picking
   */
  const drawing = useDrawing({ viewApiRef, degSRef, reliefHeightRef, geoJsonLayers, getSnapContent, snap, drawings, setDrawings });
  const drawingEdit = useDrawingEdit({ viewApiRef, degSRef, reliefHeightRef, geoJsonLayers, getSnapContent, snap, drawings, setDrawings });
  /**
   * combining polygons, picked by clicks on the globe, which is like picking and drawing one thing at a time
   */
  const tools = useTools({ viewApiRef, degSRef, reliefHeightRef, geoJsonLayers, triangles, buffers, setDrawings, active: panel.open && panel.tab === 'tools' });
  const startDrawing = (kind?: TGeoJsonLayerKind) => {
    setPicking(undefined);
    drawingEdit.setId(undefined);
    tools.pick(undefined);
    drawing.start(kind);
  };
  const editDrawing = (id?: string) => {
    setPicking(undefined);
    drawing.start(undefined);
    tools.pick(undefined);
    drawingEdit.setId(id);
  };
  const pickToolSource = (slot?: TToolSlot) => {
    setPicking(undefined);
    drawing.start(undefined);
    drawingEdit.setId(undefined);
    tools.pick(slot);
  };
  useEffect(() => {
    if (picking) {
      drawing.start(undefined);
      drawingEdit.setId(undefined);
      tools.pick(undefined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picking]);
  const placing = !!picking || !!drawing.kind || !!drawingEdit.drawing || !!tools.slot;
  const placeHover = picking ? pickHover : drawing.kind ? drawing.hover : drawingEdit.drawing ? drawingEdit.hover : tools.hover;
  const stopPlacing = () => {
    setPicking(undefined);
    drawing.start(undefined);
    drawingEdit.setId(undefined);
    tools.pick(undefined);
  };
  /**
   * the element last clicked on the globe, the content tab selects it, an eclipse the style tab (counted, so clicking the same element again selects it again)
   */
  const [selectRequest, setSelectRequest] = useState<ISceneSelection & { count: number }>();
  const handleSelectElement = useCallback((selection: ISceneSelection) => {
    setSelectRequest(previous => ({ ...selection, count: (previous?.count ?? 0) + 1 }));
    setPanelTabRef.current('content');
  }, []);
  const creaturesLook = symbology.creatures;
  const findCreature = (place: IGroundPlace): ISceneSelection | undefined => {
    const prints = CreatureUtil.toPrints({ scaleBar, tintKey, compassRose }, symbology, toTintStrength(layers) > 0);
    const found = CreatureUtil.findAt(CreatureUtil.toFree(creatures, creaturesLook.km, prints), creaturesLook.km, place);
    return found && { kind: 'creature', id: found.id };
  };
  const handleClickMissed = useDrawingSelect({ viewApiRef, degSRef, reliefHeightRef, geoJsonLayers, drawings, active: !placing && !renderProgress?.active, onSelect: handleSelectElement, findOnGround: creaturesLook.shown ? findCreature : undefined });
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
    const { flights: addedFlights, geoJsonLayers: addedLayers, keyframes, styles, failed, openTab } = await FileImportUtil.importAll(files, geoJsonLayers);
    keyframes.forEach(({ text, fileName }) => setKeyframeImport(previous => ({ text, fileName, count: (previous?.count ?? 0) + 1 })));
    styles.forEach(({ text, fileName }) => setStyleImport(previous => ({ text, fileName, count: (previous?.count ?? 0) + 1 })));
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
  // a render takes over the view, placing a label, great circle, triangle or buffer stops, and drawing
  useEffect(() => {
    if (renderProgress?.active) {
      stopPlacing();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
   * the mgrs grid for the view while it is shown, see useMgrsView
   */
  const mgrsUpdateRef = useMgrsView(geoJsonLayers, setGeoJsonLayers, viewApiRef, degSRef, sceneProps.degS);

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
      fov: layers.fov,
      title,
      subtitle,
      flight,
      pathDate: framePathDate,
      progress: frameProgress ?? spanProgress,
      credit,
      cartouche: layers.cartouche,
    };
  }, [sceneProps.instant, sceneProps.degS, layers.fov, title, subtitle, frameFlight, framePathDate, keyFlights, keySpans, frameProgress, credit, layers.cartouche]);
  useEffect(() => {
    ScreenshotUtil.getInstance().setFrameInfo(frameInfo);
  }, [frameInfo]);

  // the size of captured frames, for the scene and the overlays through the context, for the captures here
  const [captureSizeId, setCaptureSizeId] = useStoredText(UiStorageUtil.CAPTURE_SIZE_STORAGE_KEY);
  const captureSize = CaptureFrameUtil.toSize(captureSizeId);
  useEffect(() => {
    ScreenshotUtil.getInstance().setSize(captureSize);
  }, [captureSize]);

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
    <CaptureSizeContext.Provider value={captureSize}>

      <SceneErrorBoundary>
        <SceneComponent {...sceneProps} layers={layers} flights={flights} geoJsonLayers={geoJsonLayers} groundLabels={groundLabels} greatCircles={greatCircles} triangles={triangles} buffers={buffers} sunPaths={sunPaths} rubberband={rubberband ?? drawing.rubberband ?? drawingEdit.rubberband ?? tools.rubberband} eclipses={eclipses} symbology={symbology} scaleBar={scaleBar} tintKey={tintKey} compassRose={compassRose} creatures={creatures} onSelectElement={placing || renderProgress?.active ? undefined : handleSelectElement} onClickMissed={handleClickMissed} style={{ height: '100%', width: '100%' }} />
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
        onZoomFull={() => CenterViewUtil.zoomFull(viewApiRef.current, sceneProps.instant, sceneProps.degS, layers.rotation, layers.fov, captureSize)}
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
        picking={picking ? `Tap ${picking === 'label' || picking === 'scaleBar' || picking === 'tintKey' || picking === 'compassRose' || picking === 'creature' ? 'the place of ' : ''}${PICK_SUBJECTS[picking]}` : drawing.kind ? drawing.kind === 'point' ? 'Tap places for points' : `Tap places of the ${drawing.kind}` : drawingEdit.drawing ? drawingEdit.drawing.kind === 'point' ? 'Drag the point' : `Drag the places of ${drawingEdit.drawing.name || `the ${drawingEdit.drawing.kind}`}` : tools.slot ? `Tap polygon ${tools.slot.toUpperCase()}` : undefined}
        onCancelPicking={stopPlacing}
        cancelText={drawingEdit.drawing ? 'done' : undefined}
        pickingActions={drawing.kind && drawing.kind !== 'point' ? (
          <>
            <Button disabled={drawing.count === 0} onClick={drawing.undo}>undo</Button>
            <Button disabled={drawing.count < DrawingUtil.MIN_POSITIONS[drawing.kind]} onClick={drawing.finish}>finish</Button>
          </>
        ) : undefined}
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
              buffers={buffers}
              onBuffersChange={setBuffers}
              buffersStored={buffersStored}
              sunPaths={sunPaths}
              onSunPathsChange={setSunPaths}
              sunPathsStored={sunPathsStored}
              instant={sceneProps.instant}
              extendBufferId={extendingBuffer ? extendBufferId : undefined}
              onExtendBuffer={handleExtendBuffer}
              drawings={drawings}
              onDrawingsChange={setDrawings}
              drawingControl={{ ...drawing, start: startDrawing, editId: drawingEdit.id, edit: editDrawing }}
              scaleBar={scaleBar}
              scaleBarLook={symbology.scaleBar}
              onScaleBarShow={() => setSymbology(prev => ({ ...prev, scaleBar: { ...prev.scaleBar, shown: true } }))}
              tintKey={tintKey}
              tintKeyLook={symbology.tintKey}
              onTintKeyShow={() => setSymbology(prev => ({ ...prev, tintKey: { ...prev.tintKey, shown: true } }))}
              tintsShown={toTintStrength(layers) > 0}
              compassRose={compassRose}
              compassRoseLook={symbology.compassRose}
              onCompassRoseShow={() => setSymbology(prev => ({ ...prev, compassRose: { ...prev.compassRose, shown: true } }))}
              creatures={creatures}
              onCreaturesChange={setCreatures}
              creaturesStored={creaturesStored}
              creaturesLook={creaturesLook}
              onCreaturesShow={() => setSymbology(prev => ({ ...prev, creatures: { ...prev.creatures, shown: true } }))}
              moveCreatureId={moveCreatureId}
              onMoveCreature={handleMoveCreature}
              onGoTo={(place, sizeKm) => CenterViewUtil.goTo(viewApiRef.current, sceneProps.instant, sceneProps.degS, layers.rotation, layers.fov, place, sizeKm)}
              snap={snap}
              onSnapChange={setSnap}
              drawingsStored={drawingsStored}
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
          tools: <ToolsComponent control={{ ...tools, pick: pickToolSource }} drawings={drawings} onShow={id => handleSelectElement({ kind: 'drawing', id })} disabled={!!renderProgress?.active} />,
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
              onCaptureSizeChange={setCaptureSizeId}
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
      {placeHover?.marker ? <SnapMarkerComponent {...placeHover.marker} /> : null}
      {placeHover ? (
        <div style={{
          position: 'fixed',
          left: placeHover.x + 14,
          top: placeHover.y + 14,
          padding: '2px 6px',
          backgroundColor: 'rgba(30, 30, 28, 0.85)',
          border: '1px solid rgba(255, 255, 255, 0.15)',
          borderRadius: '2px',
          color: placeHover.text ? '#e6c84a' : 'rgba(230, 230, 230, 0.6)',
          // the name of a feature, which the label will take
          fontWeight: placeHover.named ? 'bold' : 'normal',
          fontFamily: FONT_FAMILY,
          fontSize: '11px',
          whiteSpace: 'nowrap',
          pointerEvents: 'none',
          zIndex: 12,
        }}>{placeHover.text ?? 'off the globe'}</div>
      ) : null}
      <ReadoutComponent active={layers.readout && !placing && !renderProgress?.active} getViewApi={getViewApi} instant={sceneProps.instant} degS={sceneProps.degS} reliefHeight={layers.reliefHeight} />
      <DropOverlayComponent onFiles={importFiles} disabled={!!renderProgress?.active} />
      <LoadingComponent />
      <NotificationComponent />

    </CaptureSizeContext.Provider>
    </ThemeProvider >
  );

}

export default UserInterfaceComponent;

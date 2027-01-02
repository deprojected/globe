import { Canvas, RootState } from '@react-three/fiber';
import { useMemo, useState } from 'react';
import { PCFShadowMap } from "three";
import { EclipticTiltUtil } from '../utils/EclipticTiltUtil';
import { FlightUtil } from '../utils/FlightUtil';
import { NotificationUtil } from "../utils/NotificationUtil";
import AxisComponent from './AxisComponent';
import ControlsComponent from "./ControlsComponent";
import FlightLabelComponent from './FlightLabelComponent';
import FlightMarkerComponent from './FlightMarkerComponent';
import GeoJsonLayerComponent from './GeoJsonLayerComponent';
import GroundNameComponent from './GroundNameComponent';
import ViewLightComponent from './ViewLightComponent';
import GlobeComponent from "./GlobeComponent";
import EclipsePathComponent from './EclipsePathComponent';
import GreatCircleComponent from './GreatCircleComponent';
import RubberbandComponent from './RubberbandComponent';
import BufferComponent from './BufferComponent';
import { BufferLabelUtil } from '../utils/BufferLabelUtil';
import { GeoJsonLayerUtil } from '../utils/GeoJsonLayerUtil';
import { GreatCircleUtil } from '../utils/GreatCircleUtil';
import CompassRoseComponent from './CompassRoseComponent';
import HourDialComponent from './HourDialComponent';
import MountainComponent from './MountainComponent';
import CreatureComponent from './CreatureComponent';
import GroundPrintComponent from './GroundPrintComponent';
import { CreatureUtil } from '../utils/CreatureUtil';
import { ScaleBarUtil } from '../utils/ScaleBarUtil';
import { TintKeyUtil } from '../utils/TintKeyUtil';
import TriangleComponent from './TriangleComponent';
import { TriangleUtil } from '../utils/TriangleUtil';
import GroundLabelComponent from './GroundLabelComponent';
import KmlComponent from './KmlComponent';
import MoonComponent from './MoonComponent';
import SunCompoment from './SunCompoment';
import SunPathComponent from './SunPathComponent';
import TerminatorComponent from './TerminatorComponent';
import { IRouteSymbol } from "./types/IRouteSymbol";
import { toTintStrength, toWaterlineOpacity } from './types/ILayerSettings';
import { ISceneProps } from "./types/ISceneProps";
import { LabelSymbolUtil } from "../utils/LabelSymbolUtil";
import { LineStencilUtil } from "../utils/LineStencilUtil";
import { useGroundNames } from "../utils/useGroundNames";
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- debug component, used by the commented out observers in the scene
import SunVirtualComponent from './SunVirtualComponent';
import StormComponent from './StormComponent';
import WindComponent from './WindComponent';
import { useWindLevels, WindUtil } from "../utils/WindUtil";
import { useCloudIndex } from "../utils/CloudUtil";
import CloudComponent from "./CloudComponent";
import { TSceneSelectKind } from "../utils/SceneSelectUtil";

export const ID_CANVAS = 'dashcanvas';


/**
 * the line of an element while it is drawn, in the color of everything being picked, it takes the look of its group once it is done
 */
const DRAWING_LINE: IRouteSymbol = { type: 'route', color: 0xe6c84a, opacity: 1, width: 4, dashed: true };

/**
 * observers of the sun virtual components, spread evenly over the surface on a fibonacci lattice: each takes about the same area, without crowding at the poles like a grid of latitudes and longitudes
 * the latitudes are spaced evenly in their sine (equal areas between them), the longitudes turn by the golden angle from one observer to the next
 */
const SUN_VIRTUAL_OBSERVER_COUNT = 180;
const GOLDEN_ANGLE_DEG = 180 * (3 - Math.sqrt(5));
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- used by the commented out sun virtual components in the scene
const SUN_VIRTUAL_OBSERVERS: { lat: number, lon: number }[] = Array.from({ length: SUN_VIRTUAL_OBSERVER_COUNT }, (_v, i) => ({
    lat: Math.asin(1 - 2 * (i + 0.5) / SUN_VIRTUAL_OBSERVER_COUNT) * 180 / Math.PI,
    lon: ((i * GOLDEN_ANGLE_DEG) % 360) - 180,
}));

/**
 * functional react component describing the entire scene
 *
 * @author deprojected
 * @since 11.12.2021
 */
function SceneComponent(props: ISceneProps) {

    const { controlsProps, style, instant, degS, frame, layers, flights, geoJsonLayers, groundLabels, greatCircles, triangles, buffers, sunPaths, rubberband, eclipses, symbology, scaleBar, tintKey, compassRose, creatures, onSelectElement, onClickMissed } = { ...props };

    // clicking an element on the globe selects it in the content panel (see SceneSelectUtil)
    const selectOf = (kind: TSceneSelectKind, id: string) => onSelectElement ? () => onSelectElement({ kind, id }) : undefined;


    // every item of a kind looks the same (see ISymbology), leader lines may take the color of their item's line
    const { flight: flightLook, label: labelLook, circle: circleLook, triangle: triangleLook, buffer: bufferLook, sunPath: sunPathLook, eclipse: eclipseLook } = symbology;
    // the names on the ground of all layers and the radii of the buffers, placed together so they do not overlap
    const groundNames = useGroundNames(geoJsonLayers, buffers, bufferLook.radiusText);
    const radiusLayer = useMemo(() => ({ fileName: 'the buffers', areaLabels: bufferLook.radiusText, opacity: 1, nightDim: false }), [bufferLook.radiusText]);
    const bufferLabelSymbols = useMemo(() => LabelSymbolUtil.resolve(bufferLook.label.symbols, bufferLook.route.color), [bufferLook.label.symbols, bufferLook.route.color]);
    const flightLabelSymbols = useMemo(() => LabelSymbolUtil.resolve(flightLook.label.symbols, flightLook.route.color), [flightLook.label.symbols, flightLook.route.color]);
    const circleLabelSymbols = useMemo(() => LabelSymbolUtil.resolve(circleLook.label.symbols, circleLook.route.color), [circleLook.label.symbols, circleLook.route.color]);
    const triangleLabelSymbols = useMemo(() => LabelSymbolUtil.resolve(triangleLook.label.symbols, triangleLook.route.color), [triangleLook.label.symbols, triangleLook.route.color]);
    // a corner shared by triangles is labelled once
    const triangleLabelled = useMemo(() => TriangleUtil.toLabelled(triangles ?? []), [triangles]);
    const sunPathLabelSymbols = useMemo(() => LabelSymbolUtil.resolve(sunPathLook.label.symbols, sunPathLook.route.color), [sunPathLook.label.symbols, sunPathLook.route.color]);
    const eclipseLabelSymbols = useMemo(() => LabelSymbolUtil.resolve(eclipseLook.label.symbols, eclipseLook.route.color), [eclipseLook.label.symbols, eclipseLook.route.color]);

    const [globeComplete, setGlobeComplete] = useState<boolean>(false);

    // the wind, where it was fetched locally, at every level shown (see WindUtil), the storms come with the main level
    const windLevels = useWindLevels();
    const windIndex = windLevels.find(WindUtil.isMain);
    // the levels shown where the wind was fetched around the instant
    const windRangesAll = useMemo(() => WindUtil.toAllRanges(windLevels), [windLevels]);
    const windShown = WindUtil.isShownAt(windRangesAll, instant);

    // the clouds, where they were fetched locally (see CloudUtil)
    const cloudIndex = useCloudIndex();

    // the geographic content is turned so the ecliptic is horizontal on the globe, upright on the flat disc (see EclipticTiltUtil)
    const tilt = useMemo(() => EclipticTiltUtil.toQuaternion(instant, degS, layers.rotation), [instant, degS, layers.rotation]);

    // what the ships and creatures make room for
    const tinted = toTintStrength(layers) > 0;
    const prints = useMemo(() => CreatureUtil.toPrints({ scaleBar, tintKey, compassRose }, symbology, tinted), [scaleBar, tintKey, compassRose, tinted, symbology.scaleBar, symbology.tintKey, symbology.compassRose]); // eslint-disable-line react-hooks/exhaustive-deps

    function onCreated(state: RootState): void {
        // state.gl.autoClearColor = false;
        // the gpu can drop the context (driver reset, too many tabs using webgl, low memory), the globe can not be restored without a reload
        state.gl.domElement.addEventListener('webglcontextlost', () => {
            NotificationUtil.error('the graphics context was lost (i.e. a graphics driver reset or low memory), please reload the page');
        });
    }

    const globeCompleteCallback = (canvas?: HTMLCanvasElement) => {
        setGlobeComplete(true);
        if (canvas) {
            document.body.appendChild(canvas);
        }
    };


    return (
        <>

            <Canvas
                style={style}
                onCreated={onCreated}
                onPointerMissed={onClickMissed}
                gl={{ antialias: true, preserveDrawingBuffer: true, stencil: true }}
                frameloop='demand'
                shadows={{ type: PCFShadowMap, enabled: true, autoUpdate: true }}
                camera={{ fov: 40, far: 1000 }}
            >

                <ambientLight intensity={0.00} />
                {/* even light from the viewer's side while day and night are off, in the scene's frame like the camera */}
                <ViewLightComponent on={!layers.dayNight} />

                {/* everything placed by geographic position lives in this frame, the view api converts rays and projections into it (see ControlsComponent) */}
                <group name={EclipticTiltUtil.GEO_FRAME_NAME} quaternion={tilt}>

                    {
                        globeComplete ? <SunCompoment instant={instant} degS={degS} shadowCasters={flights} rotating={layers.rotation} lit={layers.dayNight} /> : null
                    }

                    {/* the moon gives no light, it shows where the moon is (see GeoUtil.toMoonScenePosition) */}
                    {
                        globeComplete ? <MoonComponent instant={instant} degS={degS} lineVisible={layers.axis} /> : null
                    }

                    <GlobeComponent instant={instant} degS={degS} atmosphere={layers.atmosphere} dayNight={layers.dayNight} gloss={layers.gloss && !layers.dayNight} reliefHeight={layers.reliefHeight} reliefShading={layers.reliefShading} wash={layers.wash} washColor={layers.washColor} grain={layers.grain} tints={toTintStrength(layers)} waterlines={toWaterlineOpacity(layers)} waterlineColor={layers.waterlineColor} waterlinesHatched={layers.waterlinesHatched} fillLayers={geoJsonLayers} triangles={triangles} triangleFillOpacity={triangleLook.fillOpacity} triangleFillColor={triangleLook.fillColor ?? triangleLook.route.color} buffers={buffers} bufferFillOpacity={bufferLook.fillOpacity} bufferFillColor={bufferLook.fillColor ?? bufferLook.route.color} bufferFillFade={bufferLook.fillFade} bufferFillFeature={bufferLook.featureShown} completeCallback={globeCompleteCallback} />

                    {/* submarine cables, as geojson to upload as a layer (on the seafloor, dimmed by the water depth): https://services.arcgis.com/bDAhvQYMG4WL8O5o/arcgis/rest/services/Global_Submarine_Cable_Map/FeatureServer/1//query?where=1%3D1&objectIds=&geometry=&geometryType=esriGeometryEnvelope&inSR=&spatialRel=esriSpatialRelIntersects&resultType=none&distance=0.0&units=esriSRUnit_Meter&outDistance=&relationParam=&returnGeodetic=true&outFields=&returnGeometry=true&returnEnvelope=false&featureEncoding=esriDefault&multipatchOption=xyFootprint&maxAllowableOffset=&geometryPrecision=&outSR=4326&defaultSR=&datumTransformation=&applyVCSProjection=false&returnIdsOnly=false&returnUniqueIdsOnly=false&returnCountOnly=false&returnExtentOnly=false&returnQueryGeometry=false&returnDistinctValues=false&cacheHint=false&collation=&orderByFields=&groupByFieldsForStatistics=&returnAggIds=false&outStatistics=&having=&resultOffset=&resultRecordCount=&returnZ=false&returnM=false&returnTrueCurves=false&returnExceededLimitFeatures=true&returnExceededLimitGeometries=true&quantizationParameters=&sqlFormat=none&f=pgeojson&token= */}

                    {/* layers are hidden rather than unmounted, so their data is not reloaded when toggled back on */}
                    <group visible={layers.terminator}>
                        <TerminatorComponent instant={instant} degS={degS} opacity={0.1} offH={0.008} />
                    </group>

                    {/* data from "npm run fetch:wind", unmounted when off, a still for the instant, moving on from frame to frame while rendering or previewing keys */}
                    {
                        globeComplete && windShown ? windLevels.filter(index => WindUtil.toLevelLook(symbology.wind, index).shown).map(index => (
                            <WindComponent key={index.level} index={index} instant={instant} frame={frame} degS={degS} reliefHeight={layers.reliefHeight} wash={layers.wash} washColor={layers.washColor} style={WindUtil.toLevelLook(symbology.wind, index)} />
                        )) : null
                    }

                    {/* the storms come with the wind's images (see StormComponent), unmounted when off */}
                    {
                        globeComplete && layers.storms && windIndex && WindUtil.hasStorms(windIndex) ? <StormComponent index={windIndex} windLevels={windLevels} instant={instant} degS={degS} reliefHeight={layers.reliefHeight} /> : null
                    }

                    {/* data from "npm run fetch:clouds", hidden where there is no data for the instant */}
                    {
                        globeComplete && cloudIndex ? <CloudComponent index={cloudIndex} windLevels={windLevels} instant={instant} degS={degS} reliefHeight={layers.reliefHeight} dayNight={layers.dayNight} look={symbology.cloud} /> : null
                    }

                    {/* data from "npm run fetch:starlink" */}
                    {/* <StarlinkComponent instant={instant} degS={degS} heightScale={1} color={0xffffff} size={2} opacity={0.50} trailMinutes={10} trailSteps={8} trailOpacity={0.15} /> */}

                    {/* geojson layers of the content panel (points, lines, polygons, see GeoJsonLayerUtil.sortByKind), hidden rather than unmounted (see layers above), each with its own stencil value for its lines (see LineStencilUtil) */}
                    {/* the higher in the list, the later drawn, up to 240 layers stay within 0.024 of their render order */}
                    {
                        geoJsonLayers?.map((layer, index) => (
                            <group key={layer.id} visible={layer.visible}>
                                <GeoJsonLayerComponent layer={layer} names={groundNames.get(layer.id)} instant={instant} degS={degS} stencilRef={LineStencilUtil.geoJsonRef(index)} orderOffset={(geoJsonLayers.length - 1 - index) % 240 * 0.0001} reliefHeight={layers.reliefHeight} dayNight={layers.dayNight} />
                                <GroundNameComponent layer={layer} kind={GeoJsonLayerUtil.kindOf(layer)} names={groundNames.get(layer.id)} instant={instant} degS={degS} orderOffset={(geoJsonLayers.length - 1 - index) % 240 * 0.0001} reliefHeight={layers.reliefHeight} dayNight={layers.dayNight} />
                            </group>
                        ))
                    }

                    {/* the scale bar, the key of the tints and the compass rose, placed through the content panel, printed on the ground */}
                    {
                        globeComplete && scaleBar && symbology.scaleBar.shown ? <GroundPrintComponent kind={ScaleBarUtil} place={scaleBar} look={symbology.scaleBar} degS={degS} reliefHeight={layers.reliefHeight} /> : null
                    }
                    {
                        globeComplete && tintKey && symbology.tintKey.shown && toTintStrength(layers) > 0 ? <GroundPrintComponent kind={TintKeyUtil} place={tintKey} look={symbology.tintKey} degS={degS} reliefHeight={layers.reliefHeight} /> : null
                    }
                    {
                        globeComplete && compassRose && symbology.compassRose.shown ? <CompassRoseComponent place={compassRose} look={symbology.compassRose} degS={degS} reliefHeight={layers.reliefHeight} /> : null
                    }
                    {
                        globeComplete && symbology.hourDial.shown ? <HourDialComponent look={symbology.hourDial} instant={instant} degS={degS} reliefHeight={layers.reliefHeight} /> : null
                    }

                    {/* the mountains as small drawings, below all lines and names, unmounted when off */}
                    {
                        globeComplete && symbology.mountains.shown ? <MountainComponent look={symbology.mountains} instant={instant} frame={frame} degS={degS} reliefHeight={layers.reliefHeight} dayNight={layers.dayNight} /> : null
                    }

                    {/* ships and sea creatures on the oceans, unmounted when off */}
                    {
                        globeComplete && creatures && symbology.creatures.shown ? <CreatureComponent creatures={creatures} look={symbology.creatures} prints={prints} instant={instant} frame={frame} degS={degS} reliefHeight={layers.reliefHeight} dayNight={layers.dayNight} /> : null
                    }

                    {/* flights uploaded through the content panel */}
                    {
                        flights?.map((flight, index) => (
                            <group key={flight.id} visible={flight.visible !== false}>
                                <KmlComponent flight={flight} stencilRef={LineStencilUtil.flightRef(index)} degS={degS} opacity={flightLook.route.opacity} width={flightLook.route.width} dashed={flightLook.route.dashed} offH={FlightUtil.ROUTE_OFF_H} reliefHeight={layers.reliefHeight} color={flightLook.route.color} />
                                <FlightMarkerComponent flight={flight} color={flightLook.route.color} instant={instant} degS={degS} offH={FlightUtil.ROUTE_OFF_H} reliefHeight={layers.reliefHeight} size={0.03} onSelect={selectOf('flight', flight.id)} />
                                <FlightLabelComponent flight={flight} instant={instant} visible={flightLook.labelShown} length={flightLook.label.length} symbols={flightLabelSymbols} degS={degS} offH={FlightUtil.ROUTE_OFF_H} reliefHeight={layers.reliefHeight} onSelect={selectOf('flight', flight.id)} />
                            </group>
                        ))
                    }

                    {/* labels placed on the ground through the content panel */}
                    {
                        groundLabels?.map(label => <GroundLabelComponent key={label.id} label={label} symbols={labelLook.symbols} length={labelLook.length} degS={degS} reliefHeight={layers.reliefHeight} onSelect={selectOf('label', label.id)} />)
                    }

                    {/* great circles placed through the content panel */}
                    {
                        greatCircles?.map((circle, index) => <GreatCircleComponent key={circle.id} circle={circle} stencilRef={LineStencilUtil.circleRef(index)} routeSymbol={circleLook.route} labelSymbols={circleLabelSymbols} labelShown={circleLook.labelShown} labelLength={circleLook.label.length} degS={degS} reliefHeight={layers.reliefHeight} onSelect={selectOf('circle', circle.id)} />)
                    }

                    {/* triangles placed through the content panel */}
                    {
                        triangles?.map((triangle, index) => <TriangleComponent key={triangle.id} triangle={triangle} stencilRef={LineStencilUtil.triangleRef(index)} routeSymbol={triangleLook.route} index={index} labelled={triangleLabelled[index]} angleShown={triangleLook.angleShown} angleSize={triangleLook.angleSize} restShown={triangleLook.restShown} labelSymbols={triangleLabelSymbols} labelShown={triangleLook.labelShown} labelLength={triangleLook.label.length} degS={degS} reliefHeight={layers.reliefHeight} onSelect={selectOf('triangle', triangle.id)} />)
                    }

                    {/* geodetic buffers placed through the content panel, their outlines are only worked out while shown */}
                    {
                        buffers?.map((buffer, index) => buffer.visible && <BufferComponent key={buffer.id} buffer={buffer} stencilRef={LineStencilUtil.bufferRef(index)} routeSymbol={bufferLook.route} featureLine={bufferLook.featureShown ? bufferLook.featureLine : undefined} radiusNames={groundNames.get(BufferLabelUtil.NAMES_ID)} labelSymbols={bufferLabelSymbols} labelShown={bufferLook.labelShown} labelLength={bufferLook.label.length} degS={degS} reliefHeight={layers.reliefHeight} onSelect={selectOf('buffer', buffer.id)} />)
                    }
                    <GroundNameComponent layer={radiusLayer} kind="line" onWater lineRenderOrder={GreatCircleUtil.LINE_RENDER_ORDER} names={groundNames.get(BufferLabelUtil.NAMES_ID)} instant={instant} degS={degS} orderOffset={0} reliefHeight={layers.reliefHeight} dayNight={layers.dayNight} />

                    {/* the course of the sun over places picked through the content panel, only worked out while shown */}
                    {
                        sunPaths?.map((path, index) => path.visible && <SunPathComponent key={path.id} path={path} look={sunPathLook} labelSymbols={sunPathLabelSymbols} stencilRef={LineStencilUtil.sunPathRef(index)} instant={instant} degS={degS} reliefHeight={layers.reliefHeight} onSelect={selectOf('sunPath', path.id)} />)
                    }

                    {/* the lines to the mouse while a great circle, a triangle or a buffer is placed, or a line or polygon is drawn */}
                    {
                        rubberband ? <RubberbandComponent rubberband={rubberband} routeSymbol={rubberband.kind === 'drawing' ? DRAWING_LINE : rubberband.kind === 'circle' ? circleLook.route : rubberband.kind === 'buffer' ? bufferLook.route : triangleLook.route} degS={degS} reliefHeight={layers.reliefHeight} /> : null
                    }

                    {/* eclipses the style shows, their paths are built when they are first shown */}
                    {
                        eclipses?.map((eclipse, index) => eclipse.visible && <EclipsePathComponent key={eclipse.id} eclipse={eclipse} stencilRef={LineStencilUtil.eclipseRef(index)} routeSymbol={eclipseLook.route} labelSymbols={eclipseLabelSymbols} labelShown={eclipseLook.labelShown} labelLength={eclipseLook.label.length} labelPosition={eclipseLook.position} instant={instant} degS={degS} reliefHeight={layers.reliefHeight} onSelect={selectOf('eclipse', eclipse.id)} />)
                    }

                    <group visible={layers.axis}>
                        <AxisComponent instant={instant} degS={degS} />
                    </group>

                    {/* {
                        SUN_VIRTUAL_OBSERVERS.map(({ lat, lon }, index) => <SunVirtualComponent key={index} instant={instant} degS={degS} latGrad={lat} lonGrad={lon} />)
                    } */}

                    {/* debug: the sun's direction seen by an observer, in the geographic frame like the sun */}
                    {/* <SunVirtualComponent key={'svc'} instant={instant} degS={degS} latGrad={48.2} lonGrad={2.3} /> */}

                </group>

                {/* <KmlComponent url={'/kml/FlightAware_LAN810_YSSY_SCEL_20261004.kml'} degS={degS} opacity={0.25} offH={0.001} color={0xFFFFFF} /> */}

                {/* <Object3DComponent instant={instant} rotZ={0.1} degS={degS} offH={0.000} degLat={-40} degLon={54} url={'dragon.dae'} /> */}

                <ControlsComponent {...controlsProps} degS={degS} reliefHeight={layers.reliefHeight} fov={layers.fov} />

                {/* <axesHelper /> */}
                {/* <gridHelper /> */}
                {/* <Stats /> */}

            </Canvas>
        </>
    );

}

export default SceneComponent;

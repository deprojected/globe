import { Canvas, RootState } from '@react-three/fiber';
import { useRef, useState } from 'react';
import { PCFSoftShadowMap } from "three";
import ControlsComponent from "./ControlsComponent";
import GeoJsonComponent from './GeoJsonComponent';
import GlobeComponent from "./GlobeComponent";
import GraticuleComponent from './GraticuleComponent';
import SunCompoment from './SunCompoment';
import TerminatorComponent from './TerminatorComponent';
import { ISceneProps } from "./types/ISceneProps";
import KmlComponent from './KmlComponent';
import FlightMarkerComponent from './FlightMarkerComponent';
import FlightLabelComponent from './FlightLabelComponent';
import GroundLabelComponent from './GroundLabelComponent';
import { FlightUtil } from '../utils/FlightUtil';
import Object3DComponent from './Object3DComponent';
import StarlinkComponent from './StarlinkComponent';
import { NotificationUtil } from "../utils/NotificationUtil";
import { AssetUtil } from "../utils/AssetUtil";

export const ID_CANVAS = 'dashcanvas';

/**
 * functional react component describing the entire scene
 *
 * @author deprojected
 * @since 11.12.2021
 */
function SceneComponent(props: ISceneProps) {

    const { controlsProps, style, instant, degS, layers, flights, groundLabels } = { ...props };

    const [globeComplete, setGlobeComplete] = useState<boolean>(false);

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

    const lons: number[] = [];
    for (let lon = 180; lon > -180; lon -= 15) {
        lons.push(lon);
    }
    const lats: number[] = [];
    for (let lat = 90; lat > -90; lat -= 15) {
        lats.push(lat);
    }

    return (
        <>

            <Canvas
                style={style}
                onCreated={onCreated}
                gl={{ antialias: true, preserveDrawingBuffer: true, stencil: true }}
                frameloop='demand'
                shadows={{ type: PCFSoftShadowMap, enabled: true, autoUpdate: true }}
                camera={{ fov: 40, far: 1000 }}
            >

                <ambientLight intensity={0.00} />

                {
                    globeComplete ? <SunCompoment instant={instant} degS={degS} shadowCasters={flights} /> : null
                }

                <GlobeComponent instant={instant} degS={degS} atmosphere={layers.atmosphere} completeCallback={globeCompleteCallback} />

                {/* https://services.arcgis.com/bDAhvQYMG4WL8O5o/arcgis/rest/services/Global_Submarine_Cable_Map/FeatureServer/1//query?where=1%3D1&objectIds=&geometry=&geometryType=esriGeometryEnvelope&inSR=&spatialRel=esriSpatialRelIntersects&resultType=none&distance=0.0&units=esriSRUnit_Meter&outDistance=&relationParam=&returnGeodetic=true&outFields=&returnGeometry=true&returnEnvelope=false&featureEncoding=esriDefault&multipatchOption=xyFootprint&maxAllowableOffset=&geometryPrecision=&outSR=4326&defaultSR=&datumTransformation=&applyVCSProjection=false&returnIdsOnly=false&returnUniqueIdsOnly=false&returnCountOnly=false&returnExtentOnly=false&returnQueryGeometry=false&returnDistinctValues=false&cacheHint=false&collation=&orderByFields=&groupByFieldsForStatistics=&returnAggIds=false&outStatistics=&having=&resultOffset=&resultRecordCount=&returnZ=false&returnM=false&returnTrueCurves=false&returnExceededLimitFeatures=true&returnExceededLimitGeometries=true&quantizationParameters=&sqlFormat=none&f=pgeojson&token= */}
                {/* <GeoJsonComponent instant={instant} url={'/cable-geo-2.json'} degS={degS} opacity={1.00} offH={-0.000} color={0xaaaa00} /> */}
                {/* layers are hidden rather than unmounted, so their data is not reloaded when toggled back on */}
                <group visible={layers.borders}>
                    <GeoJsonComponent instant={instant} url={AssetUtil.url('images/custom.geo4.json')} degS={degS} opacity={0.33} offH={-0.0180} color={0xaaaaaa} />
                </group>

                {/* primary 15° and secondary 5° grid in one object, secondary at half brightness */}
                <group visible={layers.graticule}>
                    <GraticuleComponent instant={instant} degS={degS} opacity={0.15} offH={0.000} gridIncrPrimary={15} gridIncrSecondary={5} secondaryFactor={0.15} />
                </group>

                <group visible={layers.terminator}>
                    <TerminatorComponent instant={instant} degS={degS} opacity={0.1} offH={0.008} />
                </group>

                {/* data from "npm run fetch:starlink" */}
                {/* <StarlinkComponent instant={instant} degS={degS} heightScale={1} color={0xffffff} size={2} opacity={0.50} trailMinutes={10} trailSteps={8} trailOpacity={0.15} /> */}

                {/* flights uploaded through the features panel */}
                {
                    flights?.map(flight => (
                        <group key={flight.id}>
                            <KmlComponent flight={flight} degS={degS} opacity={FlightUtil.ROUTE_OPACITY} offH={FlightUtil.ROUTE_OFF_H} color={flight.color} />
                            <FlightMarkerComponent flight={flight} instant={instant} degS={degS} offH={FlightUtil.ROUTE_OFF_H} size={0.03} />
                            <FlightLabelComponent flight={flight} label={FlightUtil.labelOf(flight, flights)} degS={degS} offH={FlightUtil.ROUTE_OFF_H} />
                        </group>
                    ))
                }

                {/* labels placed on the ground through the features panel */}
                {
                    groundLabels?.map(label => <GroundLabelComponent key={label.id} label={label} degS={degS} />)
                }

                {/* <KmlComponent url={'/kml/FlightAware_LAN810_YSSY_SCEL_20261004.kml'} degS={degS} opacity={0.25} offH={0.001} color={0xFFFFFF} /> */}
                {/* <KmlComponent url={'/kml/FlightAware_DAL40_YSSY_KLAX_20261002.kml'} degS={degS} opacity={0.25} offH={0.001} color={0xFFFFFF} /> */}
                {/* <KmlComponent url={'/kml/FlightAware_LAN603_KLAX_SCEL_20261002.kml'} degS={degS} opacity={0.25} offH={0.001} color={0xFFFFFF} /> */}
                {/* <KmlComponent url={'/kml/FlightAware_QFA66_FAOR_YPPH_20261011.kml'} degS={degS} opacity={0.25} offH={0.001} color={0xFFFFFF} /> */}

                {/* <Object3DComponent instant={instant} rotZ={0.1} degS={degS} offH={0.000} degLat={-40} degLon={54} url={'dragon.dae'} />
                <Object3DComponent instant={instant} rotZ={-0.5} degS={degS} offH={0.000} degLat={-42} degLon={45} url={'dragon.dae'} /> */}

                {/* <Object3DComponent instant={instant} color={0xcccccc} rotZ={0} degS={degS} offH={0.000} degLat={90} degLon={0} url={'corner.dae'} />
                <Object3DComponent instant={instant} color={0xcccccc} rotZ={Math.PI / 2} degS={degS} offH={0.000} degLat={90} degLon={0} url={'corner.dae'} />
                <Object3DComponent instant={instant} color={0xcccccc} rotZ={Math.PI} degS={degS} offH={0.000} degLat={90} degLon={0} url={'corner_angels.dae'} />
                <Object3DComponent instant={instant} color={0xcccccc} rotZ={Math.PI * 3 / 2} degS={degS} offH={0.000} degLat={90} degLon={0} url={'corner.dae'} /> */}

                {/* {
                lons.map(lon => lats.map(lat => <SunVirtualComponent key={lat * 90 + lon} instant={instant} degS={degS} latGrad={lat} lonGrad={lon} />))
                } */}

                {/* <SunVirtualComponent key={'svc'} instant={instant} degS={degS} latGrad={48.2} lonGrad={16.3} /> */}

                <ControlsComponent {...controlsProps} />

                {/* <axesHelper /> */}
                {/* <gridHelper /> */}
                {/* <Stats /> */}

            </Canvas>
        </>
    );

}

export default SceneComponent;

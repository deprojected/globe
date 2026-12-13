import { invalidate } from "@react-three/fiber";
import { JSX, useEffect, useRef, useState } from "react";
import { BufferGeometry, Group, Vector3 } from "three";
import { IRasterData } from "../raster/IRasterData";
import { RasterUtil } from "../raster/RasterUtil";
import { GeoUtil } from "../utils/GeoUtil";
import { JsonLoader } from "../utils/JsonLoader";
import { ObjectUtil } from "../utils/ObjectUtil";
import { Line2, LineGeometry, LineMaterial } from 'three/examples/jsm/Addons.js';
import { IKmlProps } from "./types/IKmlProps";
import { LineString, Position } from "geojson";
import { KmlUtil } from "../utils/KmlUtil";
import { Line } from "@react-three/drei";
import { NotificationUtil } from "../utils/NotificationUtil";
import { LineStencilUtil } from "../utils/LineStencilUtil";

/**
 * functional react component describing a globe
 *
 * @author deprojected
 * @since 26.08.2023
 */
function KmlComponent(props: IKmlProps) {

    const { url, flight, opacity, degS, offH, color, stencilRef = LineStencilUtil.flightRef(0), width = 3, dashed = false } = props;
    const stencil = LineStencilUtil.toProps(stencilRef);

    const groupRef = useRef<Group>(null);

    const [kLine, setKLine] = useState<LineString>();
    const [lines, setLines] = useState<JSX.Element[]>([]);
    const [lineSegments, setLineSegments] = useState<JSX.Element[]>([]);

    const rebuildLines = (geometry: LineString) => {

        let _linePoints: Vector3[] = [];
        let _segmPoints: Vector3[] = [];

        const _lines: JSX.Element[] = [];
        const _lineSegments: JSX.Element[] = [];
        const lineWidth = width;
        // the track dashed, or solid with dashed gaps
        const trackDash = dashed ? { dashed: true, dashScale: 100, dashSize: 1 } : {};

        let sphereCapGeo = GeoUtil.toSphereCapGeo(degS, offH);
        let currPoint: Vector3;
        let lastCoord: Position;
        let currCoord: Position;
        for (let coordIndex = 0; coordIndex < geometry.coordinates.length; coordIndex++) {

            currCoord = geometry.coordinates[coordIndex];
            sphereCapGeo = GeoUtil.toSphereCapGeo(degS, offH + currCoord[2] * 0.000001);

            if (lastCoord) {

                const dX = currCoord[0] - lastCoord[0];
                const dY = currCoord[1] - lastCoord[1];
                const dL = Math.sqrt(dX ** 2 + dY ** 2);
                if (dL > 1) {

                    _lines.push(<Line
                        key={_lines.length}
                        points={_linePoints}
                        color={color}
                        opacity={opacity}
                        transparent={opacity < 1}
                        lineWidth={lineWidth}
                        {...trackDash}
                        {...stencil}
                    />);
                    _linePoints = []; // reset line points

                    const degLatLast = lastCoord[1] * GeoUtil.GRAD_TO_RAD;
                    const degLonLast = (-lastCoord[0]) * GeoUtil.GRAD_TO_RAD;
                    const yLast = Math.sin(degLatLast);
                    const zLast = Math.sin(degLonLast) * Math.cos(degLatLast);
                    const xLast = Math.cos(degLonLast) * Math.cos(degLatLast);

                    const degLatCurr = currCoord[1] * GeoUtil.GRAD_TO_RAD;
                    const degLonCurr = (-currCoord[0]) * GeoUtil.GRAD_TO_RAD;
                    const yCurr = Math.sin(degLatCurr);
                    const zCurr = Math.sin(degLonCurr) * Math.cos(degLatCurr);
                    const xCurr = Math.cos(degLonCurr) * Math.cos(degLatCurr);

                    const vLast = new Vector3(xLast, yLast, zLast);
                    const vCurr = new Vector3(xCurr, yCurr, zCurr);
                    const normalCurrLast = vLast.clone().cross(vCurr.clone()).normalize();

                    const angleCurrLast = vLast.angleTo(vCurr);

                    const segmentCount = Math.ceil(angleCurrLast / 0.01);
                    const segmentDelta = angleCurrLast / segmentCount;
                    console.log('angleCurrLast', angleCurrLast, segmentCount);

                    const toSphereCapPoint = (segmentIndex: number): Vector3 => {
                        const gPoint = vLast.clone().applyAxisAngle(normalCurrLast, segmentDelta * segmentIndex);
                        const degLon = -Math.atan2(gPoint.z, gPoint.x) * GeoUtil.RAD_TO_GRAD + 180;
                        const degLat = Math.asin(gPoint.y) * GeoUtil.RAD_TO_GRAD;
                        return GeoUtil.degToSphereCapPos(degLon, degLat, sphereCapGeo);
                    };

                    // TODO :: interpolate height
                    for (let i = 0; i <= segmentCount; i++) {
                        _linePoints.push(toSphereCapPoint(i));
                    }

                    _lines.push(<Line
                        key={_lines.length}
                        points={_linePoints}
                        color={color}
                        opacity={opacity}
                        transparent={opacity < 1}
                        lineWidth={lineWidth}
                        {...stencil}
                        dashed={true}
                        dashScale={100}
                        dashSize={1}
                    />);
                    _linePoints = []; // reset line points

                }
            }

            currPoint = GeoUtil.degToSphereCapPos(currCoord[0] - 180, currCoord[1], sphereCapGeo);
            _linePoints.push(currPoint);

            // if (coordIndex == 0 || coordIndex == geometry.coordinates.length - 1) {

            //     _segmPoints.push(currPoint);
            //     sphereCapGeo = GeoUtil.toSphereCapGeo(degS, offH + currCoord[2] * 0.000001 + 0.2);
            //     _segmPoints.push(GeoUtil.degToSphereCapPos(currCoord[0] - 180, currCoord[1], sphereCapGeo));

            // }

            lastCoord = currCoord;

        }


        const _bufferGeometry = new BufferGeometry().setFromPoints(_segmPoints);
        _lineSegments.push(<lineSegments receiveShadow={true} renderOrder={3} geometry={_bufferGeometry} key={ObjectUtil.createId()} frustumCulled={false}>
            <lineBasicMaterial color={color} transparent={true} opacity={opacity} depthTest={true} />
        </lineSegments>);

        _lines.push(<Line
                        key={_lines.length}
            points={_linePoints}
            color={color}
            opacity={opacity}
            transparent={opacity < 1}
            lineWidth={lineWidth}
            {...trackDash}
            {...stencil}
        />);

        setLines(_lines);
        setLineSegments(_lineSegments);


    }

    useEffect(() => {

        console.log('✨ building kml component (props)', props);

        // an already parsed flight (i.e. from a dropped file) or a kml to be loaded from url
        if (flight) {
            setKLine({ type: 'LineString', coordinates: flight.coordinates });
        } else if (url) {
            fetch(url)
                .then(response => response.text())
                .then(text => {
                    const parsed = KmlUtil.parseFlight(text, url, color);
                    setKLine({ type: 'LineString', coordinates: parsed.coordinates });
                })
                .catch(error => NotificationUtil.error(`could not load ${url}: ${NotificationUtil.toMessage(error)}`, error));
        }

        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {

        console.log('⚙ updating kml component (degS, offH, color, opacity)', degS, offH, color, opacity);

        if (kLine) {
            rebuildLines(kLine);
        }

        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [degS, offH, color, opacity, stencilRef, width, dashed]);

    useEffect(() => {

        console.log('⚙ updating kml component (kLine)', kLine);

        if (kLine) {
            rebuildLines(kLine);
        }

        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [kLine]);

    useEffect(() => {

        console.log('⚙ updating kml component (lines)', lines);

        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [lines]);

    return (
        <group frustumCulled={false}>
            <group ref={groupRef}>
                {lines}
            </group>

            {lineSegments}
        </group>
    );

}

export default KmlComponent
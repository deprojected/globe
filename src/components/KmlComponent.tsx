import { JSX, useEffect, useRef, useState } from "react";
import { BufferGeometry, Group, Vector3 } from "three";
import { FlightUtil } from "../utils/FlightUtil";
import { GeoUtil } from "../utils/GeoUtil";
import { ObjectUtil } from "../utils/ObjectUtil";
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

    const { url, flight, opacity, degS, offH, reliefHeight, color, stencilRef = LineStencilUtil.flightRef(0), width = 3, dashed = false } = props;
    const stencil = LineStencilUtil.toProps(stencilRef);

    const groupRef = useRef<Group>(null);

    const [kLine, setKLine] = useState<LineString>();
    const [lines, setLines] = useState<JSX.Element[]>([]);
    const [lineSegments, setLineSegments] = useState<JSX.Element[]>([]);

    const rebuildLines = (geometry: LineString) => {

        let _linePoints: Vector3[] = [];
        const _segmPoints: Vector3[] = [];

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
            sphereCapGeo = GeoUtil.toSphereCapGeo(degS, offH + FlightUtil.toAltitudeH(currCoord[2], reliefHeight));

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

                    // the gap along the great circle between the two points, at the height of the current one
                    const vLast = GeoUtil.toUnitVector(lastCoord[0], lastCoord[1]);
                    const vCurr = GeoUtil.toUnitVector(currCoord[0], currCoord[1]);
                    const normalCurrLast = vLast.clone().cross(vCurr).normalize();
                    const angleCurrLast = vLast.angleTo(vCurr);
                    const segmentCount = Math.ceil(angleCurrLast / 0.01);
                    const segmentDelta = angleCurrLast / segmentCount;

                    const toSphereCapPoint = (segmentIndex: number): Vector3 => {
                        const [lon, lat] = GeoUtil.toLonLat(vLast.clone().applyAxisAngle(normalCurrLast, segmentDelta * segmentIndex));
                        return GeoUtil.toCapPosition(lon, lat, sphereCapGeo);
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

            currPoint = GeoUtil.toCapPosition(currCoord[0], currCoord[1], sphereCapGeo);
            _linePoints.push(currPoint);

            // if (coordIndex == 0 || coordIndex == geometry.coordinates.length - 1) {

            //     _segmPoints.push(currPoint);
            //     sphereCapGeo = GeoUtil.toSphereCapGeo(degS, offH + currCoord[2] * 0.000001 + 0.2);
            //     _segmPoints.push(GeoUtil.toCapPosition(currCoord[0], currCoord[1], sphereCapGeo));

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
                    const parsed = KmlUtil.parseFlight(text, url);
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
    }, [degS, offH, reliefHeight, color, opacity, stencilRef, width, dashed]);

    useEffect(() => {

        console.log('⚙ updating kml component (kLine)', kLine);

        if (kLine) {
            rebuildLines(kLine);
        }

        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [kLine]);

    useEffect(() => {

        console.log('⚙ updating kml component (lines)', lines);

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
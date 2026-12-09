import { Line } from "@react-three/drei";
import { invalidate } from "@react-three/fiber";
import { useEffect, useState } from "react";
import { NotEqualStencilFunc, ReplaceStencilOp, Vector3 } from "three";
import { GeoUtil } from "../utils/GeoUtil";
import { ITerminatorProps } from "./types/ITerminatorProps";

/**
 * draw after the transparent globe meshes (land 1, water glint 2), otherwise semi-transparent lines blend with the empty background and end up dark (see GeoJsonLayerComponent)
 */
const RENDER_ORDER = 3;

/**
 * the twilight dashes along parallels on the night side, off for now: they interfere with other thin lines (i.e. a solar eclipse's lines), the code is kept to turn them on again
 */
const TWILIGHT_DASHES_VISIBLE = false;

/**
 * the ends of the twilights on the night side, where the sun stands this far below the horizon: civil (6°), nautical (12°) and astronomical twilight (18°), beyond which it is fully night
 * drawn dashed like the terminator, fainter the deeper they lie
 */
const TWILIGHT_LINES = [
    { depthDeg: 6, opacity: 0.35 },
    { depthDeg: 12, opacity: 0.25 },
    { depthDeg: 18, opacity: 0.15 },
];

/**
 * latitude spacing of the twilight dashes
 */
const OFF_LAT = 2.5;

/**
 * maximum longitude step when sampling a dash along its latitude
 * dash endpoints are computed analytically, so this only controls how closely the chord follows the arc (1° deviates ~0.004% of the radius)
 */
const INCR_LON = 1;

/**
 * stencil value marking pixels already covered by a twilight dash
 * the dashes are made of short segments whose quads overlap on screen at the joints, without a stencil test a transparent pixel gets blended several times
 * how often depends on the on-screen segment length, so the apparent opacity (yellow vs. grey) varied across the globe, worse with thin lines and low opacity
 * with the stencil test every pixel is blended exactly once per frame (requires stencil: true on the canvas)
 */
const STENCIL_REF = 1;

/**
 * functional react component rendering the terminator line, the ends of civil, nautical and astronomical twilight, and twilight dashes along parallels (off, see TWILIGHT_DASHES_VISIBLE)
 * all dashes are merged into one line object, the terminator is a second (dashed) line object
 */
function TerminatorComponent(props: ITerminatorProps) {

    const { instant, degS, offH } = props;

    const [pointsS, setPointsS] = useState<Vector3[]>([]);
    const [pointsT, setPointsT] = useState<Vector3[]>([]);
    const [pointsTwilight, setPointsTwilight] = useState<Vector3[][]>([]);

    const recalculateLineSegments = () => {

        const sphereCapGeo = GeoUtil.toSphereCapGeo(degS, offH);

        // terminator line, getTerminatorPoints returns segment pairs, every first point of a pair makes a polyline
        // a negative offset turns the circle into the night, so the sun stands that far below the horizon on it
        const toPolyline = (offT: number): Vector3[] => {
            const pairs: Vector3[] = GeoUtil.getTerminatorPoints(instant, degS, offT, offH).points;
            const polyline: Vector3[] = [];
            for (let i = 0; i < pairs.length; i += 2) {
                polyline.push(pairs[i]);
            }
            return polyline;
        };
        const _pointsT = toPolyline(0);
        setPointsTwilight(TWILIGHT_LINES.map(({ depthDeg }) => toPolyline(-depthDeg)));

        const { x: sunX, y: sunY, z: sunZ } = GeoUtil.getSunDirection(instant);

        const civilDawnThreshold = Math.sin(6 * GeoUtil.GRAD_TO_RAD);
        const nauticDawnThreshold = Math.sin(12 * GeoUtil.GRAD_TO_RAD);

        // sun direction projected onto the equatorial plane as amplitude and phase
        // with radLon = -degLon: x * sunX + z * sunZ = cosLat * sunR * cos(radLon - sunPhi)
        const sunR = Math.hypot(sunX, sunZ);
        const sunPhi = Math.atan2(sunZ, sunX);

        // twilight dashes, merged into segment pairs (start, end, start, end, ...), dashes stay unconnected because each segment only joins its own two points
        const _pointsS: Vector3[] = [];

        for (let degLat = -90; degLat <= 90; degLat += OFF_LAT) {

            // latitudes that collapse to a single point (north pole, south pole on a full sphere) would only produce zero-length segments
            if (Math.abs(GeoUtil.toDegLatS(degLat, sphereCapGeo)) >= 90 - 1e-9) {
                continue;
            }

            // every 5° civil twilight, every 10° nautical twilight, others only the night side
            const t = Math.round(degLat * 10) % (OFF_LAT * 20) === 0 ? Math.round(degLat * 10) % (OFF_LAT * 40) === 0 ? nauticDawnThreshold : civilDawnThreshold : 0;

            const radLat = -degLat * GeoUtil.GRAD_TO_RAD;
            const cosLat = Math.cos(radLat);
            const y = Math.sin(radLat);

            // a point is on the dash when its distance to the plane through the globe center facing the sun is below t
            // x * sunX + y * sunY + z * sunZ < t  <=>  amp * cos(radLon - sunPhi) < c
            const amp = cosLat * sunR;
            const c = t - y * sunY;

            let degLonMin: number;
            let degLonMax: number;
            if (c > amp) {
                // the entire latitude is on the dash side (includes amp ~ 0 with c > 0)
                degLonMin = 0;
                degLonMax = 360;
            } else if (c <= -amp) {
                // no part of the latitude is on the dash side
                continue;
            } else {
                // dash where |radLon - sunPhi| > radHalf (mod 2π), i.e. radLon in (sunPhi + radHalf, sunPhi + 2π - radHalf), mapped to degLon = -radLon
                const radHalf = Math.acos(c / amp);
                degLonMin = -(sunPhi + 2 * Math.PI - radHalf) * GeoUtil.RAD_TO_GRAD;
                degLonMax = -(sunPhi + radHalf) * GeoUtil.RAD_TO_GRAD;
            }

            // sample evenly, so both endpoints are exact and no step exceeds INCR_LON
            const steps = Math.max(1, Math.ceil((degLonMax - degLonMin) / INCR_LON));
            const incrLon = (degLonMax - degLonMin) / steps;
            let prevPoint = GeoUtil.degToSphereCapPos(degLonMin, degLat, sphereCapGeo);
            for (let i = 1; i <= steps; i++) {
                const currPoint = GeoUtil.degToSphereCapPos(degLonMin + i * incrLon, degLat, sphereCapGeo);
                _pointsS.push(prevPoint, currPoint);
                prevPoint = currPoint;
            }

        }

        setPointsS(_pointsS);
        setPointsT(_pointsT);

        invalidate();

    }

    // runs on mount as well, so no separate mount effect is needed
    useEffect(() => {

        console.debug('⚙ updating terminator component (instant, degS, offH)', instant, degS, offH);

        recalculateLineSegments();

        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [degS, offH, instant]);

    return (
        <group frustumCulled={false}>
            {
                TWILIGHT_DASHES_VISIBLE && pointsS.length > 1 ? <Line
                    renderOrder={RENDER_ORDER}
                    segments={true}
                    points={pointsS}
                    color={0xffff00}
                    transparent={true}
                    opacity={0.10}
                    lineWidth={1.0}
                    frustumCulled={false}
                    stencilWrite={true}
                    stencilRef={STENCIL_REF}
                    stencilFunc={NotEqualStencilFunc}
                    stencilZPass={ReplaceStencilOp}
                /> : null
            }
            {
                pointsTwilight.map((points, index) => points.length > 1 ? <Line
                    key={TWILIGHT_LINES[index].depthDeg}
                    renderOrder={RENDER_ORDER}
                    points={points}
                    color={0xffff00}
                    transparent={true}
                    opacity={TWILIGHT_LINES[index].opacity}
                    lineWidth={1}
                    dashed={true}
                    dashScale={100}
                    dashSize={2}
                    frustumCulled={false}
                /> : null)
            }
            {
                pointsT.length > 1 ? <Line
                    renderOrder={RENDER_ORDER}
                    points={pointsT}
                    color={0xffff00}
                    transparent={true}
                    opacity={0.50}
                    lineWidth={1}
                    dashed={true}
                    dashScale={100}
                    dashSize={2}
                    frustumCulled={false}
                /> : null
            }
        </group>
    );

}

export default TerminatorComponent

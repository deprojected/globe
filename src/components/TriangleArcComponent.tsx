import { Line } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import { Group, Vector3 } from "three";
import { GeoUtil } from "../utils/GeoUtil";
import { GreatCircleUtil } from "../utils/GreatCircleUtil";
import { LineStencilUtil } from "../utils/LineStencilUtil";
import { SceneSelectUtil } from "../utils/SceneSelectUtil";
import { TriangleStripUtil } from "../utils/TriangleStripUtil";
import { TriangleUtil } from "../utils/TriangleUtil";
import { useElevationRaster } from "../utils/useElevationRaster";
import LeaderLabelComponent from "./LeaderLabelComponent";
import { ILabelSymbols } from "./types/ILabelSymbol";
import { IRouteSymbol } from "./types/IRouteSymbol";
import { ITriangle } from "./types/ITriangle";

export interface ITriangleArcProps {
    /**
     * a strip of two triangles at least
     */
    triangle: ITriangle;
    /**
     * the symbol of the sides, the arc takes their color
     */
    routeSymbol: IRouteSymbol;
    /**
     * the symbols of the label and of the angle at the center, resolved
     */
    symbols: ILabelSymbols;
    stencilRef: number;
    degS: number;
    /**
     * share of the terrain's relief, see GeoUtil.toTerrainHeight
     */
    reliefHeight: number;
    onSelect?: () => void;
}

/**
 * width of the arc, by that of the sides
 */
const ARC_WIDTH_FACTOR = 2;
/**
 * length of the verticals above the ground, relative to the radius of the globe, like plumb lines
 * the one at the end of the arc carries the label
 */
const PLUMB_LENGTH = 0.107;
/**
 * distance from the center of the mark of the angle between the verticals, relative to the radius
 */
const ANGLE_RADIUS = 0.25;
/**
 * opacity of the verticals inside of the earth, seen through the ground
 */
const INSIDE_OPACITY = 0.75;
/**
 * the verticals are hidden once the ground at both ends faces away from the camera by more than this (sine of the angle), so they still show from the side, where the slice of the earth is seen best
 */
const HIDDEN_FACING = -0.35;
/**
 * over the ground and its lines, below the labels
 */
const INSIDE_RENDER_ORDER = 9;

/**
 * the arc of a strip of triangles, as in an arc measurement: the great circle from the middle of the first to the middle of the last triangle, labelled with both ways to the radius of the earth (see TriangleStripUtil.toSurvey)
 * and the verticals at its ends, down to the center of the earth, where the angle between them is marked: the arc divided by this angle is the radius
 * the verticals fade out towards the flat map (like the axis, see AxisComponent): on a flatter surface they meet elsewhere than the numbers tell
 *
 * @author deprojected
 * @since 19.12.2026
 */
function TriangleArcComponent(props: ITriangleArcProps) {

    const { triangle, routeSymbol, symbols, stencilRef, degS, reliefHeight, onSelect } = props;
    const { visible, verticalsShown } = triangle;
    const selectHandlers = useMemo(() => SceneSelectUtil.toHandlers(onSelect), [onSelect]);
    const stencil = LineStencilUtil.toProps(stencilRef);
    const rasterData = useElevationRaster();

    const survey = useMemo(() => TriangleStripUtil.toStripSurvey(triangle), [triangle]);
    const { arc } = survey;

    const runs = useMemo(
        () => arc ? GreatCircleUtil.toPath(arc.from, arc.to).arc.map(run => GreatCircleUtil.toScenePoints(run, degS, rasterData, reliefHeight)) : [],
        [arc, degS, rasterData, reliefHeight],
    );

    const text = useMemo(() => {
        if (!arc) {
            return '';
        }
        // true as written, a degree is π / 180
        return [
            `R = ${TriangleUtil.formatKm(arc.lengthKm)} / ${TriangleUtil.formatDegrees(arc.verticalsDeg)} = ${TriangleUtil.formatKm(arc.radiusKm)}`,
            `R = √(${TriangleUtil.formatArea(survey.areaKm2)} / ${TriangleUtil.formatDegrees(survey.excess)}) = ${TriangleUtil.formatKm(survey.radiusKm)}`,
        ].join('\n');
    }, [arc, survey]);

    // the parts of the verticals above the ground
    const plumbs = useMemo(() => {
        if (!arc) {
            return undefined;
        }
        const globeRadius = GeoUtil.toSphereCapGeo(180, 0).radius;
        const { radius } = GeoUtil.toSphereCapGeo(degS, 0);
        const [from, to] = [arc.from, arc.to].map(({ lon, lat }) => {
            const [ground] = GreatCircleUtil.toScenePoints([[lon, lat]], degS, rasterData, reliefHeight);
            const up = GeoUtil.degToSphereCapNrm(lon - 180, lat, GeoUtil.toSphereCapGeo(degS, 0)).normalize();
            return { ground, up, top: ground.clone().addScaledVector(up, globeRadius * PLUMB_LENGTH) };
        });
        // the top is seen from beyond the horizon of the ground, as far as the curvature lets it
        const horizonDip = Math.sqrt(Math.max(0, 1 - (radius / (radius + globeRadius * PLUMB_LENGTH)) ** 2));
        return { from, to, horizonDip };
    }, [arc, degS, rasterData, reliefHeight]);

    const globeShare = GeoUtil.toGlobeShare(degS);
    const verticals = useMemo(() => {
        if (!plumbs || globeShare <= 0) {
            return undefined;
        }
        const cap = GeoUtil.toSphereCapGeo(degS, 0);
        const center = new Vector3(0, cap.center, 0);
        const ends = [plumbs.from, plumbs.to];
        const [a, b] = ends.map(({ up }) => up);
        const angle = a.angleTo(b);
        const across = b.clone().addScaledVector(a, -a.dot(b)).normalize();
        const toMark = (turn: number) => center.clone().addScaledVector(a, Math.cos(turn) * cap.radius * ANGLE_RADIUS).addScaledVector(across, Math.sin(turn) * cap.radius * ANGLE_RADIUS);
        return {
            ends,
            inside: [ends[0].ground, center, ends[1].ground],
            mark: Array.from({ length: 33 }, (_, i) => toMark(angle * i / 32)),
            middle: toMark(angle / 2),
            center,
        };
    }, [plumbs, globeShare, degS]);
    // the vertical is the leader line of the label
    const labelLeader = useMemo(() => ({ ...symbols.leader, dotSize: 0 }), [symbols.leader]);
    const angleSymbols = useMemo<ILabelSymbols>(() => ({ ...symbols, text: { ...symbols.text, opacity: symbols.text.opacity * globeShare, haloOpacity: symbols.text.haloOpacity * globeShare } }), [symbols, globeShare]);

    // the verticals are seen through the ground, but not from the other side of the earth
    const groupRef = useRef<Group>(null);
    const cameraPosition = useMemo(() => new Vector3(), []);
    const toCamera = useMemo(() => new Vector3(), []);
    useFrame(({ camera }) => {
        const group = groupRef.current;
        if (!group || !verticals) {
            return;
        }
        group.updateWorldMatrix(true, false);
        group.worldToLocal(cameraPosition.copy(camera.position));
        group.visible = visible && verticals.ends.some(({ ground, up }) => toCamera.copy(cameraPosition).sub(ground).normalize().dot(up) > HIDDEN_FACING);
    });

    const { color, opacity, width } = routeSymbol;
    return (
        <group frustumCulled={false}>
            <group visible={visible}>
                {runs.map((points, i) => (
                    <Line key={`arc-${i}`} points={points} color={color} opacity={opacity} transparent={true} lineWidth={width * ARC_WIDTH_FACTOR} renderOrder={GreatCircleUtil.LINE_RENDER_ORDER} {...stencil} {...selectHandlers} />
                ))}
            </group>
            {plumbs ? (
                <>
                    <group visible={visible}>
                        <Line points={[plumbs.to.ground, plumbs.to.top]} color={color} opacity={opacity} transparent={true} lineWidth={width} renderOrder={GreatCircleUtil.LINE_RENDER_ORDER} />
                    </group>
                    <LeaderLabelComponent
                        anchor={plumbs.to.top}
                        up={plumbs.to.up}
                        text={text}
                        textSymbol={symbols.text}
                        leaderSymbol={labelLeader}
                        visible={visible}
                        length={0}
                        onSelect={onSelect}
                        horizonDip={plumbs.horizonDip}
                    />
                </>
            ) : null}
            {verticals && arc && verticalsShown ? (
                <group ref={groupRef} visible={visible}>
                    <Line points={[verticals.ends[0].ground, verticals.ends[0].top]} color={color} opacity={opacity * globeShare} transparent={true} lineWidth={width} renderOrder={GreatCircleUtil.LINE_RENDER_ORDER} />
                    <Line points={verticals.inside} color={color} opacity={INSIDE_OPACITY * globeShare} transparent={true} lineWidth={Math.max(1, width * 0.75)} dashed={true} dashSize={0.03} gapSize={0.02} depthTest={false} depthWrite={false} renderOrder={INSIDE_RENDER_ORDER} />
                    <Line points={verticals.mark} color={color} opacity={INSIDE_OPACITY * globeShare} transparent={true} lineWidth={Math.max(1, width * 0.75)} depthTest={false} depthWrite={false} renderOrder={INSIDE_RENDER_ORDER} />
                    <LeaderLabelComponent
                        anchor={verticals.middle}
                        text={TriangleUtil.formatExcess(arc.verticalsDeg)}
                        textSymbol={angleSymbols.text}
                        leaderSymbol={angleSymbols.leader}
                        visible={visible}
                        length={0}
                        centered={true}
                        clearOf={verticals.center}
                        beyond={true}
                    />
                </group>
            ) : null}
        </group>
    );

}

export default TriangleArcComponent;

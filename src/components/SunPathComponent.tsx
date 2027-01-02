import { Line } from "@react-three/drei";
import { invalidate } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import { BufferGeometry, DoubleSide, Float32BufferAttribute, Vector3 } from "three";
import { GreatCircleUtil } from "../utils/GreatCircleUtil";
import { LineStencilUtil } from "../utils/LineStencilUtil";
import { SceneSelectUtil } from "../utils/SceneSelectUtil";
import { ISunMark, SunPathUtil } from "../utils/SunPathUtil";
import { useElevationRaster } from "../utils/useElevationRaster";
import LeaderLabelComponent from "./LeaderLabelComponent";
import { ILabelSymbols } from "./types/ILabelSymbol";
import { ISunPath } from "./types/ISunPath";
import { ISunPathLook } from "./types/ISymbology";

export interface ISunPathProps {
    path: ISunPath;
    look: ISunPathLook;
    /**
     * the symbols of the label with the name, resolved (see LabelSymbolUtil.resolve)
     */
    labelSymbols: ILabelSymbols;
    /**
     * stencil value of the lines, so they are blended once per pixel (see LineStencilUtil)
     */
    stencilRef: number;
    instant: number;
    degS: number;
    /**
     * share of the terrain's relief, see GeoUtil.toTerrainHeight
     */
    reliefHeight: number;
    /**
     * called on a click on it, which selects it in the content panel (see SceneSelectUtil), none while nothing can be selected
     */
    onSelect?: () => void;
}

/**
 * longest step along the lines to sunrise and sunset and across the fill, in units of the scene, about the terrain grid (0.5 degrees)
 */
const STEP = 0.008;
/**
 * the fill just below the lines, above the prints on the ground, and a little lower than the lines
 */
const FILL_RENDER_ORDER = GreatCircleUtil.LINE_RENDER_ORDER - 0.005;
const FILL_LIFT = -0.0002;
/**
 * diameter of the dot for the sun, by the width of the line to it, in output pixels
 */
const SUN_DOT_FACTOR = 4;
const SUN_DOT_MIN = 9;

/**
 * the course of the sun over a place: its arc over the sky there from sunrise to sunset, a straight line along the horizon to each of them with the daylight side filled between, and, while the sun is up, a straight line in the direction it is seen in, to a dot on the arc
 * while the sun is down all of it is fainter
 * the directions are true at the place, at every curvature; azimuths, altitudes and times are written at the ends of the lines and at the highest place of the arc
 *
 * @author deprojected
 * @since 02.01.2027
 */
function SunPathComponent(props: ISunPathProps) {

    const { path, look, labelSymbols, stencilRef, instant, degS, reliefHeight, onSelect } = props;
    const { text, lon, lat } = path;
    const { route, labelShown, km, angleShown, timeShown, numberSize, fillOpacity, fillColor } = look;
    const selectHandlers = useMemo(() => SceneSelectUtil.toHandlers(onSelect), [onSelect]);
    const dash = route.dashed ? { dashed: true, dashScale: 100, dashSize: 1 } : {};
    const stencil = LineStencilUtil.toProps(stencilRef);
    const radius = SunPathUtil.toSceneRadius(km);

    const rasterData = useElevationRaster();

    // the same object for all instants of the day
    const day = SunPathUtil.toDay(instant, lon, lat);
    const frame = useMemo(() => SunPathUtil.toFrame(lon, lat, degS, rasterData, reliefHeight), [lon, lat, degS, rasterData, reliefHeight]);

    const { arc, rays } = useMemo(() => {
        const steps = Math.ceil(radius / STEP);
        const toRay = (mark: ISunMark) => Array.from({ length: steps + 1 }, (_v, i) => SunPathUtil.toHorizonPosition(frame, mark.azimuth, radius * i / steps, rasterData, reliefHeight));
        // the arc meets the ends of the lines also where these are lifted onto the ground
        const toEnd = (mark: ISunMark | undefined) => {
            const end = mark && SunPathUtil.toHorizonPosition(frame, mark.azimuth, radius, rasterData, reliefHeight);
            return end && end.distanceTo(SunPathUtil.toArcPosition(frame, mark, radius)) > 1e-5 ? [end] : [];
        };
        return {
            arc: [...toEnd(day.rise), ...day.arc.map(mark => SunPathUtil.toArcPosition(frame, mark, radius)), ...toEnd(day.set)],
            rays: [day.rise, day.set].filter((mark): mark is ISunMark => !!mark).map(toRay),
        };
    }, [day, frame, radius, rasterData, reliefHeight]);

    const filled = fillOpacity > 0;
    const fill = useMemo(() => {
        const sweep = filled ? SunPathUtil.toSweep(day) : [];
        if (sweep.length === 0) {
            return undefined;
        }
        const rings = Math.ceil(radius / STEP);
        const positions: number[] = [];
        const indices: number[] = [];
        sweep.forEach((azimuth, i) => {
            for (let j = 0; j <= rings; j++) {
                SunPathUtil.toHorizonPosition(frame, azimuth, radius * j / rings, rasterData, reliefHeight, FILL_LIFT).toArray(positions, positions.length);
                if (i > 0 && j > 0) {
                    const index = i * (rings + 1) + j;
                    const before = index - rings - 1;
                    indices.push(before - 1, before, index, before - 1, index, index - 1);
                }
            }
        });
        const geometry = new BufferGeometry();
        geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
        geometry.setIndex(indices);
        return geometry;
    }, [filled, day, frame, radius, rasterData, reliefHeight]);
    useEffect(() => {
        invalidate();
        return () => fill?.dispose();
    }, [fill]);

    const mark = useMemo(() => SunPathUtil.toMark(instant, lon, lat), [instant, lon, lat]);
    const sun = useMemo(() => {
        return SunPathUtil.isUp(mark) ? { mark, position: SunPathUtil.toArcPosition(frame, mark, radius) } : undefined;
    }, [mark, frame, radius]);
    // all of it fainter at night
    const share = SunPathUtil.toDayShare(mark.altitude);

    const numberSymbols = useMemo<ILabelSymbols>(() => ({
        text: { ...labelSymbols.text, size: numberSize },
        leader: { ...labelSymbols.leader, color: route.color, opacity: 1, dotSize: Math.max(SUN_DOT_MIN, route.width * SUN_DOT_FACTOR) },
    }), [labelSymbols, numberSize, route.color, route.width]);

    /**
     * the numbers, each beyond its place as seen from the middle; those of the day make room for the sun's
     */
    const numbers = useMemo(() => {
        const toNumber = (key: string, mark: ISunMark, position: Vector3, angles: string[], time: string) => ({
            key, position, ...SunPathUtil.toLabelHorizon(frame, position),
            text: [...(angleShown ? angles : []), ...(timeShown ? [time] : [])].join('\n'),
            mark,
        });
        const toAzimuth = (mark: ISunMark) => `az ${SunPathUtil.formatAngle(mark.azimuth)}`;
        const toAltitude = (mark: ISunMark) => `alt ${SunPathUtil.formatAngle(mark.altitude)}`;
        const ofDay = day.arc.length === 0 ? [] : [
            ...([['rise', day.rise], ['set', day.set]] as const).flatMap(([key, mark]) => mark ? [toNumber(key, mark, SunPathUtil.toHorizonPosition(frame, mark.azimuth, radius, rasterData, reliefHeight), [toAzimuth(mark)], SunPathUtil.formatTime(mark.instant))] : []),
            toNumber('highest', day.highest, SunPathUtil.toArcPosition(frame, day.highest, radius), [toAltitude(day.highest)], SunPathUtil.formatTime(day.highest.instant)),
        ];
        return [
            ...ofDay.filter(({ mark }) => !sun || SunPathUtil.toAngle(mark, sun.mark) > SunPathUtil.CLEAR_DEG),
            ...(sun ? [toNumber('sun', sun.mark, sun.position, [toAzimuth(sun.mark), toAltitude(sun.mark)], SunPathUtil.formatTime(sun.mark.instant))] : []),
        ].filter(number => number.text.length > 0);
    }, [day, sun, frame, radius, angleShown, timeShown, rasterData, reliefHeight]);

    const sunHorizon = useMemo(() => sun && SunPathUtil.toLabelHorizon(frame, sun.position), [sun, frame]);

    // the name on the side away from the arc, clear of the lines and the numbers
    const name = useMemo(() => ({
        sunward: SunPathUtil.toHorizonPosition(frame, day.highest.azimuth, radius, rasterData, reliefHeight),
        text: [text.trim(), ...(timeShown || day.arc.length === 0 ? [SunPathUtil.formatLength(day)] : [])].filter(line => line.length > 0).join('\n'),
    }), [text, timeShown, day, frame, radius, rasterData, reliefHeight]);

    const line = { color: route.color, opacity: route.opacity * share, transparent: true, lineWidth: route.width, renderOrder: GreatCircleUtil.LINE_RENDER_ORDER, ...stencil, ...selectHandlers };

    return (
        <group frustumCulled={false}>
            {fill ? (
                <mesh geometry={fill} renderOrder={FILL_RENDER_ORDER} frustumCulled={false}>
                    <meshBasicMaterial color={fillColor ?? route.color} opacity={fillOpacity * share} transparent={true} depthWrite={false} side={DoubleSide} toneMapped={false} />
                </mesh>
            ) : null}
            {arc.length > 1 ? <Line points={arc} {...line} {...dash} /> : null}
            {rays.map((points, i) => <Line key={`ray-${i}`} points={points} {...line} {...dash} />)}
            {sun && sunHorizon ? (
                <>
                    <Line points={[frame.origin, sun.position]} {...line} />
                    {/* the sun itself, a dot without a text */}
                    <LeaderLabelComponent opacity={share} anchor={sun.position} up={sunHorizon.up} horizonDip={sunHorizon.horizonDip} text="" textSymbol={numberSymbols.text} leaderSymbol={numberSymbols.leader} visible={true} length={0} onSelect={onSelect} />
                </>
            ) : null}
            {numbers.map(({ key, position, up, horizonDip, text }) => (
                <LeaderLabelComponent opacity={share} key={key} anchor={position} up={up} horizonDip={horizonDip} text={text} textSymbol={numberSymbols.text} leaderSymbol={numberSymbols.leader} visible={true} length={0} centered={true} clearOf={frame.origin} beyond={true} onSelect={onSelect} />
            ))}
            {/* the dot at the place, and its name */}
            <LeaderLabelComponent opacity={share} anchor={frame.origin} up={frame.up} text="" textSymbol={labelSymbols.text} leaderSymbol={labelSymbols.leader} visible={true} length={0} onSelect={onSelect} />
            <LeaderLabelComponent opacity={share} anchor={frame.origin} up={frame.up} text={name.text} textSymbol={labelSymbols.text} leaderSymbol={labelSymbols.leader} visible={labelShown && name.text.length > 0} length={0} centered={true} clearOf={name.sunward} beyond={true} fadeClose={false} onSelect={onSelect} />
        </group>
    );

}

export default SunPathComponent;

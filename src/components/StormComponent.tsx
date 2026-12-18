import { useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import { CustomBlending, OneFactor, OneMinusSrcAlphaFactor, ShaderMaterial } from "three";
import { applyMoveUniforms, createMoveUniforms, IMoveWind, MOVE_PARS, TMoveUniforms, useMoveWind } from "../utils/useMoveWind";
import { createWindUniforms, useWindPair, WIND_PARS } from "../utils/useWindPair";
import { IWindIndex, WindUtil } from "../utils/WindUtil";
import SphereCapComponent from "./SphereCapComponent";

export interface IStormProps {
    index: IWindIndex;
    /**
     * the levels of the wind fetched (see WindUtil.loadLevels), the storms move with MOVE_LEVEL, else with the main level they come with
     */
    windLevels: IWindIndex[];
    instant: number;
    degS: number;
    /**
     * share of the terrain's relief, the shell keeps above it (see WindUtil.toOffHAt)
     */
    reliefHeight: number;
}

/**
 * the altitude of the shell in meters, just above the highest peak and below the wind at cruising levels, so the storms lie under the flight routes
 */
const ALTITUDE = WindUtil.STORM_ALTITUDE;
/**
 * the level of the wind (hPa) the storms move with between the steps: thunderstorm cells move with the mid troposphere (the steering flow, about 500 to 700 hPa), not with the jet
 */
const MOVE_LEVEL = 500;
/**
 * render order of the shell: after the wind below it and before the wind above it (see WindComponent), after the ground, its lines and names
 */
const RENDER_ORDER = 5.4;
/**
 * the reflectivity (dBZ) the storms fade in over, a soft edge from 25 dBZ to fully shown at 35 dBZ: moderate to heavy rain, showers and thunderstorms, not the light rain and snow of fronts (the images hold all of it, see scripts/fetch-wind.js)
 */
const DBZ_FROM = 25;
const DBZ_SHOWN = 35;
/**
 * opacity at the threshold and of the strongest cells
 */
const OPACITY_LIGHT = 0.5;
const OPACITY_STRONG = 0.9;

/**
 * the colors of radar maps by reflectivity (dBZ), from the threshold: green for rain and showers, yellow, orange and red for thunderstorms, magenta for the strongest cells (hail)
 * each band blends into the next over a few dBZ
 */
const BANDS: [number, number][] = [
    [30, 0x2e8f3a],
    [40, 0xf2d43a],
    [45, 0xf08a24],
    [50, 0xdc2a26],
    [55, 0xa3121e],
    [60, 0xd040d0],
];

const toVec3 = (color: number) => `vec3( ${(((color >> 16) & 0xff) / 255).toFixed(3)}, ${(((color >> 8) & 0xff) / 255).toFixed(3)}, ${((color & 0xff) / 255).toFixed(3)} )`;

const VERTEX = /* glsl */`
varying vec2 vUv;
void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}
`;

const FRAGMENT = /* glsl */`
varying vec2 vUv;
${WIND_PARS}
${MOVE_PARS}
vec3 radarColor( float dbz ) {
    vec3 color = ${toVec3(BANDS[0][1])};
${BANDS.slice(1).map(([dbz, color]) => `    color = mix( color, ${toVec3(color)}, smoothstep( ${(dbz - 1.5).toFixed(1)}, ${(dbz + 1.5).toFixed(1)}, dbz ) );`).join('\n')}
    return color;
}
void main() {
    // the shell's uvs are equirectangular, lon -180 at the left, lat -90 at the bottom (see SphereCapUtil.createUvs)
    vec2 lonLat = vec2( vUv.x * 360.0 - 180.0, vUv.y * 180.0 - 90.0 );
    // both images read where the air here was and will be, so the cells move with the wind rather than fade (see MOVE_PARS)
    vec4 moved = movedLonLats( lonLat );
    float dbz = mix( texture2D( uWindA, toStepUv( moved.xy, uWindSize ) ).b, texture2D( uWindB, toStepUv( moved.zw, uWindSize ) ).b, uMix ) * 255.0 / uRefcScale;
    float alpha = smoothstep( ${DBZ_FROM.toFixed(1)}, ${DBZ_SHOWN.toFixed(1)}, dbz ) * mix( ${OPACITY_LIGHT.toFixed(2)}, ${OPACITY_STRONG.toFixed(2)}, smoothstep( ${DBZ_SHOWN.toFixed(1)}, 50.0, dbz ) );
    if ( alpha <= 0.0 ) {
        discard;
    }
    gl_FragColor = vec4( radarColor( dbz ) * alpha, alpha );
}
`;

/**
 * storms as on a radar map, from the composite reflectivity GFS simulates (see scripts/fetch-wind.js), it comes with the wind images (blue), so it has their times
 * between the steps the cells move with the wind at MOVE_LEVEL and blend (see MOVE_PARS), cells forming or dying still fade
 * a shell just above the highest peak, below the wind and the flight routes
 */
function StormComponent(props: IStormProps) {

    const { index, windLevels, instant, degS, reliefHeight } = props;

    const { invalidate } = useThree();

    const span = useMemo(() => WindUtil.toSpan(index, instant), [index, instant]);
    const pair = useWindPair(index, span);
    // the storms' own images hold the main level's wind, they move with it where the level of MOVE_LEVEL is missing
    const moveLevel = useMoveWind(windLevels, MOVE_LEVEL, instant);
    const moveWind = useMemo<IMoveWind>(() => moveLevel.pair ? moveLevel : { index, pair: span ? pair : undefined }, [moveLevel, index, span, pair]);

    const material = useMemo(() => new ShaderMaterial({
        uniforms: { ...createWindUniforms(index), ...createMoveUniforms() },
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        transparent: true,
        // premultiplied
        blending: CustomBlending,
        blendSrc: OneFactor,
        blendDst: OneMinusSrcAlphaFactor,
        depthTest: true,
        depthWrite: false,
        toneMapped: false,
    }), [index]);

    useEffect(() => () => material.dispose(), [material]);

    useEffect(() => {
        material.uniforms.uWindA.value = pair?.a ?? null;
        material.uniforms.uWindB.value = pair?.b ?? null;
        // relative to the pair loaded, which may still be the previous one
        material.uniforms.uMix.value = pair ? WindUtil.toMix(instant, pair.timeA, pair.timeB) : 0;
        applyMoveUniforms(material.uniforms as TMoveUniforms, moveWind, pair, instant);
        invalidate();
    }, [material, pair, moveWind, instant, invalidate]);

    return (
        <mesh visible={!!span && !!pair} material={material} renderOrder={RENDER_ORDER} castShadow={false} receiveShadow={false} frustumCulled={false}>
            <SphereCapComponent degS={degS} segW={360} segH={180} offH={WindUtil.toOffHAt(ALTITUDE, reliefHeight)} latA={90} latB={-90} />
        </mesh>
    );

}

export default StormComponent;

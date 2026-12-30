import { useThree } from "@react-three/fiber";
import { useEffect, useMemo, useState } from "react";
import { ClampToEdgeWrapping, CustomBlending, DataTexture, LinearFilter, OneFactor, OneMinusSrcAlphaFactor, RedFormat, RepeatWrapping, ShaderMaterial, Texture } from "three";
import { DeviceUtil } from "../utils/DeviceUtil";
import { ElevationUtil } from "../utils/ElevationUtil";
import { applyMoveUniforms, createMoveUniforms, IMoveWind, MOVE_PARS, useMoveWind } from "../utils/useMoveWind";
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
     * share of the terrain's relief, the shells keep above it (see WindUtil.toOffHAt)
     */
    reliefHeight: number;
}

/**
 * the storms are a stack of shells, the stronger the reflectivity the higher it reaches, so cells stand as towers; each shell reads the images for every pixel, so there are fewer on phones and tablets
 */
const SHELL_COUNT = DeviceUtil.isTouch() ? 3 : 12;
/**
 * the altitude of the lowest and the highest shell in meters, the highest just above the highest peak and below the wind at cruising levels, so the storms lie under the flight routes
 */
const ALTITUDE_LOW = 2000;
const ALTITUDE_HIGH = WindUtil.STORM_ALTITUDE;
const ALTITUDE_STEP = (ALTITUDE_HIGH - ALTITUDE_LOW) / (SHELL_COUNT - 1);
const ALTITUDES = Array.from({ length: SHELL_COUNT }, (_, i) => ALTITUDE_LOW + i * ALTITUDE_STEP);
/**
 * how much darker the lowest shell of a tall cell is than its top
 */
const SHADE_LOW = 0.6;
/**
 * the grid of the highest ground (one cell per degree), the stack starts above it: shells below the ground are hidden by it, light storms over high mountains would be missing
 */
const GROUND_W = 360;
const GROUND_H = 180;
const GROUND_MARGIN = 200;
/**
 * the level of the wind (hPa) the storms move with between the steps: thunderstorm cells move with the mid troposphere (the steering flow, about 500 to 700 hPa), not with the jet
 */
const MOVE_LEVEL = 500;
/**
 * render order of the lowest shell, the ones above follow in steps, all of them before the high clouds (see CloudUtil.LAYERS): after the wind below it and before the wind above it (see WindComponent), after the ground, its lines and names
 */
const RENDER_ORDER = 5.4;
const RENDER_ORDER_STEP = 0.004;
/**
 * the reflectivity (dBZ) the storms fade in over, a soft edge from 25 dBZ to fully shown at 35 dBZ: moderate to heavy rain, showers and thunderstorms, not the light rain and snow of fronts (the images hold all of it, see scripts/fetch-wind.js)
 */
const DBZ_FROM = 25;
const DBZ_SHOWN = 35;
/**
 * the reflectivity (dBZ) that reaches the highest shell above low ground, the shells between DBZ_FROM and this are evenly spaced
 * an assumption for the look: the data has one value for the whole column, not its height
 */
const DBZ_TOP = 50;
const DBZ_STEP = (DBZ_TOP - DBZ_FROM) / (SHELL_COUNT - 1);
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
uniform float uShell;
uniform sampler2D uGround;
${WIND_PARS}
${MOVE_PARS}
vec3 radarColor( float dbz ) {
    vec3 color = ${toVec3(BANDS[0][1])};
${BANDS.slice(1).map(([dbz, color]) => `    color = mix( color, ${toVec3(color)}, smoothstep( ${(dbz - 1.5).toFixed(1)}, ${(dbz + 1.5).toFixed(1)}, dbz ) );`).join('\n')}
    return color;
}
// how much of the storm a shell holds: none below the ground (in shells above the lowest), then the more the reflectivity exceeds what reaches it
float shellWeight( float shell, float ground, float dbz ) {
    float rise = shell - ground;
    float from = ${DBZ_FROM.toFixed(1)} + max( rise - 1.0, 0.0 ) * ${DBZ_STEP.toFixed(2)};
    return clamp( rise, 0.0, 1.0 ) * smoothstep( from - 5.0, from, dbz );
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
    // the ground in shells above the lowest, -1 is a full step below it
    float ground = max( ( texture2D( uGround, vUv ).r * 255.0 * ${ElevationUtil.HIGHEST_STEP_M.toFixed(1)} + ${GROUND_MARGIN.toFixed(1)} - ${ALTITUDE_LOW.toFixed(1)} ) / ${ALTITUDE_STEP.toFixed(1)}, -1.0 );
    float weight = shellWeight( uShell, ground, dbz );
    if ( weight <= 0.0 ) {
        discard;
    }
    float below = 0.0;
    float total = 0.0;
    for ( int i = 0; i < ${SHELL_COUNT}; i ++ ) {
        float w = shellWeight( float( i ), ground, dbz );
        total += w;
        below += float( i ) <= uShell ? w : 0.0;
    }
    // shared out so that the shells of a column, drawn over each other, are as opaque as alpha
    alpha = 1.0 - pow( 1.0 - alpha, weight / total );
    // darker towards the foot, the top of every column has the full color
    vec3 color = radarColor( dbz ) * mix( ${SHADE_LOW.toFixed(2)}, 1.0, below / total );
    gl_FragColor = vec4( color * alpha, alpha );
}
`;

/**
 * storms as on a radar map, from the composite reflectivity GFS simulates (see scripts/fetch-wind.js), it comes with the wind images (blue), so it has their times
 * between the steps the cells move with the wind at MOVE_LEVEL and blend (see MOVE_PARS), cells forming or dying still fade
 * a stack of shells up to just above the highest peak, below the wind at cruising levels and the flight routes; seen from above it is as opaque as a single one
 */
function StormComponent(props: IStormProps) {

    const { index, windLevels, instant, degS, reliefHeight } = props;

    const { invalidate } = useThree();

    const span = useMemo(() => WindUtil.toSpan(index, instant), [index, instant]);
    const pair = useWindPair(index, span);
    // the storms' own images hold the main level's wind, they move with it where the level of MOVE_LEVEL is missing
    const moveLevel = useMoveWind(windLevels, MOVE_LEVEL, instant);
    const moveWind = useMemo<IMoveWind>(() => moveLevel.pair ? moveLevel : { index, pair: span ? pair : undefined }, [moveLevel, index, span, pair]);

    // undefined until the elevation is loaded, the stack starts at the lowest shell everywhere until then
    const [ground, setGround] = useState<Texture>();
    useEffect(() => {
        let cancelled = false;
        let texture: Texture | undefined;
        ElevationUtil.loadSource().then(({ image }) => {
            if (cancelled) {
                return;
            }
            texture = new DataTexture(ElevationUtil.toHighest(image, GROUND_W, GROUND_H), GROUND_W, GROUND_H, RedFormat);
            texture.minFilter = LinearFilter;
            texture.magFilter = LinearFilter;
            texture.wrapS = RepeatWrapping;
            texture.wrapT = ClampToEdgeWrapping;
            texture.needsUpdate = true;
            setGround(texture);
        }).catch(e => console.warn('storms: elevation not loaded', e));
        return () => {
            cancelled = true;
            texture?.dispose();
        };
    }, []);

    // the shells share the uniform objects, only uShell is their own
    const uniforms = useMemo(() => ({ ...createWindUniforms(index), ...createMoveUniforms(), uGround: { value: null as Texture | null } }), [index]);
    const materials = useMemo(() => ALTITUDES.map((_, shell) => new ShaderMaterial({
        uniforms: { ...uniforms, uShell: { value: shell } },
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
    })), [uniforms]);

    useEffect(() => () => materials.forEach(material => material.dispose()), [materials]);

    useEffect(() => {
        uniforms.uGround.value = ground ?? null;
        uniforms.uWindA.value = pair?.a ?? null;
        uniforms.uWindB.value = pair?.b ?? null;
        // relative to the pair loaded, which may still be the previous one
        uniforms.uMix.value = pair ? WindUtil.toMix(instant, pair.timeA, pair.timeB) : 0;
        applyMoveUniforms(uniforms, moveWind, pair, instant);
        invalidate();
    }, [uniforms, ground, pair, moveWind, instant, invalidate]);

    return (
        <>
            {
                ALTITUDES.map((altitude, shell) => (
                    <mesh key={shell} visible={!!span && !!pair} material={materials[shell]} renderOrder={RENDER_ORDER + shell * RENDER_ORDER_STEP} castShadow={false} receiveShadow={false} frustumCulled={false}>
                        <SphereCapComponent degS={degS} segW={360} segH={180} offH={WindUtil.toOffHAt(altitude, reliefHeight)} latA={90} latB={-90} />
                    </mesh>
                ))
            }
        </>
    );

}

export default StormComponent;

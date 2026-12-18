import { useMemo } from "react";
import { IUniform, Texture } from "three";
import { IWindPair, useWindPair } from "./useWindPair";
import { IStepIndex, IWindIndex, WindUtil } from "./WindUtil";

/**
 * the wind of a level around the instant, which moves a field between its steps (the clouds, the storms)
 */
export interface IMoveWind {
    index: IWindIndex | undefined;
    /**
     * undefined while the level has no steps around the instant
     */
    pair: IWindPair | undefined;
}

const NO_STEPS: IStepIndex = { steps: [] };

/**
 * meters per degree of latitude
 */
const METERS_PER_DEGREE = 111195;

/**
 * the wind of a level around the instant, none where the level was not fetched or has no steps around the instant
 */
export const useMoveWind = (windLevels: IWindIndex[], level: number, instant: number): IMoveWind => {
    const index = windLevels.find(i => i.level === level);
    const span = useMemo(() => WindUtil.toSpan(index, instant), [index, instant]);
    const pair = useWindPair(index ?? NO_STEPS, span);
    const shown = span ? pair : undefined;
    return useMemo(() => ({ index, pair: shown }), [index, shown]);
};

export type TMoveUniforms = {
    uMoveA: IUniform<Texture | null>;
    uMoveB: IUniform<Texture | null>;
    uMoveMix: IUniform<number>;
    uMoveSize: IUniform<number[]>;
    uMoveOffset: IUniform<number>;
    uMove: IUniform<number>;
    uSecondsA: IUniform<number>;
    uSecondsB: IUniform<number>;
};

/**
 * the uniforms MOVE_PARS reads, set by applyMoveUniforms
 */
export const createMoveUniforms = (): TMoveUniforms => ({
    uMoveA: { value: null },
    uMoveB: { value: null },
    uMoveMix: { value: 0 },
    uMoveSize: { value: [720, 361] },
    uMoveOffset: { value: 128 },
    uMove: { value: 0 },
    uSecondsA: { value: 0 },
    uSecondsB: { value: 0 },
});

/**
 * the wind that moves a field and the times of the field's two images around the instant (pair), no movement without wind
 */
export const applyMoveUniforms = (uniforms: TMoveUniforms, wind: IMoveWind, pair: { timeA: number, timeB: number } | undefined, instant: number): void => {
    uniforms.uMoveA.value = wind.pair?.a ?? null;
    uniforms.uMoveB.value = wind.pair?.b ?? null;
    uniforms.uMoveMix.value = wind.pair ? WindUtil.toMix(instant, wind.pair.timeA, wind.pair.timeB) : 0;
    uniforms.uMove.value = wind.pair && wind.index ? 1 : 0;
    if (wind.index) {
        uniforms.uMoveSize.value = [wind.index.width, wind.index.height];
        uniforms.uMoveOffset.value = wind.index.offset;
    }
    uniforms.uSecondsA.value = pair ? (instant - pair.timeA) / 1000 : 0;
    uniforms.uSecondsB.value = pair ? (pair.timeB - instant) / 1000 : 0;
};

/**
 * moving a field (images every 3 hours, like the wind's) with the wind between its two images: the air at a position at the instant was upwind at image A and will be downwind at image B,
 * reading both images there makes their features meet at the position, so they drift with the wind rather than fade, features forming or dissolving still fade
 * the wind is taken at the position and the instant and held for the whole step (curved paths are followed roughly)
 */
export const MOVE_PARS = /* glsl */`
uniform sampler2D uMoveA;
uniform sampler2D uMoveB;
uniform float uMoveMix;
uniform vec2 uMoveSize;
uniform float uMoveOffset;
// 1 where there is wind to move with, 0 for a plain blend
uniform float uMove;
// seconds from the field's image A to the instant, and from the instant to its image B
uniform float uSecondsA;
uniform float uSecondsB;
// the texture coordinate of a position (lon, lat in degrees) in images of a size like the wind's (see WIND_PARS), beyond the poles clamped
vec2 toStepUv( vec2 lonLat, vec2 size ) {
    return vec2(
        ( ( lonLat.x + 180.0 ) / 360.0 * size.x + 0.5 ) / size.x,
        1.0 - ( ( 90.0 - clamp( lonLat.y, -90.0, 90.0 ) ) / 180.0 * ( size.y - 1.0 ) + 0.5 ) / size.y
    );
}
// how far the air moves in degrees (lon, lat) per second at a position, 0 without wind
vec2 moveDegreesPerSecond( vec2 lonLat ) {
    vec2 uv = toStepUv( lonLat, uMoveSize );
    vec2 wind = mix( texture2D( uMoveA, uv ).rg, texture2D( uMoveB, uv ).rg, uMoveMix ) * 255.0 - uMoveOffset;
    return vec2( wind.x / max( cos( radians( lonLat.y ) ), 0.05 ), wind.y ) / ${METERS_PER_DEGREE.toFixed(1)} * uMove;
}
// where to read image A and image B for a position (xy and zw)
vec4 movedLonLats( vec2 lonLat ) {
    vec2 velocity = moveDegreesPerSecond( lonLat );
    return vec4( lonLat - velocity * uSecondsA, lonLat + velocity * uSecondsB );
}
`;

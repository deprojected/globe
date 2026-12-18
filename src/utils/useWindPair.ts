import { useEffect, useRef, useState } from "react";
import { ClampToEdgeWrapping, LinearFilter, RepeatWrapping, Texture, TextureLoader } from "three";
import { IStepIndex, IWindIndex, IWindSpan, IWindStep, WindUtil } from "./WindUtil";

/**
 * the wind (or cloud) images around the instant, as loaded, with their times
 */
export interface IWindPair {
    a: Texture;
    b: Texture;
    timeA: number;
    timeB: number;
}

/**
 * the uniforms WIND_PARS reads, the textures and uMix set from the pair (see useWindPair, WindUtil.toMix)
 */
export const createWindUniforms = (index: IWindIndex) => ({
    uWindA: { value: null as Texture | null },
    uWindB: { value: null as Texture | null },
    uMix: { value: 0 },
    uWindSize: { value: [index.width, index.height] },
    uWindOffset: { value: index.offset },
    uRefcScale: { value: index.refcScale ?? 1 },
});

/**
 * reading the wind images in a shader (see scripts/fetch-wind.js for the layout), bilinear between the grid points, linear between the two steps in time
 */
export const WIND_PARS = /* glsl */`
uniform sampler2D uWindA;
uniform sampler2D uWindB;
uniform float uMix;
uniform vec2 uWindSize;
uniform float uWindOffset;
uniform float uRefcScale;
// the images' texture coordinate of a position (lon, lat in degrees)
vec2 windUv( vec2 lonLat ) {
    return vec2(
        ( ( lonLat.x + 180.0 ) / 360.0 * uWindSize.x + 0.5 ) / uWindSize.x,
        1.0 - ( ( 90.0 - lonLat.y ) / 180.0 * ( uWindSize.y - 1.0 ) + 0.5 ) / uWindSize.y
    );
}
// the wind (eastward, northward, m/s) at a position
vec2 windAt( vec2 lonLat ) {
    vec2 uv = windUv( lonLat );
    vec2 a = texture2D( uWindA, uv ).rg;
    vec2 b = texture2D( uWindB, uv ).rg;
    return mix( a, b, uMix ) * 255.0 - uWindOffset;
}
// the composite reflectivity (dBZ, 0 and up) at a position
float refcAt( vec2 lonLat ) {
    vec2 uv = windUv( lonLat );
    return mix( texture2D( uWindA, uv ).b, texture2D( uWindB, uv ).b, uMix ) * 255.0 / uRefcScale;
}
`;

const loadWindTexture = (url: string): Promise<Texture> => new TextureLoader().loadAsync(url).then(texture => {
    // data, not colors: no color space, no mipmaps, wrapped around the antimeridian
    texture.generateMipmaps = false;
    texture.minFilter = LinearFilter;
    texture.magFilter = LinearFilter;
    texture.wrapS = RepeatWrapping;
    texture.wrapT = ClampToEdgeWrapping;
    texture.needsUpdate = true;
    return texture;
});

/**
 * the wind images of the span's steps, loaded once each, the steps next to the pair ahead of time (a video moving on in time finds them loaded), the last pair stays until the next is loaded
 * the images are disposed when the component using them unmounts
 */
export const useWindPair = (index: IStepIndex, span: IWindSpan | undefined): IWindPair | undefined => {

    const textures = useRef(new Map<string, Promise<Texture>>());
    const [pair, setPair] = useState<IWindPair>();

    useEffect(() => {
        if (!span) {
            return;
        }
        let cancelled = false;
        const load = (step: IWindStep) => {
            let promise = textures.current.get(step.file);
            if (!promise) {
                promise = loadWindTexture(WindUtil.toUrl(index, step));
                textures.current.set(step.file, promise);
            }
            return promise;
        };
        Promise.all([load(span.a), load(span.b)]).then(([a, b]) => {
            if (!cancelled) {
                setPair({ a, b, timeA: Date.parse(span.a.time), timeB: Date.parse(span.b.time) });
            }
        }).catch(e => console.error('wind: failed to load', e));
        const at = index.steps.indexOf(span.a);
        const bt = index.steps.indexOf(span.b);
        [index.steps[at - 1], index.steps[bt + 1]].filter(step => step).forEach(step => load(step).catch(() => undefined));
        return () => {
            cancelled = true;
        };
    }, [span?.a, span?.b]); // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => {
        const loaded = textures.current;
        return () => {
            loaded.forEach(promise => promise.then(texture => texture.dispose()).catch(() => undefined));
            loaded.clear();
        };
    }, []);

    return pair;

};

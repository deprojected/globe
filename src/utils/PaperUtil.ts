import { Data3DTexture, Euler, IUniform, LinearFilter, LinearMipmapLinearFilter, Matrix4, RedFormat, RepeatWrapping, WebGLProgramParametersWithUniforms } from "three";
import { TwilightShaderUtil } from "./TwilightShaderUtil";

export interface IPaperUniforms {
    /**
     * 0..1, 0 for none
     */
    uGrain: IUniform<number>;
    /**
     * the noise, see PaperUtil.toTexture
     */
    uGrainMap: IUniform<Data3DTexture>;
}

/**
 * the noise repeats after this many pixels, in each direction
 */
const SIZE = 64;
/**
 * the cells of the noise along its side, coarse to fine, down to single pixels, nearly alike in strength: paper is rough, with the coarse ones stronger it looks like clouds
 */
const OCTAVES = [{ cells: 4, share: 1 }, { cells: 8, share: 0.9 }, { cells: 16, share: 0.9 }, { cells: 32, share: 1 }, { cells: 64, share: 0.8 }];

/**
 * the lengths the noise is laid out over, in scene units (the globe has a radius of about 1): blotches as large as a country down to the grain of a closeup
 * no multiples of each other, so the repeats do not line up
 */
const TILES = { blotches: 2.37, coarse: 0.43, fine: 0.081, closeup: 0.0157, closest: 0.0033 };
/**
 * the noise turned at an odd angle: cut along its cells, as the flat disc would, they show as a weave
 */
const TURN = new Matrix4().makeRotationFromEuler(new Euler(0.61, 0.37, 0.83)).elements;
const TURN_GLSL = `mat3( ${[0, 1, 2, 4, 5, 6, 8, 9, 10].map(i => TURN[i].toFixed(6)).join(', ')} )`;

/**
 * paper grain: the ground uneven like old paper, with blotches and a fine grain, darker and lighter, over the fills and the lines drawn into the ground
 *
 * a noise with three dimensions, taken where the surface lies in it, so it has no seam, is not squeezed at the poles nor stretched on the flat disc, like paper the globe is cut out of
 * it is taken at several sizes, its mipmaps fade each one where it gets too fine to be seen, so there is grain at any distance and none that flickers
 *
 * @author deprojected
 * @since 30.12.2026
 */
export class PaperUtil {

    /**
     * the noise as bytes, the same every time, repeating without a seam, 127.5 on average
     */
    static toNoise(): Uint8Array<ArrayBuffer> {
        // mulberry32
        let seed = 1674;
        const random = () => {
            seed = seed + 0x6d2b79f5 | 0;
            let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
            t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
            return ((t ^ t >>> 14) >>> 0) / 4294967296;
        };
        const values = new Float32Array(SIZE ** 3);
        OCTAVES.forEach(({ cells, share }) => {
            const lattice = Float32Array.from({ length: cells ** 3 }, () => (random() - 0.5) * share);
            // per pixel along a side: the cells it lies between, and how far
            const steps = Array.from({ length: SIZE }, (_, i) => {
                const at = i * cells / SIZE;
                const from = Math.floor(at);
                const t = at - from;
                return { from, to: (from + 1) % cells, t: t * t * (3 - 2 * t) };
            });
            const mix = (a: number, b: number, t: number) => a + (b - a) * t;
            steps.forEach((z, k) => steps.forEach((y, j) => {
                const row = (cy: number, cz: number, x: number) => lattice[(cz * cells + cy) * cells + x];
                const along = (x: number) => mix(mix(row(y.from, z.from, x), row(y.to, z.from, x), y.t), mix(row(y.from, z.to, x), row(y.to, z.to, x), y.t), z.t);
                const line = Array.from({ length: cells }, (_, x) => along(x));
                steps.forEach((x, i) => {
                    values[(k * SIZE + j) * SIZE + i] += mix(line[x.from], line[x.to], x.t);
                });
            }));
        });
        const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
        const deviation = Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length);
        // three deviations to either side fill the range
        return Uint8Array.from(values, value => Math.max(0, Math.min(255, Math.round(127.5 + (value - mean) / deviation * 127.5 / 3))));
    }

    static toTexture(noise = PaperUtil.toNoise()): Data3DTexture {
        const size = Math.round(Math.cbrt(noise.length));
        const texture = new Data3DTexture(noise, size, size, size);
        texture.format = RedFormat;
        texture.unpackAlignment = 1;
        texture.wrapS = texture.wrapT = texture.wrapR = RepeatWrapping;
        texture.magFilter = LinearFilter;
        texture.minFilter = LinearMipmapLinearFilter;
        texture.generateMipmaps = true;
        texture.needsUpdate = true;
        return texture;
    }

    /**
     * the noise is a single even pixel until it is needed
     */
    static createUniforms(): IPaperUniforms {
        return {
            uGrain: { value: 0 },
            uGrainMap: { value: PaperUtil.toTexture(new Uint8Array([128])) },
        };
    }

    /**
     * to be applied before the waterlines and the ground fill: the last one inserted runs first, so the grain lies over all of them
     */
    static patchTerrainShader(shader: WebGLProgramParametersWithUniforms, uniforms: IPaperUniforms): void {
        Object.assign(shader.uniforms, uniforms);
        shader.vertexShader = TwilightShaderUtil.replaceOnce(shader.vertexShader, '#include <common>', `#include <common>
varying vec3 vPaperPosition;`);
        // before the terrain moves it, so the grain does not change with the relief
        shader.vertexShader = TwilightShaderUtil.replaceOnce(shader.vertexShader, '#include <begin_vertex>', `#include <begin_vertex>
vPaperPosition = ${TURN_GLSL} * position;`);
        shader.fragmentShader = TwilightShaderUtil.replaceOnce(shader.fragmentShader, '#include <map_fragment>', `#include <map_fragment>
${FRAGMENT_MAIN}`);
        shader.fragmentShader = TwilightShaderUtil.replaceOnce(shader.fragmentShader, '#include <common>', `#include <common>
${FRAGMENT_PARS}`);
    }

}

const FRAGMENT_PARS = /* glsl */`
uniform float uGrain;
uniform sampler3D uGrainMap;
varying vec3 vPaperPosition;

// -1..1, 0 on average
float toGrain( const in float tile, const in float shift ) {
    return texture( uGrainMap, vPaperPosition / tile + shift ).r * 2.0 - 1.0;
}
`;

const FRAGMENT_MAIN = /* glsl */`
if ( uGrain > 0.0 ) {
    float blotches = toGrain( ${TILES.blotches.toFixed(4)}, 0.13 );
    float grain = 0.35 * toGrain( ${TILES.coarse.toFixed(4)}, 0.37 ) + 0.7 * toGrain( ${TILES.fine.toFixed(4)}, 0.59 ) + 0.7 * toGrain( ${TILES.closeup.toFixed(4)}, 0.71 ) + 0.7 * toGrain( ${TILES.closest.toFixed(4)}, 0.83 );
    // the blotches deepen the color as age does, the grain only makes it lighter and darker
    diffuseColor.rgb = pow( diffuseColor.rgb, vec3( 1.0 + uGrain * 0.6 * blotches ) );
    diffuseColor.rgb *= 1.0 + uGrain * 0.8 * grain;
}
`;

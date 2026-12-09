import { IUniform, Vector3, WebGLProgramParametersWithUniforms } from "three";

/**
 * what the twilight term does to a material
 * - color: darkens the diffuse color (land)
 * - glow: lights the land faintly by itself through twilight, as the sky does (requires color, which keeps the undarkened color for it)
 *   on the globe the sun lights the land like a distant lamp, nothing beyond the terminator, so without it twilight is black there
 * - specular: removes the specular reflection (water)
 * - lights: fades in the emissive map (night lights), off in daylight
 *   the lights cover the surface like the separate transparent layer they used to be: by the same amount the lights fade in, the surface below fades out
 */
export type TTwilightMode = 'color' | 'glow' | 'specular' | 'lights';

/**
 * uniforms shared by all twilight materials, the sun direction is updated in place when the instant changes
 */
export interface ITwilightUniforms {
    [name: string]: IUniform;
    uSunDir: IUniform<Vector3>;
}

/**
 * the material properties that patch a material, spread into a material in jsx
 */
export interface ITwilightMaterialProps {
    onBeforeCompile: (shader: WebGLProgramParametersWithUniforms) => void;
    customProgramCacheKey: () => string;
}

/**
 * day / night shading computed per pixel from the sun direction
 *
 * replaces terminator polygons drawn into canvases: the depth of the sun below the horizon at each pixel
 * gives the number of twilight layers, 0 in daylight, up to TWILIGHT_LAYERS at TWILIGHT_DEPTH degrees below the horizon and beyond
 * the canvas version drew TWILIGHT_LAYERS polygons, 1 degree apart, the shader gives the same amount of shading without the steps
 *
 * @author deprojected
 * @since 06.12.2026
 */
export class TwilightShaderUtil {

    /**
     * depth of the sun below the horizon, in degrees, where the shading is complete (about the end of nautical twilight)
     */
    static readonly TWILIGHT_DEPTH = 12;

    /**
     * number of shading layers at full night
     */
    static readonly TWILIGHT_LAYERS = 13;

    /**
     * per layer: color kept (land), specular kept (water), night lights kept hidden
     */
    static readonly COLOR_KEEP = 0.90;
    static readonly SPECULAR_KEEP = 0.67;
    static readonly NIGHT_KEEP = 0.90;

    /**
     * the twilight glow: share of the day color at sunset (about what direct sun gives 2 to 3 degrees above the horizon, so the terminator stays continuous),
     * kept per twilight layer, shifted to reach exactly 0 at TWILIGHT_DEPTH, the same share in daylight (skylight, hardly visible next to the sun)
     */
    static readonly GLOW = 0.16;
    static readonly GLOW_KEEP = 0.95;

    /**
     * red channel range (linear) over which the night lights fade in, below it is the dark blue base of the night image
     * sRGB 16 / 255 and 64 / 255
     */
    static readonly LIGHTS_RED_MIN = TwilightShaderUtil.srgbToLinear(16 / 255);
    static readonly LIGHTS_RED_MAX = TwilightShaderUtil.srgbToLinear(64 / 255);

    /**
     * share of its brightness the dark blue base of the night image keeps, a faint hint of the land at night
     */
    static readonly LIGHTS_BASE = 0.30;

    /**
     * unit vector from the globe center toward the position of a uv, as GeoUtil.toGeoDirection
     * u = degLon / 360 and v = (degLat + 90) / 180 (see SphereCapComponent), used by the twilight and the atmosphere shaders
     */
    static readonly GLSL_GEO_DIRECTION = /* glsl */`
vec3 geoDirection(vec2 uv) {
    float radLon = uv.x * 2.0 * PI;
    float radLat = (uv.y - 0.5) * PI;
    return vec3(-cos(radLon) * cos(radLat), sin(radLat), sin(radLon) * cos(radLat));
}
`;

    static srgbToLinear(value: number): number {
        return value <= 0.04045 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4);
    }

    /**
     * the color layers darkened the sRGB encoded image, the shader works on linear colors, a factor f in sRGB is about f ^ 2.2 in linear
     */
    static readonly SRGB_GAMMA = 2.2;

    /**
     * number of twilight layers at the given sun elevation (degrees), mirrors twilightLayers() in the shader
     */
    static toTwilightLayers(degElevation: number): number {
        const depth = Math.min(TwilightShaderUtil.TWILIGHT_DEPTH, Math.max(0, -degElevation));
        return depth / TwilightShaderUtil.TWILIGHT_DEPTH * TwilightShaderUtil.TWILIGHT_LAYERS;
    }

    /**
     * share of the day color the twilight glow gives at the given sun elevation (degrees), before the night lights cover it, mirrors the glow in the shader
     */
    static toGlow(degElevation: number): number {
        const night = Math.pow(TwilightShaderUtil.GLOW_KEEP, TwilightShaderUtil.TWILIGHT_LAYERS);
        const kept = Math.pow(TwilightShaderUtil.GLOW_KEEP, TwilightShaderUtil.toTwilightLayers(degElevation));
        return TwilightShaderUtil.GLOW * Math.max(0, kept - night) / (1 - night);
    }

    static createUniforms(sunDir: Vector3): ITwilightUniforms {
        return {
            uSunDir: { value: sunDir.clone() }
        };
    }

    /**
     * the properties that add the twilight term to a MeshPhysicalMaterial (or MeshStandardMaterial), one or more modes
     * every combination of modes has its own program cache key, otherwise materials of different modes would share a program
     */
    static toMaterialProps(modes: TTwilightMode | TTwilightMode[], uniforms: ITwilightUniforms): ITwilightMaterialProps {
        const _modes = Array.isArray(modes) ? modes : [modes];
        return {
            onBeforeCompile: (shader: WebGLProgramParametersWithUniforms) => {
                shader.uniforms.uSunDir = uniforms.uSunDir; // shared object, updates reach the shader without recompiling
                shader.vertexShader = TwilightShaderUtil.replaceOnce(shader.vertexShader, '#include <common>', `#include <common>\n${VERTEX_PARS}`);
                shader.vertexShader = TwilightShaderUtil.replaceOnce(shader.vertexShader, '#include <uv_vertex>', `#include <uv_vertex>\n\tvTwilightUv = uv;`);
                shader.fragmentShader = TwilightShaderUtil.replaceOnce(shader.fragmentShader, '#include <common>', `#include <common>\n${FRAGMENT_PARS}`);
                _modes.forEach(mode => {
                    const [chunk, code] = FRAGMENT_MAIN[mode];
                    shader.fragmentShader = TwilightShaderUtil.replaceOnce(shader.fragmentShader, chunk, `${chunk}\n${code}`);
                });
            },
            customProgramCacheKey: () => `twilight-${_modes.join('-')}`
        };
    }

    /**
     * replace a shader chunk include, fails loudly if three.js renamed the chunk (i.e. after an upgrade), instead of silently drawing without twilight
     * also used by the atmosphere, which patches the terrain material after the twilight term
     */
    static replaceOnce(source: string, search: string, replacement: string): string {
        if (!source.includes(search)) {
            throw new Error(`shader patch: '${search}' not found, the three.js shader chunks have changed`);
        }
        return source.replace(search, replacement);
    }

}

const VERTEX_PARS = /* glsl */`
varying vec2 vTwilightUv;
`;

const FRAGMENT_PARS = /* glsl */`
uniform vec3 uSunDir;
varying vec2 vTwilightUv;
// the diffuse color before the twilight darkens it, for the glow
vec3 twilightAlbedo;
${TwilightShaderUtil.GLSL_GEO_DIRECTION}
float twilightLayers() {
    float degElevation = degrees(asin(clamp(dot(geoDirection(vTwilightUv), uSunDir), -1.0, 1.0)));
    return clamp(-degElevation, 0.0, ${TwilightShaderUtil.TWILIGHT_DEPTH.toFixed(1)}) / ${TwilightShaderUtil.TWILIGHT_DEPTH.toFixed(1)} * ${TwilightShaderUtil.TWILIGHT_LAYERS.toFixed(1)};
}
`;

/**
 * per mode: the chunk after which the code is inserted, and the code
 */
const FRAGMENT_MAIN: Record<TTwilightMode, [string, string]> = {
    color: ['#include <map_fragment>', /* glsl */`
    twilightAlbedo = diffuseColor.rgb;
    diffuseColor.rgb *= pow(${TwilightShaderUtil.COLOR_KEEP.toFixed(2)}, twilightLayers() * ${TwilightShaderUtil.SRGB_GAMMA.toFixed(1)});
    `],
    // after the lighting, so neither the emissive map nor the lights term scales it, under the night lights it fades out like the land (see lights)
    glow: ['#include <aomap_fragment>', /* glsl */`
    float twilightGlowNight = pow(${TwilightShaderUtil.GLOW_KEEP.toFixed(2)}, ${TwilightShaderUtil.TWILIGHT_LAYERS.toFixed(1)});
    float twilightGlow = ${TwilightShaderUtil.GLOW.toFixed(3)} * max(0.0, pow(${TwilightShaderUtil.GLOW_KEEP.toFixed(2)}, twilightLayers()) - twilightGlowNight) / (1.0 - twilightGlowNight);
    totalEmissiveRadiance += twilightAlbedo * twilightGlow * pow(${TwilightShaderUtil.NIGHT_KEEP.toFixed(2)}, twilightLayers());
    `],
    // with metalness 0, the specular colors and specularF90 are proportional to the specular intensity, scaling them scales the intensity
    // specularColorBlended is derived from specularColor inside the chunk and is what direct lighting uses, so it must be scaled as well
    // the curve is shifted to reach exactly 0 at full night, otherwise a strong glint (low sun, grazing view) still shows on the night side
    specular: ['#include <lights_physical_fragment>', /* glsl */`
    float twilightSpecularNight = pow(${TwilightShaderUtil.SPECULAR_KEEP.toFixed(2)}, ${TwilightShaderUtil.TWILIGHT_LAYERS.toFixed(1)});
    float twilightSpecular = max(0.0, pow(${TwilightShaderUtil.SPECULAR_KEEP.toFixed(2)}, twilightLayers()) - twilightSpecularNight) / (1.0 - twilightSpecularNight);
    material.specularColor *= twilightSpecular;
    material.specularColorBlended *= twilightSpecular;
    material.specularF90 *= twilightSpecular;
    `],
    // inserted before the lighting, which reads diffuseColor
    // the night image has a dark blue base on land without lights (red up to about 15 / 255), the lights are nearly white,
    // the red channel (linear) fades the emissive in from LIGHTS_RED_MIN to LIGHTS_RED_MAX, the base keeps LIGHTS_BASE of its brightness, a faint hint of the land
    lights: ['#include <emissivemap_fragment>', /* glsl */`
    float twilightLights = 1.0 - pow(${TwilightShaderUtil.NIGHT_KEEP.toFixed(2)}, twilightLayers());
    #ifdef USE_EMISSIVEMAP
        totalEmissiveRadiance *= mix(${TwilightShaderUtil.LIGHTS_BASE.toFixed(3)}, 1.0, smoothstep(${TwilightShaderUtil.LIGHTS_RED_MIN.toFixed(5)}, ${TwilightShaderUtil.LIGHTS_RED_MAX.toFixed(5)}, emissiveColor.r));
    #endif
    totalEmissiveRadiance *= twilightLights;
    diffuseColor.rgb *= 1.0 - twilightLights;
    `],
};

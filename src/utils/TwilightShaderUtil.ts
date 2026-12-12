import { IUniform, Vector3, WebGLProgramParametersWithUniforms } from "three";
import { GeoUtil } from "./GeoUtil";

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
 * uniforms shared by all twilight materials, updated in place when the instant changes (see updateUniforms)
 */
export interface ITwilightUniforms {
    [name: string]: IUniform;
    uSunDir: IUniform<Vector3>;
    /**
     * for the darkening of solar eclipses, in earth radii: the moon's position and radius, the sun's distance (along uSunDir) and radius
     * seen from the place, not from the globe center: the moon's parallax is about a degree, the sun's 8.8 arc seconds, which still moves the edge of the full shadow by up to 0.005 of magnitude
     */
    uMoonPos: IUniform<Vector3>;
    uMoonRadius: IUniform<number>;
    uSunDistance: IUniform<number>;
    uSunRadius: IUniform<number>;
    /**
     * 1 with day and night, 0 for daylight everywhere (no twilight, night lights or eclipse darkening, see ILayerSettings.dayNight)
     */
    uDayNight: IUniform<number>;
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
 * a solar eclipse adds layers where the moon covers part of the sun (see toEclipseLayers), always, whether or not the eclipse is in the layers panel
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

    /**
     * twilight layers a solar eclipse adds per factor of 10 less sunlight
     * the eye adapts: 90% of the sun covered hardly shows, so the darkening follows the logarithm of the light that is left, not the light itself
     * together with ECLIPSE_LIGHT_MIN it sets how soft the edge of the full shadow is: the darkness falls to about 5 layers within 20 km of the edge and to 3 within 100 km
     */
    static readonly ECLIPSE_LAYERS_PER_DECADE = 2.0;
    /**
     * the light that counts as left in totality, so the full shadow ends at 8 layers, about the darkness of civil twilight
     * higher than the real light left (the corona, about 1e-6), so the layers are spread over fewer decades and the shadow fades out more softly
     */
    static readonly ECLIPSE_LIGHT_MIN = 1e-4;

    /**
     * the share of the sun's disc the moon covers (obscuration, 0..1), mirrors eclipseObscuration() in the shader
     * radii and the distance between the centers as seen from the place, in radians, small enough to treat the discs as flat
     */
    static toObscuration(sunRadius: number, moonRadius: number, separation: number): number {
        // in units of the sun's radius
        const rm = moonRadius / sunRadius;
        const d = separation / sunRadius;
        if (d >= 1 + rm) {
            return 0;
        }
        if (d <= Math.abs(rm - 1)) {
            return Math.min(rm, 1) ** 2;
        }
        // the area of the lens where the discs overlap
        const a1 = Math.acos(Math.max(-1, Math.min(1, (d * d + 1 - rm * rm) / (2 * d))));
        const a2 = Math.acos(Math.max(-1, Math.min(1, (d * d + rm * rm - 1) / (2 * d * rm))));
        const k = Math.sqrt(Math.max(0, (-d + 1 + rm) * (d + 1 - rm) * (d - 1 + rm) * (d + 1 + rm)));
        return Math.max(0, Math.min(1, (a1 + rm * rm * a2 - 0.5 * k) / Math.PI));
    }

    /**
     * the flattening of the WGS84 ellipsoid, the eclipse is computed on it, like the eclipse paths (see EclipsePathUtil)
     * on a sphere the ground at high latitudes lies up to 21 km too high, under a low sun that moves the full shadow tens of kilometers towards the sun
     */
    static readonly EARTH_E2 = (1 / 298.257223563) * (2 - 1 / 298.257223563);

    /**
     * the point on the ellipsoid at a mesh longitude and a geodetic latitude, in equatorial radii, in the frame of GeoUtil.toGeoDirection, mirrors geoPlace() in the shader
     * the direction to it differs from toGeoDirection (which is the ellipsoid's normal there, right for the sun's elevation) by up to 0.19 degrees
     */
    static toGeoPlace(degLon: number, degLat: number): Vector3 {
        const radLon = degLon * Math.PI / 180;
        const radLat = degLat * Math.PI / 180;
        const n = 1 / Math.sqrt(1 - TwilightShaderUtil.EARTH_E2 * Math.sin(radLat) ** 2);
        return new Vector3(-Math.cos(radLon) * Math.cos(radLat) * n, (1 - TwilightShaderUtil.EARTH_E2) * n * Math.sin(radLat), Math.sin(radLon) * Math.cos(radLat) * n);
    }

    /**
     * the obscuration at a place (in equatorial radii, see toGeoPlace), mirrors the shader
     */
    static toObscurationAt(place: Vector3, uniforms: ITwilightUniforms): number {
        const toMoon = uniforms.uMoonPos.value.clone().sub(place);
        const moonDistance = toMoon.length();
        toMoon.divideScalar(moonDistance);
        const toSun = uniforms.uSunDir.value.clone().multiplyScalar(uniforms.uSunDistance.value).sub(place);
        const sunDistance = toSun.length();
        toSun.divideScalar(sunDistance);
        const separation = Math.atan2(toMoon.clone().cross(toSun).length(), toMoon.dot(toSun));
        return TwilightShaderUtil.toObscuration(Math.asin(uniforms.uSunRadius.value / sunDistance), Math.asin(uniforms.uMoonRadius.value / moonDistance), separation);
    }

    /**
     * share of its light a lit surface keeps under the given eclipse layers, mirrors eclipseDim() in the shader
     * what the land keeps in daylight: its color darkened (color) and covered by the night lights fading in (lights), the atmosphere's sunlit air is dimmed by it
     */
    static toEclipseDim(layers: number): number {
        return Math.pow(TwilightShaderUtil.COLOR_KEEP, layers * TwilightShaderUtil.SRGB_GAMMA) * Math.pow(TwilightShaderUtil.NIGHT_KEEP, layers);
    }

    /**
     * twilight layers a solar eclipse adds at the given obscuration, mirrors eclipseLayers() in the shader
     */
    static toEclipseLayers(obscuration: number): number {
        return -Math.log10(Math.max(1 - obscuration, TwilightShaderUtil.ECLIPSE_LIGHT_MIN)) * TwilightShaderUtil.ECLIPSE_LAYERS_PER_DECADE;
    }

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

    static createUniforms(instant: number): ITwilightUniforms {
        const uniforms: ITwilightUniforms = {
            uSunDir: { value: new Vector3() },
            uMoonPos: { value: new Vector3() },
            uMoonRadius: { value: GeoUtil.MOON_RADIUS_KM / GeoUtil.EARTH_RADIUS_KM },
            uSunDistance: { value: 0 },
            uSunRadius: { value: GeoUtil.SUN_RADIUS_KM / GeoUtil.EARTH_RADIUS_KM },
            uDayNight: { value: 1 },
        };
        TwilightShaderUtil.updateUniforms(uniforms, instant);
        return uniforms;
    }

    /**
     * set the sun and the moon of an instant, in place, so the shaders see them without recompiling
     */
    static updateUniforms(uniforms: ITwilightUniforms, instant: number): void {
        uniforms.uSunDir.value.copy(GeoUtil.getSunDirection(instant));
        uniforms.uMoonPos.value.copy(GeoUtil.getMoonPosition(instant));
        uniforms.uSunDistance.value = GeoUtil.getSunDistance(instant);
    }

    /**
     * the properties that add the twilight term to a MeshPhysicalMaterial (or MeshStandardMaterial), one or more modes
     * every combination of modes has its own program cache key, otherwise materials of different modes would share a program
     */
    static toMaterialProps(modes: TTwilightMode | TTwilightMode[], uniforms: ITwilightUniforms): ITwilightMaterialProps {
        const _modes = Array.isArray(modes) ? modes : [modes];
        return {
            onBeforeCompile: (shader: WebGLProgramParametersWithUniforms) => {
                // shared objects, updates reach the shader without recompiling
                shader.uniforms.uSunDir = uniforms.uSunDir;
                shader.uniforms.uMoonPos = uniforms.uMoonPos;
                shader.uniforms.uMoonRadius = uniforms.uMoonRadius;
                shader.uniforms.uSunDistance = uniforms.uSunDistance;
                shader.uniforms.uSunRadius = uniforms.uSunRadius;
                shader.uniforms.uDayNight = uniforms.uDayNight;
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

/**
 * the darkening of solar eclipses, shared with the atmosphere (see AtmosphereShaderUtil), expects uSunDir and PI to be declared before
 */
export const GLSL_ECLIPSE = /* glsl */`
uniform vec3 uMoonPos;
uniform float uMoonRadius;
uniform float uSunDistance;
uniform float uSunRadius;
// the point on the ellipsoid, in equatorial radii, see TwilightShaderUtil.toGeoPlace
vec3 geoPlace(vec2 uv) {
    float radLon = uv.x * 2.0 * PI;
    float radLat = (uv.y - 0.5) * PI;
    float sinLat = sin(radLat);
    float n = inversesqrt(1.0 - ${TwilightShaderUtil.EARTH_E2.toFixed(10)} * sinLat * sinLat);
    return vec3(-cos(radLon) * cos(radLat) * n, ${(1 - TwilightShaderUtil.EARTH_E2).toFixed(10)} * n * sinLat, sin(radLon) * cos(radLat) * n);
}
// the share of the sun's disc the moon covers, seen from a place, see TwilightShaderUtil.toObscuration
float eclipseObscuration(vec3 place) {
    vec3 toMoon = uMoonPos - place;
    float moonDistance = length(toMoon);
    toMoon /= moonDistance;
    // single precision keeps the direction to the sun, 23500 earth radii away, to about 1e-7 radians
    vec3 toSun = uSunDir * uSunDistance - place;
    float sunDistance = length(toSun);
    toSun /= sunDistance;
    float sunRadius = asin(uSunRadius / sunDistance);
    // atan of the cross and the dot product, acos of the dot product alone is too coarse in single precision for angles this small
    float d = atan(length(cross(toMoon, toSun)), dot(toMoon, toSun)) / sunRadius;
    float rm = asin(uMoonRadius / moonDistance) / sunRadius;
    if (d >= 1.0 + rm) {
        return 0.0;
    }
    if (d <= abs(rm - 1.0)) {
        float r = min(rm, 1.0);
        return r * r;
    }
    float a1 = acos(clamp((d * d + 1.0 - rm * rm) / (2.0 * d), -1.0, 1.0));
    float a2 = acos(clamp((d * d + rm * rm - 1.0) / (2.0 * d * rm), -1.0, 1.0));
    float k = sqrt(max(0.0, (-d + 1.0 + rm) * (d + 1.0 - rm) * (d - 1.0 + rm) * (d + 1.0 + rm)));
    return clamp((a1 + rm * rm * a2 - 0.5 * k) / PI, 0.0, 1.0);
}
float eclipseLayers(vec3 place) {
    float light = max(1.0 - eclipseObscuration(place), ${TwilightShaderUtil.ECLIPSE_LIGHT_MIN.toExponential()});
    return -log(light) / log(10.0) * ${TwilightShaderUtil.ECLIPSE_LAYERS_PER_DECADE.toFixed(2)};
}
// share of its light a lit surface keeps under the eclipse, as the land does through the twilight terms (color and lights), see TwilightShaderUtil.toEclipseDim
float eclipseDim(vec2 uv) {
    float layers = eclipseLayers(geoPlace(uv));
    return pow(${TwilightShaderUtil.COLOR_KEEP.toFixed(2)}, layers * ${TwilightShaderUtil.SRGB_GAMMA.toFixed(1)}) * pow(${TwilightShaderUtil.NIGHT_KEEP.toFixed(2)}, layers);
}
`;

const FRAGMENT_PARS = /* glsl */`
uniform vec3 uSunDir;
uniform float uDayNight;
varying vec2 vTwilightUv;
// the diffuse color before the twilight darkens it, for the glow
vec3 twilightAlbedo;
${TwilightShaderUtil.GLSL_GEO_DIRECTION}
${GLSL_ECLIPSE}
float twilightLayers() {
    // the normal of the ellipsoid gives the sun's elevation, the point on it the eclipse
    float degElevation = degrees(asin(clamp(dot(geoDirection(vTwilightUv), uSunDir), -1.0, 1.0)));
    float layers = clamp(-degElevation, 0.0, ${TwilightShaderUtil.TWILIGHT_DEPTH.toFixed(1)}) / ${TwilightShaderUtil.TWILIGHT_DEPTH.toFixed(1)} * ${TwilightShaderUtil.TWILIGHT_LAYERS.toFixed(1)};
    // the eclipse takes away light like the twilight, the layers add up (the light multiplies)
    // none without day and night
    return min(layers + eclipseLayers(geoPlace(vTwilightUv)), ${TwilightShaderUtil.TWILIGHT_LAYERS.toFixed(1)}) * uDayNight;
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
    // none without day and night: the glow is the sky's light next to the sun, in daylight everywhere it would only lift the even light (see ViewLightComponent)
    totalEmissiveRadiance += twilightAlbedo * twilightGlow * pow(${TwilightShaderUtil.NIGHT_KEEP.toFixed(2)}, twilightLayers()) * uDayNight;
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

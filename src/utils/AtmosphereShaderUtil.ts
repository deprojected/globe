import { AdditiveBlending, AlwaysStencilFunc, Color, FrontSide, IUniform, NotEqualStencilFunc, ReplaceStencilOp, ShaderMaterialParameters, StencilFunc, StencilOp, Vector3, WebGLProgramParametersWithUniforms } from "three";
import { FlightUtil } from "./FlightUtil";
import { GLSL_ECLIPSE, ITwilightMaterialProps, ITwilightUniforms, TwilightShaderUtil } from "./TwilightShaderUtil";

/**
 * uniforms of the atmosphere material, degS dependent values are updated in place
 */
export interface IAtmosphereUniforms {
    [name: string]: IUniform;
    uSunDir: IUniform<Vector3>;
    /**
     * the sun and the moon for the darkening of solar eclipses, shared with the twilight materials (see ITwilightUniforms)
     */
    uMoonPos: IUniform<Vector3>;
    uMoonRadius: IUniform<number>;
    uSunDistance: IUniform<number>;
    uSunRadius: IUniform<number>;
    /**
     * thickness of the shell and the haze per thickness of path, both follow the relief (see toHeight, toDensity)
     */
    uAirHeight: IUniform<number>;
    uAirDensity: IUniform<number>;
    /**
     * 1 / radius of the atmosphere's outer surface, near 0 on the flat version
     */
    uInvRadius: IUniform<number>;
    /**
     * share of the edge fade applied, 0 on the full globe (no edge), 1 once the cap is open
     */
    uEdgeFade: IUniform<number>;
    /**
     * arc length on the outer surface from the north pole to the edge of the cap
     */
    uArcToEdge: IUniform<number>;
    /**
     * 1 when the atmosphere layer is shown, 0 when hidden, switches the haze the terrain adds to itself
     */
    uAtmosphere: IUniform<number>;
    /**
     * colors (linear) of the daylight air and of the air near the terminator, COLOR_DAY and COLOR_DUSK turned towards the wash color (see toAirColors)
     */
    uDayColor: IUniform<Vector3>;
    uDuskColor: IUniform<Vector3>;
}

/**
 * stencil value marking pixels covered by the terrain, the shell skips them (the terrain adds its own haze there)
 * the lines use 1 to 3, they are drawn after the shell and may overwrite it
 */
const STENCIL_REF_TERRAIN = 4;

/**
 * the properties that add the haze to the terrain material, spread into the material in jsx
 */
export interface ITerrainMaterialProps extends ITwilightMaterialProps {
    stencilWrite: boolean;
    stencilRef: number;
    stencilFunc: StencilFunc;
    stencilZPass: StencilOp;
}

/**
 * atmosphere as a thin shell above the surface, drawn on its outer surface
 *
 * every pixel gets the length of its line of sight through the air between the outer surface and sea level
 * the haze grows with that length: faint seen from above, strong at the globe's rim and, on the flat version, toward a low horizon
 * the length is computed for a sphere of any radius in a form that stays accurate when the radius gets very large (flat version)
 * the air is lit by the sun at each pixel: blue in daylight, a muted warm tone near the terminator (additive, it never darkens)
 * with the color image washed out, the air takes on the wash color as far as the wash goes, so it matches the base (see toAirColors)
 * under a solar eclipse the sunlit air dims like the land below it (see TwilightShaderUtil.toEclipseDim)
 * at night the air near the ground stays dark, only a thin glowing band at the top of the layer remains (like the airglow seen from orbit)
 * seen at the rim the band's path is longest just above its own lower boundary, so it shows as a faint thin line above a dark gap
 * where the cap has an edge (degS < 180) a line of sight heading outward leaves the layer through its cut side, so its path is limited by the distance to the edge
 * on top the haze fades out toward the edge, the layer would otherwise end in a glowing cut
 *
 * the shell grows with the relief, as the flights and the wind do, so they stay inside the air (see toHeight)
 * the heights are strongly exaggerated, a line of sight near the rim can hit a mountain long before it would reach sea level
 * the path down to sea level would then put the haze of the air behind the mountain on top of it, the mountain looked transparent
 * so the shell is only drawn where no terrain is (the sky beyond the rim and above the horizon), the terrain marks its pixels in the stencil buffer
 * the terrain adds the haze to itself, with the path from where the line enters the shell down to the terrain point it hits
 *
 * @author deprojected
 * @since 06.12.2026
 */
export class AtmosphereShaderUtil {

    /**
     * smallest thickness of the shell, holds while the relief is low, above the flights and the wind there
     */
    static readonly HEIGHT_MIN = 0.025;

    /**
     * altitude in meters of the top of the shell on the terrain's scale, clearly above flights at cruising altitude (up to about 12500 m) and the wind at 250 hPa (about 10400 m)
     */
    static readonly TOP_M = 16500;

    /**
     * haze per shell thickness of path at HEIGHT_MIN, 1 - exp(-density * path / height) is the haze amount (looking straight down: about the density), see toDensity
     */
    static readonly DENSITY = 0.02;

    /**
     * brightness of fully hazed air in full daylight
     */
    static readonly INTENSITY = 0.9;

    /**
     * colors (linear) of the daylight air and of the air near the terminator
     * the dusk color is a muted warm tone at 0.3 of the brightness, a saturated orange looked artificial
     */
    static readonly COLOR_DAY = new Vector3(0.20, 0.45, 1.00);
    static readonly COLOR_DUSK = new Vector3(0.80, 0.52, 0.40).multiplyScalar(0.3);

    /**
     * sine of the sun elevation where the dusk color has turned into the day color (about 9°)
     */
    static readonly DUSK_TO_DAY = 0.15;

    /**
     * thickness of the glowing band at the top of the layer on the night side
     */
    static readonly GLOW_HEIGHT = 0.004;

    /**
     * glow per band thickness of path, 1 - exp(-GLOW_DENSITY * path / GLOW_HEIGHT) is the glow amount (at the rim about 0.5, looking straight down nearly 0)
     */
    static readonly GLOW_DENSITY = 0.015;

    /**
     * color (linear, brightness included) of the glowing band, a faint cool grey
     * it takes over where the sunlit air fades out, so it does not add up in daylight
     */
    static readonly COLOR_NIGHT = new Vector3(0.14, 0.16, 0.20);

    /**
     * width of the edge fade, in degrees of latitude from the south end of the cap (its edge, unless degS is 180)
     */
    static readonly EDGE_FADE_LAT = 20;

    /**
     * degS range below 180 over which the edge fade comes in (no edge on the full globe, a small hole at the south pole just below)
     */
    static readonly EDGE_FADE_DEG_S = 10;

    /**
     * thickness of the shell for a relief (reliefHeight, 0..1), on the scale of the flights, the wind and the clouds (see FlightUtil.toAltitudeH), about 0.04 at full relief
     */
    static toHeight(reliefHeight: number): number {
        return Math.max(AtmosphereShaderUtil.HEIGHT_MIN, FlightUtil.toAltitudeH(AtmosphereShaderUtil.TOP_M, reliefHeight));
    }

    /**
     * haze per shell thickness of path for a thickness of the shell
     * the longest path at the rim, in thicknesses, shrinks with the root of the thickness, the density makes up for it, so the rim keeps its strength
     */
    static toDensity(height: number): number {
        return AtmosphereShaderUtil.DENSITY * Math.sqrt(height / AtmosphereShaderUtil.HEIGHT_MIN);
    }

    /**
     * length of a line of sight through the shell, mirrors atmospherePath() in the shader
     * @param mu cosine between the view direction and the outward normal where the line enters the shell (negative when entering)
     * @param invRadius 1 / radius of the outer surface (0 for a plane)
     * @param height thickness of the shell
     */
    static toPathLength(mu: number, invRadius: number, height: number): number {
        if (mu >= 0) {
            return 0;
        }
        // the inner sphere: t² + 2 R mu t + (R² - (R - h)²) = 0, divided by R², written as t = k / (-mu + sqrt(mu² - k)) with t in units of R
        // with R → ∞ it becomes h / |mu|, the path through a flat layer, without subtracting huge numbers
        const k = height * (2 - height * invRadius) * invRadius;
        const disc = mu * mu - k;
        if (disc > 0) {
            return k / (-mu + Math.sqrt(disc)) / invRadius;
        }
        // misses the inner sphere, leaves through the outer surface again, the chord 2 R |mu|
        return -2 * mu / invRadius;
    }

    /**
     * path limited by the distance to the edge of the cap, mirrors the edge limit in the shader
     * @param path the path through the shell, as from toPathLength
     * @param arcToEdge arc length from the point where the line enters the shell to the edge of the cap
     * @param outward cosine between the view direction and the direction toward the edge along the surface (positive when heading outward)
     * @param edgeFade share of the edge applied, see toEdgeFade, 0 leaves the path unchanged (full globe)
     */
    static toEdgePathLength(path: number, arcToEdge: number, outward: number, edgeFade: number): number {
        if (outward <= 0 || edgeFade <= 0) {
            return path;
        }
        return Math.min(path, arcToEdge / outward / edgeFade);
    }

    /**
     * length of a line of sight inside the glowing band at the top of the shell, mirrors glowPath() in the shader
     * a line that dips into the band and leaves it again on the far side (passing above the ground) crosses it twice, by symmetry the same length each time
     * a line that ends on the ground crosses it once
     * @param height thickness of the shell
     */
    static toGlowPathLength(mu: number, invRadius: number, height: number): number {
        const band = AtmosphereShaderUtil.toPathLength(mu, invRadius, AtmosphereShaderUtil.GLOW_HEIGHT);
        const k = AtmosphereShaderUtil.GLOW_HEIGHT * (2 - AtmosphereShaderUtil.GLOW_HEIGHT * invRadius) * invRadius;
        if (mu * mu - k <= 0) {
            return band; // never reaches the band's lower boundary, the whole chord is inside the band
        }
        const reachesGround = AtmosphereShaderUtil.toPathLength(mu, invRadius, height) < -2 * mu / invRadius;
        return reachesGround ? band : 2 * band;
    }

    /**
     * length of a line of sight from where it enters the shell to a point at the given depth below the outer surface, mirrors terrainPath() in the shader
     * @param cosT cosine between the direction toward the camera and the outward normal at the point (negative when the line has passed its lowest point and rises again)
     * @param depth depth of the point below the outer surface
     * @param invRadius 1 / radius of the outer surface (0 for a plane)
     */
    static toTerrainPathLength(cosT: number, depth: number, invRadius: number): number {
        // the line keeps its distance from the center, R sin(entry) = r sin(point), gives the cosine where it enters the shell
        const r = 1 - depth * invRadius;
        const mu = -Math.sqrt(Math.max(0, 1 - r * r * (1 - cosT * cosT)));
        if (cosT >= 0) {
            // still descending at the point, the first crossing of its depth
            return AtmosphereShaderUtil.toPathLength(mu, invRadius, depth);
        }
        // the line has passed its lowest point, from the entry down to the lowest point and up again
        return (-mu - r * cosT) / invRadius;
    }

    /**
     * the colors of the daylight and the dusk air for a wash of the color image (see BaseStyleShaderUtil): COLOR_DAY and COLOR_DUSK mixed towards the wash color by the wash (0..1)
     * the wash color at the brightness of the day color (its luminance), so the haze keeps its strength, a dark wash color gives air of its hue (black: grey air), not none
     * without wash the colors as they are
     */
    static toAirColors(wash: number, washColor: number): { day: Vector3, dusk: Vector3 } {
        const share = Math.max(0, Math.min(1, wash));
        const { r, g, b } = new Color().setHex(washColor);
        const luminance = (x: number, y: number, z: number) => 0.2126 * x + 0.7152 * y + 0.0722 * z;
        const dayLuminance = luminance(AtmosphereShaderUtil.COLOR_DAY.x, AtmosphereShaderUtil.COLOR_DAY.y, AtmosphereShaderUtil.COLOR_DAY.z);
        const washLuminance = luminance(r, g, b);
        const target = washLuminance > 1e-4 ? new Vector3(r, g, b).multiplyScalar(dayLuminance / washLuminance) : new Vector3(dayLuminance, dayLuminance, dayLuminance);
        const duskLuminance = luminance(AtmosphereShaderUtil.COLOR_DUSK.x, AtmosphereShaderUtil.COLOR_DUSK.y, AtmosphereShaderUtil.COLOR_DUSK.z);
        return {
            day: AtmosphereShaderUtil.COLOR_DAY.clone().lerp(target, share),
            dusk: AtmosphereShaderUtil.COLOR_DUSK.clone().lerp(target.clone().multiplyScalar(duskLuminance / dayLuminance), share),
        };
    }

    static toEdgeFade(degS: number): number {
        return Math.min(1, Math.max(0, (180 - degS) / AtmosphereShaderUtil.EDGE_FADE_DEG_S));
    }

    static createUniforms(twilight: ITwilightUniforms): IAtmosphereUniforms {
        return {
            // shared with the twilight materials
            uSunDir: twilight.uSunDir,
            uMoonPos: twilight.uMoonPos,
            uMoonRadius: twilight.uMoonRadius,
            uSunDistance: twilight.uSunDistance,
            uSunRadius: twilight.uSunRadius,
            uAirHeight: { value: AtmosphereShaderUtil.HEIGHT_MIN },
            uAirDensity: { value: AtmosphereShaderUtil.DENSITY },
            uInvRadius: { value: 1 },
            uEdgeFade: { value: 0 },
            uArcToEdge: { value: Math.PI },
            uAtmosphere: { value: 1 },
            uDayColor: { value: AtmosphereShaderUtil.COLOR_DAY.clone() },
            uDuskColor: { value: AtmosphereShaderUtil.COLOR_DUSK.clone() },
        };
    }

    /**
     * extends the terrain material (already patched with the twilight term) with the haze of the air in front of it
     * the terrain also marks its pixels in the stencil buffer, the shell is not drawn there
     * @param twilight the twilight properties of the terrain material, applied first (the haze uses its uSunDir, geoDirection() and eclipseDim())
     * @param offH offset of the terrain surface before displacement, height above sea level is offH + displacement
     */
    static toTerrainMaterialProps(twilight: ITwilightMaterialProps, uniforms: IAtmosphereUniforms, offH: number): ITerrainMaterialProps {
        return {
            onBeforeCompile: (shader: WebGLProgramParametersWithUniforms) => {
                twilight.onBeforeCompile(shader);
                shader.uniforms.uAirHeight = uniforms.uAirHeight;
                shader.uniforms.uAirDensity = uniforms.uAirDensity;
                shader.uniforms.uInvRadius = uniforms.uInvRadius;
                shader.uniforms.uEdgeFade = uniforms.uEdgeFade;
                shader.uniforms.uArcToEdge = uniforms.uArcToEdge;
                shader.uniforms.uAtmosphere = uniforms.uAtmosphere;
                shader.uniforms.uDayColor = uniforms.uDayColor;
                shader.uniforms.uDuskColor = uniforms.uDuskColor;
                shader.vertexShader = TwilightShaderUtil.replaceOnce(shader.vertexShader, '#include <common>', `#include <common>\n${TERRAIN_VERTEX_PARS}`);
                shader.vertexShader = TwilightShaderUtil.replaceOnce(shader.vertexShader, '#include <project_vertex>', `#include <project_vertex>\n${TERRAIN_VERTEX_MAIN}`);
                // before main, after all declarations (the twilight term declares uSunDir and geoDirection() after <common>)
                shader.fragmentShader = TwilightShaderUtil.replaceOnce(shader.fragmentShader, 'void main() {', `${GLSL_ATMOSPHERE_PARS}\n${terrainFragmentPars(offH)}\nvoid main() {`);
                shader.fragmentShader = TwilightShaderUtil.replaceOnce(shader.fragmentShader, '#include <opaque_fragment>', `#include <opaque_fragment>\n${TERRAIN_FRAGMENT_MAIN}`);
            },
            customProgramCacheKey: () => `${twilight.customProgramCacheKey()}-atmosphere`,
            stencilWrite: true,
            stencilRef: STENCIL_REF_TERRAIN,
            stencilFunc: AlwaysStencilFunc,
            stencilZPass: ReplaceStencilOp,
        };
    }

    static toMaterialParameters(uniforms: IAtmosphereUniforms): ShaderMaterialParameters {
        return {
            uniforms,
            vertexShader: VERTEX_SHADER,
            fragmentShader: FRAGMENT_SHADER,
            transparent: true,
            blending: AdditiveBlending,
            depthTest: true,
            depthWrite: false,
            side: FrontSide,
            // not where the terrain is, it adds its own haze there, see toTerrainMaterialProps
            stencilWrite: true,
            stencilRef: STENCIL_REF_TERRAIN,
            stencilFunc: NotEqualStencilFunc,
        };
    }

}

const VERTEX_SHADER = /* glsl */`
varying vec3 vWorldPos;
varying vec3 vWorldNrm;
varying vec3 vWorldAxis;
varying vec2 vUv;
void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPos.xyz;
    vWorldNrm = normalize(mat3(modelMatrix) * normal);
    vWorldAxis = normalize(mat3(modelMatrix) * vec3(0.0, 1.0, 0.0));
    vUv = uv;
    gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

const f = (value: number) => value.toFixed(5);
const v = (value: Vector3) => `vec3(${f(value.x)}, ${f(value.y)}, ${f(value.z)})`;

/**
 * declarations shared by the shell and the terrain, expects uSunDir, geoDirection() and eclipseDim() to be declared before
 */
const GLSL_ATMOSPHERE_PARS = /* glsl */`
uniform float uAirHeight;
uniform float uAirDensity;
uniform float uInvRadius;
uniform float uEdgeFade;
uniform float uArcToEdge;
uniform vec3 uDayColor;
uniform vec3 uDuskColor;
// path from the outer surface down to the depth h, or through the shell if it never gets that deep, see toPathLength
float atmospherePath(float mu, float h) {
    if (mu >= 0.0) {
        return 0.0;
    }
    float k = h * (2.0 - h * uInvRadius) * uInvRadius;
    float disc = mu * mu - k;
    return disc > 0.0 ? k / (-mu + sqrt(disc)) / uInvRadius : -2.0 * mu / uInvRadius;
}
// distance from a point at arc v along the meridian to the edge of the cap, along dir, see toEdgePathLength
// heading toward the edge of the cap (south along the meridian), a line leaves the layer through its cut side
// the arc to the edge shrinks with v (0 at the edge), dividing by uEdgeFade lets the limit vanish toward the full globe
float atmospherePathToEdge(vec3 dir, vec3 nrm, vec3 axis, float v) {
    vec3 toEdge = -(axis - nrm * dot(nrm, axis));
    float toEdgeLength = length(toEdge);
    float outward = toEdgeLength > 1e-6 ? dot(dir, toEdge / toEdgeLength) : 0.0;
    return outward > 0.0 && uEdgeFade > 0.0 ? uArcToEdge * v / outward / uEdgeFade : 1e10;
}
// light of the air along a path, path in the whole shell, pathGlow in the glowing band at its top
vec3 atmosphereLight(float path, float pathGlow, vec2 uv) {
    float haze = 1.0 - exp(-uAirDensity * path / uAirHeight);
    float glow = 1.0 - exp(-${f(AtmosphereShaderUtil.GLOW_DENSITY)} * pathGlow / ${f(AtmosphereShaderUtil.GLOW_HEIGHT)});

    // sun height at this point: blue air in daylight (or the wash color), a muted warm tone near the terminator, the glowing band at night
    float sinElevation = dot(geoDirection(uv), uSunDir);
    vec3 color = mix(uDuskColor, uDayColor, smoothstep(-0.02, ${f(AtmosphereShaderUtil.DUSK_TO_DAY)}, sinElevation));
    float light = smoothstep(-0.15, 0.05, sinElevation);
    vec3 sunlit = color * haze * ${f(AtmosphereShaderUtil.INTENSITY)} * eclipseDim(uv);
    vec3 night = ${v(AtmosphereShaderUtil.COLOR_NIGHT)} * glow;

    // fade out toward the edge of the cap, v is 0 at its south end
    float edge = mix(1.0, smoothstep(0.0, ${f(AtmosphereShaderUtil.EDGE_FADE_LAT / 180)}, uv.y), uEdgeFade);

    return mix(night, sunlit, light) * edge;
}
`;

const FRAGMENT_SHADER = /* glsl */`
#include <common>
uniform vec3 uSunDir;
varying vec3 vWorldPos;
varying vec3 vWorldNrm;
varying vec3 vWorldAxis;
varying vec2 vUv;
${TwilightShaderUtil.GLSL_GEO_DIRECTION}
${GLSL_ECLIPSE}
${GLSL_ATMOSPHERE_PARS}
// path inside the glowing band at the top, see toGlowPathLength
float glowPath(float mu) {
    float h = ${f(AtmosphereShaderUtil.GLOW_HEIGHT)};
    float band = atmospherePath(mu, h);
    float k = h * (2.0 - h * uInvRadius) * uInvRadius;
    if (mu * mu - k <= 0.0) {
        return band;
    }
    bool reachesGround = atmospherePath(mu, uAirHeight) < -2.0 * mu / uInvRadius;
    return reachesGround ? band : 2.0 * band;
}
void main() {
    vec3 viewDir = normalize(vWorldPos - cameraPosition);
    vec3 nrm = normalize(vWorldNrm);
    float mu = dot(viewDir, nrm);
    float pathToEdge = atmospherePathToEdge(viewDir, nrm, vWorldAxis, vUv.y);
    float path = min(atmospherePath(mu, uAirHeight), pathToEdge);
    float pathGlow = min(glowPath(mu), pathToEdge);
    gl_FragColor = vec4(atmosphereLight(path, pathGlow, vUv), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}
`;

const TERRAIN_VERTEX_PARS = /* glsl */`
varying vec3 vAtmoWorldPos;
varying vec3 vAtmoWorldNrm;
varying vec3 vAtmoWorldAxis;
varying vec2 vAtmoUv;
varying float vAtmoDisplacement;
`;

// after <project_vertex>, transformed is displaced, objectNormal is the normal of the undisplaced sphere
const TERRAIN_VERTEX_MAIN = /* glsl */`
    vAtmoWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
    vAtmoWorldNrm = normalize(mat3(modelMatrix) * objectNormal);
    vAtmoWorldAxis = normalize(mat3(modelMatrix) * vec3(0.0, 1.0, 0.0));
    vAtmoUv = uv;
    #ifdef USE_DISPLACEMENTMAP
        vAtmoDisplacement = texture2D(displacementMap, vDisplacementMapUv).x * displacementScale + displacementBias;
    #else
        vAtmoDisplacement = 0.0;
    #endif
`;

const terrainFragmentPars = (offH: number) => /* glsl */`
uniform float uAtmosphere;
varying vec3 vAtmoWorldPos;
varying vec3 vAtmoWorldNrm;
varying vec3 vAtmoWorldAxis;
varying vec2 vAtmoUv;
varying float vAtmoDisplacement;
// path from where the line of sight enters the shell to the terrain point, see toTerrainPathLength
float terrainPath(float cosT, float depth) {
    float r = 1.0 - depth * uInvRadius;
    float mu = -sqrt(max(0.0, 1.0 - r * r * (1.0 - cosT * cosT)));
    return cosT >= 0.0 ? atmospherePath(mu, depth) : (-mu - r * cosT) / uInvRadius;
}
// the same for the glowing band at the top, the terrain is below the band, the line crosses it once
float terrainGlowPath(float cosT, float depth) {
    float r = 1.0 - depth * uInvRadius;
    float mu = -sqrt(max(0.0, 1.0 - r * r * (1.0 - cosT * cosT)));
    return atmospherePath(mu, ${f(AtmosphereShaderUtil.GLOW_HEIGHT)});
}
vec3 terrainHaze() {
    vec3 toCamera = normalize(cameraPosition - vAtmoWorldPos);
    vec3 nrm = normalize(vAtmoWorldNrm);
    float cosT = clamp(dot(toCamera, nrm), -1.0, 1.0);
    float depth = max(0.0, uAirHeight - (${f(offH)} + vAtmoDisplacement));
    // the line toward the camera leaves the layer through the cut side when the camera is beyond the edge
    float pathToEdge = atmospherePathToEdge(toCamera, nrm, normalize(vAtmoWorldAxis), vAtmoUv.y);
    float path = min(terrainPath(cosT, depth), pathToEdge);
    float pathGlow = min(terrainGlowPath(cosT, depth), pathToEdge);
    return atmosphereLight(path, pathGlow, vAtmoUv);
}
`;

const TERRAIN_FRAGMENT_MAIN = /* glsl */`
    if (uAtmosphere > 0.5) {
        gl_FragColor.rgb += terrainHaze();
    }
`;

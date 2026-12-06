import { AdditiveBlending, FrontSide, IUniform, ShaderMaterialParameters, Vector3 } from "three";
import { TwilightShaderUtil } from "./TwilightShaderUtil";

/**
 * uniforms of the atmosphere material, degS dependent values are updated in place
 */
export interface IAtmosphereUniforms {
    [name: string]: IUniform;
    uSunDir: IUniform<Vector3>;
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
}

/**
 * atmosphere as a thin shell above the surface, drawn on its outer surface
 *
 * every pixel gets the length of its line of sight through the air between the outer surface and sea level
 * the haze grows with that length: faint seen from above, strong at the globe's rim and, on the flat version, toward a low horizon
 * the length is computed for a sphere of any radius in a form that stays accurate when the radius gets very large (flat version)
 * the air is lit by the sun at each pixel: blue in daylight, a muted warm tone near the terminator (additive, it never darkens)
 * at night the air near the ground stays dark, only a thin glowing band at the top of the layer remains (like the airglow seen from orbit)
 * seen at the rim the band's path is longest just above its own lower boundary, so it shows as a faint thin line above a dark gap
 * where the cap has an edge (degS < 180) a line of sight heading outward leaves the layer through its cut side, so its path is limited by the distance to the edge
 * on top the haze fades out toward the edge, the layer would otherwise end in a glowing cut
 *
 * @author deprojected
 * @since 06.12.2026
 */
export class AtmosphereShaderUtil {

    /**
     * thickness of the shell, above the highest displaced terrain (about 0.0155 above sea level)
     */
    static readonly HEIGHT = 0.025;

    /**
     * haze per shell thickness of path, 1 - exp(-DENSITY * path / HEIGHT) is the haze amount (looking straight down: about DENSITY)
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
     */
    static toGlowPathLength(mu: number, invRadius: number): number {
        const band = AtmosphereShaderUtil.toPathLength(mu, invRadius, AtmosphereShaderUtil.GLOW_HEIGHT);
        const k = AtmosphereShaderUtil.GLOW_HEIGHT * (2 - AtmosphereShaderUtil.GLOW_HEIGHT * invRadius) * invRadius;
        if (mu * mu - k <= 0) {
            return band; // never reaches the band's lower boundary, the whole chord is inside the band
        }
        const reachesGround = AtmosphereShaderUtil.toPathLength(mu, invRadius, AtmosphereShaderUtil.HEIGHT) < -2 * mu / invRadius;
        return reachesGround ? band : 2 * band;
    }

    static toEdgeFade(degS: number): number {
        return Math.min(1, Math.max(0, (180 - degS) / AtmosphereShaderUtil.EDGE_FADE_DEG_S));
    }

    static createUniforms(sunDir: IUniform<Vector3>): IAtmosphereUniforms {
        return {
            uSunDir: sunDir, // shared with the twilight materials
            uInvRadius: { value: 1 },
            uEdgeFade: { value: 0 },
            uArcToEdge: { value: Math.PI },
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

const FRAGMENT_SHADER = /* glsl */`
#include <common>
uniform vec3 uSunDir;
uniform float uInvRadius;
uniform float uEdgeFade;
uniform float uArcToEdge;
varying vec3 vWorldPos;
varying vec3 vWorldNrm;
varying vec3 vWorldAxis;
varying vec2 vUv;
${TwilightShaderUtil.GLSL_GEO_DIRECTION}
// path from the outer surface down to the depth h, or through the shell if it never gets that deep, see toPathLength
float atmospherePath(float mu, float h) {
    if (mu >= 0.0) {
        return 0.0;
    }
    float k = h * (2.0 - h * uInvRadius) * uInvRadius;
    float disc = mu * mu - k;
    return disc > 0.0 ? k / (-mu + sqrt(disc)) / uInvRadius : -2.0 * mu / uInvRadius;
}
// path inside the glowing band at the top, see toGlowPathLength
float glowPath(float mu) {
    float h = ${f(AtmosphereShaderUtil.GLOW_HEIGHT)};
    float band = atmospherePath(mu, h);
    float k = h * (2.0 - h * uInvRadius) * uInvRadius;
    if (mu * mu - k <= 0.0) {
        return band;
    }
    bool reachesGround = atmospherePath(mu, ${f(AtmosphereShaderUtil.HEIGHT)}) < -2.0 * mu / uInvRadius;
    return reachesGround ? band : 2.0 * band;
}
void main() {
    vec3 viewDir = normalize(vWorldPos - cameraPosition);
    vec3 nrm = normalize(vWorldNrm);
    float mu = dot(viewDir, nrm);
    float path = atmospherePath(mu, ${f(AtmosphereShaderUtil.HEIGHT)});
    float pathGlow = glowPath(mu);

    // heading toward the edge of the cap (south along the meridian), the line leaves the layer through its cut side
    // the arc to the edge shrinks with v (0 at the edge), dividing by uEdgeFade lets the limit vanish toward the full globe
    vec3 toEdge = -(vWorldAxis - nrm * dot(nrm, vWorldAxis));
    float toEdgeLength = length(toEdge);
    float outward = toEdgeLength > 1e-6 ? dot(viewDir, toEdge / toEdgeLength) : 0.0;
    if (outward > 0.0 && uEdgeFade > 0.0) {
        float pathToEdge = uArcToEdge * vUv.y / outward / uEdgeFade;
        path = min(path, pathToEdge);
        pathGlow = min(pathGlow, pathToEdge);
    }

    float haze = 1.0 - exp(-${f(AtmosphereShaderUtil.DENSITY)} * path / ${f(AtmosphereShaderUtil.HEIGHT)});
    float glow = 1.0 - exp(-${f(AtmosphereShaderUtil.GLOW_DENSITY)} * pathGlow / ${f(AtmosphereShaderUtil.GLOW_HEIGHT)});

    // sun height at this point: blue air in daylight, a muted warm tone near the terminator, the glowing band at night
    float sinElevation = dot(geoDirection(vUv), uSunDir);
    vec3 color = mix(${v(AtmosphereShaderUtil.COLOR_DUSK)}, ${v(AtmosphereShaderUtil.COLOR_DAY)}, smoothstep(-0.02, ${f(AtmosphereShaderUtil.DUSK_TO_DAY)}, sinElevation));
    float light = smoothstep(-0.15, 0.05, sinElevation);
    vec3 sunlit = color * haze * ${f(AtmosphereShaderUtil.INTENSITY)};
    vec3 night = ${v(AtmosphereShaderUtil.COLOR_NIGHT)} * glow;

    // fade out toward the edge of the cap, v is 0 at its south end
    float edge = mix(1.0, smoothstep(0.0, ${f(AtmosphereShaderUtil.EDGE_FADE_LAT / 180)}, vUv.y), uEdgeFade);

    gl_FragColor = vec4(mix(night, sunlit, light) * edge, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}
`;

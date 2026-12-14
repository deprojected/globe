import { Mesh, MeshStandardMaterial, PMREMGenerator, Texture, WebGLProgramParametersWithUniforms, WebGLRenderer } from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { TwilightShaderUtil } from "./TwilightShaderUtil";

/**
 * a glossy coat over the globe, like the varnish of a globe on a desk: a clear coat reflecting the standard studio environment of three.js (RoomEnvironment), darkened
 * its walls and boxes are made dark, its light panels kept, so the coat shows bright highlights without veiling the colors (and the lines on the globe keep their contrast)
 * the coat is a shell of its own at sea level, black and screened onto what is below (see GlobeComponent), drawn after the ground and all that lies on it (lines, names on the ground, flight markers),
 * so the highlights lie over these too, like varnish over the printed map; the leader labels float above it
 * the coat only adds its reflection (see patchCoatShader), the colors below stay as the lights give them
 *
 * @author deprojected
 * @since 12.12.2026
 */
export class GlossUtil {

    /**
     * the coat: fully on, nearly smooth, so the room is reflected crisply, strongest towards the rim (Fresnel)
     */
    static readonly CLEARCOAT = 1.0;
    static readonly CLEARCOAT_ROUGHNESS = 0.06;
    /**
     * brightness of the reflected room, the studio is bright, at full strength it veils the colors towards the rim (the lights are kept low for the day mode, see ViewLightComponent)
     */
    static readonly ENVIRONMENT_INTENSITY = 0.8;
    /**
     * share of their brightness the studio's walls and boxes keep (their color), its light panels stay as they are
     */
    static readonly ROOM_DARKEN = 0.12;
    /**
     * blur of the room (sigma, radians) before it is prefiltered, softens the edges of its walls, boxes and light panels in the coat's reflection
     */
    static readonly ENVIRONMENT_BLUR = 0.04;
    /**
     * on a dark base (see BaseStyleShaderUtil.toDarkness) the highlights stand out much more than on a bright one, they are softened there:
     * the coat gets rougher, so the light panels and the light's highlight spread into a wider, dimmer sheen (they are far brighter than white, dimming alone leaves them white), the coat gets thinner and the room dimmer
     * the added roughness, the share of the coat and the share of the room's brightness taken away on a fully dark base
     */
    static readonly DARK_ROUGHNESS = 0.3;
    static readonly DARK_THIN = 0.7;
    static readonly DARK_DIM = 0.4;
    /**
     * render order of the coat: after the ground, its lines, names, points and the flight markers (up to ~5.1), before the leader labels (10)
     */
    static readonly RENDER_ORDER = 6;
    /**
     * how far (scene units, the globe's radius is 1) the coat's depth is moved towards the camera, so it passes the depth test over everything on the ground, mountains and their lines included
     * its shape on screen stays that of the sea level shell, things farther above the globe (the moon) still hide it
     */
    static readonly DEPTH_LIFT = 0.06;

    static toClearcoat(darkness: number): number {
        return GlossUtil.CLEARCOAT * (1 - GlossUtil.DARK_THIN * darkness);
    }

    static toClearcoatRoughness(darkness: number): number {
        return GlossUtil.CLEARCOAT_ROUGHNESS + GlossUtil.DARK_ROUGHNESS * darkness;
    }

    static toEnvironmentIntensity(darkness: number): number {
        return GlossUtil.ENVIRONMENT_INTENSITY * (1 - GlossUtil.DARK_DIM * darkness);
    }

    /**
     * the environment as a prefiltered map (PMREM), created once per renderer, the room's geometry is disposed after
     */
    static createEnvironment(renderer: WebGLRenderer): Texture {
        const generator = new PMREMGenerator(renderer);
        const room = new RoomEnvironment();
        // the walls and boxes are lit by the room's point light, the light panels shine by themselves (emissive), darker walls and boxes leave the panels bright
        const darkened = new Set<MeshStandardMaterial>();
        room.traverse(object => {
            if (object instanceof Mesh && object.material instanceof MeshStandardMaterial && !darkened.has(object.material)) {
                object.material.color.multiplyScalar(GlossUtil.ROOM_DARKEN);
                darkened.add(object.material);
            }
        });
        const target = generator.fromScene(room, GlossUtil.ENVIRONMENT_BLUR);
        room.dispose();
        generator.dispose();
        return target.texture;
    }

    /**
     * the environment lights neither the coat's (black) surface nor its base reflection, only the clear coat reflects it
     * its depth is lifted towards the camera (see DEPTH_LIFT), so lines and names on the ground do not hide it
     */
    static patchCoatShader(shader: WebGLProgramParametersWithUniforms): void {
        shader.vertexShader = TwilightShaderUtil.replaceOnce(shader.vertexShader, '#include <project_vertex>', `#include <project_vertex>
${VERTEX_MAIN}`);
        shader.fragmentShader = TwilightShaderUtil.replaceOnce(shader.fragmentShader, '#include <lights_fragment_maps>', `#include <lights_fragment_maps>
${FRAGMENT_MAIN}`);
    }

}

const VERTEX_MAIN = /* glsl */`
    vec4 glossLifted = projectionMatrix * vec4( mvPosition.xy, mvPosition.z + ${GlossUtil.DEPTH_LIFT.toFixed(4)}, 1.0 );
    gl_Position.z = glossLifted.z / glossLifted.w * gl_Position.w;
`;

const FRAGMENT_MAIN = /* glsl */`
#ifdef USE_ENVMAP
    #if defined( RE_IndirectDiffuse )
        iblIrradiance = vec3( 0.0 );
    #endif
    #if defined( RE_IndirectSpecular )
        radiance = vec3( 0.0 );
    #endif
#endif
`;

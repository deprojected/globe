import { Mesh, MeshStandardMaterial, PMREMGenerator, Texture, WebGLProgramParametersWithUniforms, WebGLRenderer } from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { TwilightShaderUtil } from "./TwilightShaderUtil";

/**
 * a glossy coat over the globe, like the varnish of a globe on a desk: a clear coat reflecting the standard studio environment of three.js (RoomEnvironment), darkened
 * its walls and boxes are made dark, its light panels kept, so the coat shows bright highlights without veiling the colors (and the lines on the globe keep their contrast)
 * the environment only shows in the coat's reflection, it adds no light to the surface below (see patchTerrainShader), so the colors stay as the lights give them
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
     * on a dark base (see BaseStyleShaderUtil.toDarkness) the highlights stand out much more than on a bright one, they are softened there:
     * the coat gets rougher, so the light panels and the light's highlight spread into a wider, dimmer sheen (they are far brighter than white, dimming alone leaves them white), the coat gets thinner and the room dimmer
     * the added roughness, the share of the coat and the share of the room's brightness taken away on a fully dark base
     */
    static readonly DARK_ROUGHNESS = 0.3;
    static readonly DARK_THIN = 0.7;
    static readonly DARK_DIM = 0.4;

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
        const target = generator.fromScene(room, 0.04);
        room.dispose();
        generator.dispose();
        return target.texture;
    }

    /**
     * the environment lights neither the surface (diffuse) nor its base reflection (the land has no specular reflection, see GlobeComponent), only the clear coat reflects it
     */
    static patchTerrainShader(shader: WebGLProgramParametersWithUniforms): void {
        shader.fragmentShader = TwilightShaderUtil.replaceOnce(shader.fragmentShader, '#include <lights_fragment_maps>', `#include <lights_fragment_maps>
${FRAGMENT_MAIN}`);
    }

}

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

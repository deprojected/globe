import { Color, IUniform, WebGLProgramParametersWithUniforms } from "three";
import { TwilightShaderUtil } from "./TwilightShaderUtil";

export interface IBaseStyleUniforms {
    /**
     * 0: the color image as it is, 1: faint (desaturated, mixed towards the wash color)
     */
    uWash: IUniform<number>;
    /**
     * the color the image is washed out towards, white by default (linear, as set by Color.setHex)
     */
    uWashColor: IUniform<Color>;
}

/**
 * share of saturation removed and share of the way to the wash color at full wash
 */
const WASH_DESATURATE = 0.6;
const WASH_LIGHTEN = 0.7;

/**
 * a declaration of the displacement map in the fragment shader, shared by the patches that read the depth (see GroundFillUtil), declared once whatever the order
 */
export const DISPLACEMENT_FRAGMENT_PARS = /* glsl */`
#if defined( USE_DISPLACEMENTMAP ) && !defined( TERRAIN_DISPLACEMENT_FRAGMENT )
    #define TERRAIN_DISPLACEMENT_FRAGMENT
    uniform sampler2D displacementMap;
#endif
`;

/**
 * a calmer style of the land's color image: washed out towards a faint base of the wash color (white: bright, dark: dark)
 * applied to the color image only, before the polygon fills and the lighting, so fills keep their colors and the ground is shaded as before
 *
 * @author deprojected
 * @since 12.12.2026
 */
export class BaseStyleShaderUtil {

    /**
     * 0..1, how dark the washed base is: 0 without wash or with a white wash color, 1 for a black one at full wash (the gloss is softened by it, see GlossUtil)
     * how far the wash goes (wash, 0..1) times how dark its color is (1 - its perceived luma, from the srgb components)
     */
    static toDarkness(wash: number, washColor: number): number {
        const luma = (0.2126 * ((washColor >> 16) & 0xff) + 0.7152 * ((washColor >> 8) & 0xff) + 0.0722 * (washColor & 0xff)) / 255;
        return Math.max(0, Math.min(1, wash)) * (1 - luma);
    }

    static createUniforms(): IBaseStyleUniforms {
        return {
            uWash: { value: 0 },
            uWashColor: { value: new Color(0xffffff) },
        };
    }

    /**
     * to be applied after the ground fill (see GroundFillUtil.patchTerrainShader): both insert after the color map, the last one inserted runs first
     */
    static patchTerrainShader(shader: WebGLProgramParametersWithUniforms, uniforms: IBaseStyleUniforms): void {
        Object.assign(shader.uniforms, uniforms);
        shader.fragmentShader = TwilightShaderUtil.replaceOnce(shader.fragmentShader, '#include <map_fragment>', `#include <map_fragment>
${FRAGMENT_MAIN}`);
        shader.fragmentShader = TwilightShaderUtil.replaceOnce(shader.fragmentShader, '#include <common>', `#include <common>
${FRAGMENT_PARS}`);
    }

}

const FRAGMENT_PARS = /* glsl */`
uniform float uWash;
uniform vec3 uWashColor;
`;

const FRAGMENT_MAIN = /* glsl */`
#ifdef USE_MAP
    if ( uWash > 0.0 ) {
        float baseLuma = dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
        diffuseColor.rgb = mix( diffuseColor.rgb, vec3( baseLuma ), uWash * ${WASH_DESATURATE.toFixed(4)} );
        diffuseColor.rgb = mix( diffuseColor.rgb, uWashColor, uWash * ${WASH_LIGHTEN.toFixed(4)} );
    }
#endif
`;

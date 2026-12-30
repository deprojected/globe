import { Color, DataTexture, IUniform, LinearFilter, LinearMipmapLinearFilter, RedFormat, RepeatWrapping, Texture, WebGLProgramParametersWithUniforms } from "three";
import { TwilightShaderUtil } from "./TwilightShaderUtil";

export interface IWaterlineUniforms {
    /**
     * 0..1, 0 for no lines
     */
    uWaterlineOpacity: IUniform<number>;
    uWaterlineColor: IUniform<Color>;
    /**
     * the distance to the coast, see WaterlineUtil.PATH
     */
    uWaterlineMap: IUniform<Texture>;
}

/**
 * the opacity of the outermost line, that of the first is 1
 */
const LAST_OPACITY = 0.3;

/**
 * the waterlines of engraved maps: fine lines along the coasts, one after the other out to sea, farther apart and fainter the farther out
 *
 * they are not geometry but drawn into the ground by its shader, where the distance to the coast is that of a line, so they are one pixel wide however close the camera is
 * the distances come from an image made by scripts/build-coast-distance.mjs, which leaves out small islands and lakes
 *
 * @author deprojected
 * @since 30.12.2026
 */
export class WaterlineUtil {

    /**
     * 8 bit gray, the distance to the coast from FROM_KM (0) to TO_KM (255), negative on land, so the coast is not a step
     */
    static readonly PATH = 'images/coast_distance.png';
    static readonly FROM_KM = -40;
    static readonly TO_KM = 340;

    /**
     * the distances of the lines from the coast, each gap wider than the one before
     */
    static readonly LINES_KM = [25, 60, 105, 160, 225, 300];

    /**
     * the opacity of a line by its index, falling evenly to LAST_OPACITY
     */
    static toLineOpacity(index: number): number {
        return 1 - (1 - LAST_OPACITY) * index / (WaterlineUtil.LINES_KM.length - 1);
    }

    /**
     * one channel is enough, the image is gray
     */
    static prepareTexture(texture: Texture, anisotropy: number): void {
        texture.format = RedFormat;
        texture.minFilter = LinearMipmapLinearFilter;
        texture.magFilter = LinearFilter;
        texture.wrapS = RepeatWrapping;
        texture.anisotropy = anisotropy;
        texture.needsUpdate = true;
    }

    static createUniforms(): IWaterlineUniforms {
        const empty = new DataTexture(new Uint8Array(4), 1, 1);
        empty.needsUpdate = true;
        return {
            uWaterlineOpacity: { value: 0 },
            uWaterlineColor: { value: new Color(0xffffff) },
            uWaterlineMap: { value: empty },
        };
    }

    /**
     * to be applied before the ground fill: the last one inserted runs first, so the lines lie over the fills, the tints and the wash, like print
     */
    static patchTerrainShader(shader: WebGLProgramParametersWithUniforms, uniforms: IWaterlineUniforms): void {
        Object.assign(shader.uniforms, uniforms);
        shader.fragmentShader = TwilightShaderUtil.replaceOnce(shader.fragmentShader, '#include <map_fragment>', `#include <map_fragment>
${FRAGMENT_MAIN}`);
        shader.fragmentShader = TwilightShaderUtil.replaceOnce(shader.fragmentShader, '#include <common>', `#include <common>
${FRAGMENT_PARS}`);
    }

}

const { FROM_KM, TO_KM, LINES_KM } = WaterlineUtil;

const FRAGMENT_PARS = /* glsl */`
uniform float uWaterlineOpacity;
uniform vec3 uWaterlineColor;
uniform sampler2D uWaterlineMap;

// a line at a distance, one pixel wide, fading where the gap to the next one towards the coast gets too narrow on screen to tell them apart
float toWaterline( const in float km, const in float pixelKm, const in float lineKm, const in float gapKm ) {
    return clamp( 1.0 - abs( km - lineKm ) / pixelKm, 0.0, 1.0 ) * smoothstep( 1.5, 3.5, gapKm / pixelKm );
}
`;

const FRAGMENT_MAIN = /* glsl */`
#ifdef USE_MAP
    if ( uWaterlineOpacity > 0.0 ) {
        float coastKm = mix( ${FROM_KM.toFixed(1)}, ${TO_KM.toFixed(1)}, texture2D( uWaterlineMap, vMapUv ).r );
        float coastPixel = max( length( vec2( dFdx( coastKm ), dFdy( coastKm ) ) ), 1e-3 );
        float waterline = 0.0;
${LINES_KM.map((km, i) => `        waterline = max( waterline, ${WaterlineUtil.toLineOpacity(i).toFixed(3)} * toWaterline( coastKm, coastPixel, ${km.toFixed(1)}, ${(km - (LINES_KM[i - 1] ?? 0)).toFixed(1)} ) );`).join('\n')}
        diffuseColor.rgb = mix( diffuseColor.rgb, uWaterlineColor, waterline * uWaterlineOpacity );
    }
#endif
`;

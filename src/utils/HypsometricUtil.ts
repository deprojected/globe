import { Color, DataTexture, IUniform, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGFormat, Texture, UnsignedByteType, WebGLProgramParametersWithUniforms } from "three";
import { ElevationUtil } from "./ElevationUtil";
import { IGrayImage } from "./PngUtil";
import { ReliefUtil } from "./ReliefUtil";
import { TwilightShaderUtil } from "./TwilightShaderUtil";

export interface IHypsometricUniforms {
    /**
     * 0: the ground as it is, 1: the tints alone
     */
    uTintOpacity: IUniform<number>;
    /**
     * see HypsometricUtil.toTexels
     */
    uTintMap: IUniform<Texture>;
    /**
     * the classes from the deepest up (linear, as set by Color.setHex)
     */
    uTintColors: IUniform<Color[]>;
    /**
     * see HypsometricUtil.ICE_COLOR
     */
    uTintIce: IUniform<Color>;
}

/**
 * a step of the tints, from its lower bound (meters above sea level) up to that of the next one
 */
export interface ITintClass {
    from: number;
    color: number;
}

/**
 * the deepest and the highest elevation of the image, rounded outwards (see ElevationUtil)
 */
const BOTTOM = -8000;
const TOP = 6500;

/**
 * how elevation is colored as in a physical atlas: a few steps, green lowlands over yellow and brown to white, lighter blues towards the coasts
 *
 * the elevation goes into the shader as a position on the scale of the classes, so 8 bits are enough for sharp steps in the lowlands too (the globe's displacement map has steps of 56 m)
 * with it goes the water mask, so the coast is that of the water and land below sea level is not drawn as sea
 * the ice of antarctica and greenland is white at any height, it is found in the globe's color image, where it is the only thing that is bright there, so it needs no data of its own
 *
 * @author deprojected
 * @since 30.12.2026
 */
export class HypsometricUtil {

    /**
     * from the deepest up, a bound at sea level
     */
    static readonly CLASSES: ITintClass[] = [
        { from: BOTTOM, color: 0x4f8fc0 },
        { from: -6000, color: 0x6ca7d2 },
        { from: -4000, color: 0x8dbfe2 },
        { from: -2000, color: 0xb0d6ef },
        { from: -200, color: 0xd3eaf7 },
        { from: 0, color: 0x8fc27d },
        { from: 200, color: 0xc3da8c },
        { from: 500, color: 0xf7e79c },
        { from: 1000, color: 0xe8c585 },
        { from: 2000, color: 0xcf9a5f },
        { from: 3000, color: 0xaa7046 },
        { from: 5000, color: 0xf6f2ec },
    ];

    /**
     * the ice sheets of antarctica and greenland with their shelves
     */
    static readonly ICE_COLOR = 0xf7fafc;

    /**
     * the index of the lowest class of the land
     */
    static readonly SEA_LEVEL_CLASS = HypsometricUtil.CLASSES.findIndex(({ from }) => from === 0);

    /**
     * the position of an elevation on the scale of the classes: the index of its class and how far it is towards the next one, 0..CLASSES.length
     */
    static toPosition(meters: number): number {
        const { CLASSES } = HypsometricUtil;
        const clamped = Math.max(BOTTOM, Math.min(TOP, meters));
        let index = CLASSES.length - 1;
        while (CLASSES[index].from > clamped) {
            index--;
        }
        const { from } = CLASSES[index];
        const to = CLASSES[index + 1]?.from ?? TOP;
        return index + (clamped - from) / (to - from);
    }

    /**
     * two bytes per pixel, rows from the south as a texture without flipY expects them: the position on the scale of the classes, and the water (255 on water, 0 on land)
     * @param water the water mask of the same size, rows from the north
     */
    static toTexels(image: IGrayImage, water: Uint8Array): Uint8Array<ArrayBuffer> {
        const { width, height, data } = image;
        const { CLASSES } = HypsometricUtil;
        // per sample, there are fewer of them than pixels
        const positions = new Uint8Array(65536);
        for (let sample = 0; sample < positions.length; sample++) {
            positions[sample] = Math.round(HypsometricUtil.toPosition(ElevationUtil.toMeters(sample)) / CLASSES.length * 255);
        }
        const texels = new Uint8Array(width * height * 2);
        for (let y = 0; y < height; y++) {
            const row = y * width;
            const out = (height - 1 - y) * width * 2;
            for (let x = 0; x < width; x++) {
                texels[out + x * 2] = positions[data[row + x]];
                texels[out + x * 2 + 1] = water[row + x];
            }
        }
        return texels;
    }

    /**
     * the water mask from the alpha of the specular image (1 on water), read in strips, so no canvas of the whole image is needed
     */
    static readWater(specular: CanvasImageSource & { width: number, height: number }, width: number, height: number): Uint8Array {
        const STRIP = 128;
        const water = new Uint8Array(width * height);
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = STRIP;
        const context = canvas.getContext('2d', { willReadFrequently: true })!;
        for (let y = 0; y < height; y += STRIP) {
            context.clearRect(0, 0, width, STRIP);
            context.drawImage(specular, 0, -y, width, height);
            const rows = Math.min(STRIP, height - y);
            const { data } = context.getImageData(0, 0, width, rows);
            for (let i = 0; i < width * rows; i++) {
                water[y * width + i] = data[i * 4 + 3];
            }
        }
        canvas.width = 0;
        canvas.height = 0;
        return water;
    }

    /**
     * @param maxSize the longest side of the texture
     */
    static toTexture(image: IGrayImage, specular: CanvasImageSource & { width: number, height: number }, maxSize: number): DataTexture {
        const fitted = ReliefUtil.toFitted(image, maxSize);
        const { width, height } = fitted;
        const texture = new DataTexture(HypsometricUtil.toTexels(fitted, HypsometricUtil.readWater(specular, width, height)), width, height, RGFormat, UnsignedByteType);
        texture.minFilter = LinearMipmapLinearFilter;
        texture.magFilter = LinearFilter;
        texture.generateMipmaps = true;
        texture.wrapS = RepeatWrapping;
        texture.needsUpdate = true;
        return texture;
    }

    static createUniforms(): IHypsometricUniforms {
        const empty = new DataTexture(new Uint8Array(4), 1, 1);
        empty.needsUpdate = true;
        return {
            uTintOpacity: { value: 0 },
            uTintMap: { value: empty },
            uTintColors: { value: HypsometricUtil.CLASSES.map(({ color }) => new Color(color)) },
            uTintIce: { value: new Color(HypsometricUtil.ICE_COLOR).multiplyScalar(ICE_GAIN) },
        };
    }

    /**
     * to be applied after the ground fill and before the wash (see BaseStyleShaderUtil): the last one inserted runs first, so the tints are not washed out and the fills lie over them
     */
    static patchTerrainShader(shader: WebGLProgramParametersWithUniforms, uniforms: IHypsometricUniforms): void {
        Object.assign(shader.uniforms, uniforms);
        shader.fragmentShader = TwilightShaderUtil.replaceOnce(shader.fragmentShader, '#include <map_fragment>', `#include <map_fragment>
${FRAGMENT_MAIN}`);
        shader.fragmentShader = TwilightShaderUtil.replaceOnce(shader.fragmentShader, '#include <common>', `#include <common>
${FRAGMENT_PARS}`);
    }

}

const COUNT = HypsometricUtil.CLASSES.length;
const SEA_LEVEL = HypsometricUtil.SEA_LEVEL_CLASS;

/**
 * how bright (linear, the darkest channel) the image is where there is ice: far above rock and sea, below ice in the shade
 */
const ICE_LIGHT = 0.26;

/**
 * the ice is made brighter than white: lit as the other colors are, white comes out as a gray not far from that of the shallow sea
 */
const ICE_GAIN = 1.8;

const FRAGMENT_PARS = /* glsl */`
uniform float uTintOpacity;
uniform sampler2D uTintMap;
uniform vec3 uTintColors[ ${COUNT} ];
uniform vec3 uTintIce;

// the color of a position among the classes first..last, the steps between them one pixel wide
vec3 toTint( const in float position, const in float pixel, const in int first, const in int last ) {
    float bound = floor( position + 0.5 );
    int above = int( bound );
    float share = clamp( ( position - bound ) / max( pixel, 1e-4 ) + 0.5, 0.0, 1.0 );
    return mix( uTintColors[ clamp( above - 1, first, last ) ], uTintColors[ clamp( above, first, last ) ], share );
}

// whether a place (degrees) belongs to greenland: the limits run through the sea around it, along the straits to ellesmere and baffin island and to iceland
bool isGreenland( const in float lon, const in float lat ) {
    float west = -74.0 + ( lat > 78.3 ? ( lat - 78.3 ) * 3.6 : min( ( 78.3 - lat ) * 1.38, 17.0 ) );
    float east = lat > 68.0 ? -10.0 : -25.0;
    return lat > 59.0 && lon > west && lon < east;
}
`;

const FRAGMENT_MAIN = /* glsl */`
#ifdef USE_MAP
    if ( uTintOpacity > 0.0 ) {
        vec2 tintTexel = texture2D( uTintMap, vMapUv ).rg;
        float tintPosition = tintTexel.r * ${COUNT.toFixed(1)};
        float tintPixel = fwidth( tintPosition );
        float tintCoast = clamp( fwidth( tintTexel.g ), 0.01, 0.5 );
        vec3 tint = mix(
            toTint( tintPosition, tintPixel, ${SEA_LEVEL}, ${COUNT - 1} ),
            toTint( tintPosition, tintPixel, 0, ${SEA_LEVEL - 1} ),
            smoothstep( 0.5 - tintCoast, 0.5 + tintCoast, tintTexel.g )
        );
        // the image itself, diffuseColor is washed already
        vec3 iceTexel = texture2D( map, vMapUv ).rgb;
        float iceLight = min( iceTexel.r, min( iceTexel.g, iceTexel.b ) );
        float iceEdge = clamp( fwidth( iceLight ), 0.01, ${ICE_LIGHT} );
        float ice = smoothstep( ${ICE_LIGHT} - iceEdge, ${ICE_LIGHT} + iceEdge, iceLight );
        float iceLat = vMapUv.y * 180.0 - 90.0;
        if ( iceLat < -60.0 ) {
            // the land of antarctica as a whole, the coasts of the image and of the water differ a little
            ice = max( ice, 1.0 - smoothstep( 0.5 - tintCoast, 0.5 + tintCoast, tintTexel.g ) );
        } else if ( !isGreenland( vMapUv.x * 360.0 - 180.0, iceLat ) ) {
            ice = 0.0;
        }
        tint = mix( tint, uTintIce, ice );
        diffuseColor.rgb = mix( diffuseColor.rgb, tint, uTintOpacity );
    }
#endif
`;

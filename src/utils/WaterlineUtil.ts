import { Color, DataTexture, IUniform, LinearFilter, LinearMipmapLinearFilter, RedFormat, RepeatWrapping, Texture, WebGLProgramParametersWithUniforms } from "three";
import { GreatCircleUtil } from "./GreatCircleUtil";
import { GroundFillUtil } from "./GroundFillUtil";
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
    /**
     * 1 for hatching in place of the lines
     */
    uHatched: IUniform<number>;
    /**
     * where there is land, see WaterlineUtil.toLandTexture
     */
    uLandMap: IUniform<Texture>;
}

/**
 * the opacity of the outermost line, that of the first is 1
 */
const LAST_OPACITY = 0.3;

/**
 * the rows of the hatching: about this many pixels apart, down to a distance on the ground, beyond that they grow with the ground
 */
const ROW_PX = 4.5;
const MIN_ROW_KM = 6;
/**
 * the length of its strokes, in pixels, at least and at most so long on the ground
 */
const STROKE_PX = 19;
const MIN_STROKE_KM = 90;
const MAX_STROKE_KM = 310;
/**
 * the lengths of neighbouring strokes differ by this share, over about this distance along a row, so they look drawn by hand
 */
const UNEVEN = 0.55;
const UNEVEN_KM = 90;
/**
 * a pixel with less land than this counts as sea, more than an antialiased border between two countries leaves open
 */
const SEA_COVERAGE = 100;

/**
 * the waterlines of engraved maps: fine lines along the coasts, one after the other out to sea, farther apart and fainter the farther out
 * or, as on older maps, hatching: short strokes from the coast out to sea, all along the parallels, with a thin line along the coast itself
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
     * where there is land, from the polygons of the countries (geojson, the lakes are cut out of them): 0 at sea, 255 on land, between them along the coasts
     * the hatching starts there and not at a distance of 0, as the image of the distances is too coarse, so it fits the fills, which are drawn from the same polygons in the same way
     * @param context of a canvas of that size, kept on the cpu
     */
    static drawLand(context: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D, countries: any, width: number, height: number): Uint8Array<ArrayBuffer> {
        context.fillStyle = '#ffffff';
        (countries?.features ?? []).forEach(({ geometry }: any) => {
            const polygons = geometry?.type === 'Polygon' ? [geometry.coordinates] : geometry?.type === 'MultiPolygon' ? geometry.coordinates : [];
            polygons.forEach((rings: any) => {
                // three copies, as the polygons run on past the edges of the image (see GroundFillUtil.addPolygonPath)
                [-width, 0, width].forEach(offsetX => {
                    context.beginPath();
                    GroundFillUtil.addPolygonPath(context, rings, width, height, offsetX);
                    context.fill('evenodd');
                });
            });
        });
        const land = new Uint8Array(width * height);
        // in strips, the whole image at once takes four times the memory of the mask
        const rows = 256;
        for (let y = 0; y < height; y += rows) {
            const { data } = context.getImageData(0, y, width, Math.min(rows, height - y));
            for (let i = 0; i < data.length / 4; i++) {
                land[y * width + i] = data[i * 4 + 3];
            }
        }
        // neighbours share a border: where both cover half a pixel, the canvas adds them up to three quarters, which is land all the same
        return WaterlineUtil.closeBorders(land, width, height);
    }

    /**
     * land that is not full but has no sea around it is a border between two countries, not a coast
     */
    static closeBorders(land: Uint8Array<ArrayBuffer>, width: number, height: number): Uint8Array<ArrayBuffer> {
        const closed = land.slice();
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                const i = y * width + x;
                if (land[i] === 0 || land[i] === 255) {
                    continue;
                }
                let sea = false;
                for (let dy = -1; dy <= 1 && !sea; dy++) {
                    const row = Math.max(0, Math.min(height - 1, y + dy)) * width;
                    for (let dx = -1; dx <= 1; dx++) {
                        sea ||= land[row + (x + dx + width) % width] < SEA_COVERAGE;
                    }
                }
                closed[i] = sea ? land[i] : 255;
            }
        }
        return closed;
    }

    static toLandTexture(land: Uint8Array<ArrayBuffer>, width: number, height: number, anisotropy: number): DataTexture {
        const texture = new DataTexture(land, width, height, RedFormat);
        texture.flipY = true;
        texture.unpackAlignment = 1;
        texture.generateMipmaps = true;
        WaterlineUtil.prepareTexture(texture, anisotropy);
        return texture;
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
            uHatched: { value: 0 },
            uLandMap: { value: empty },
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
const EARTH_KM = GreatCircleUtil.EARTH_RADIUS_KM;

const FRAGMENT_PARS = /* glsl */`
uniform float uWaterlineOpacity;
uniform vec3 uWaterlineColor;
uniform sampler2D uWaterlineMap;
uniform float uHatched;
uniform sampler2D uLandMap;

// a line at a distance, one pixel wide, fading where the gap to the next one towards the coast gets too narrow on screen to tell them apart
float toWaterline( const in float km, const in float pixelKm, const in float lineKm, const in float gapKm ) {
    return clamp( 1.0 - abs( km - lineKm ) / pixelKm, 0.0, 1.0 ) * smoothstep( 1.5, 3.5, gapKm / pixelKm );
}

float toHatchNoise( const in float x, const in float row ) {
    vec2 cell = vec2( floor( x ), row );
    vec2 ends = fract( sin( vec2( dot( cell, vec2( 127.1, 311.7 ) ), dot( cell + vec2( 1.0, 0.0 ), vec2( 127.1, 311.7 ) ) ) ) * 43758.5453 );
    return mix( ends.x, ends.y, smoothstep( 0.0, 1.0, fract( x ) ) );
}

// the rows a distance apart: the strokes from the coast out to sea, thinner towards their ends
float toHatching( const in float northKm, const in float lon, const in float seaKm, const in float pixelKm, const in float gapKm, const in float strokeKm ) {
    float row = floor( northKm / gapKm + 0.5 );
    float rowKm = row * gapKm;
    // by the place of the row and not its number, so a stroke stays as it is when rows come in between
    float along = lon * ${EARTH_KM.toFixed(1)} * cos( rowKm / ${EARTH_KM.toFixed(1)} ) / ${UNEVEN_KM.toFixed(1)};
    float share = seaKm / ( strokeKm * ( 1.0 - ${UNEVEN.toFixed(3)} * toHatchNoise( along, floor( rowKm / ${MIN_ROW_KM.toFixed(1)} + 0.5 ) ) ) );
    float halfWidth = max( 0.65, 0.07 * gapKm / pixelKm ) * ( 1.0 - 0.5 * clamp( share, 0.0, 1.0 ) );
    return clamp( halfWidth + 0.5 - abs( northKm - rowKm ) / pixelKm, 0.0, 1.0 ) * ( 1.0 - smoothstep( 0.96, 1.0, share ) );
}
`;

const FRAGMENT_MAIN = /* glsl */`
#ifdef USE_MAP
    if ( uWaterlineOpacity > 0.0 && uHatched > 0.5 ) {
        float land = texture2D( uLandMap, vMapUv ).r;
        // the distance to the middle of the coast in pixels, far where the mask is even
        float coastAt = ( land - 0.5 ) / max( length( vec2( dFdx( land ), dFdy( land ) ) ), 0.02 );
        float seaKm = max( mix( ${FROM_KM.toFixed(1)}, ${TO_KM.toFixed(1)}, texture2D( uWaterlineMap, vMapUv ).r ), 0.0 );
        float northKm = ( vMapUv.y - 0.5 ) * PI * ${EARTH_KM.toFixed(1)};
        float hatchPixel = max( length( vec2( dFdx( northKm ), dFdy( northKm ) ) ), 1e-3 );
        // rows twice as far apart from one step to the next, those in between fade as the ground gets farther away
        float hatchStep = max( log2( ${ROW_PX.toFixed(1)} * hatchPixel / ${MIN_ROW_KM.toFixed(1)} ), 0.0 );
        float gapKm = ${MIN_ROW_KM.toFixed(1)} * exp2( floor( hatchStep ) );
        float strokeKm = clamp( ${STROKE_PX.toFixed(1)} * hatchPixel, ${MIN_STROKE_KM.toFixed(1)}, ${MAX_STROKE_KM.toFixed(1)} );
        float hatchLon = ( vMapUv.x - 0.5 ) * PI2;
        float hatching = max( toHatching( northKm, hatchLon, seaKm, hatchPixel, gapKm * 2.0, strokeKm ), toHatching( northKm, hatchLon, seaKm, hatchPixel, gapKm, strokeKm ) * ( 1.0 - fract( hatchStep ) ) );
        hatching *= clamp( 0.5 - coastAt, 0.0, 1.0 );
        float coastline = clamp( 1.3 - abs( coastAt ), 0.0, 1.0 );
        diffuseColor.rgb = mix( diffuseColor.rgb, uWaterlineColor, max( hatching, coastline ) * uWaterlineOpacity );
    } else if ( uWaterlineOpacity > 0.0 ) {
        float coastKm = mix( ${FROM_KM.toFixed(1)}, ${TO_KM.toFixed(1)}, texture2D( uWaterlineMap, vMapUv ).r );
        float coastPixel = max( length( vec2( dFdx( coastKm ), dFdy( coastKm ) ) ), 1e-3 );
        float waterline = 0.0;
${LINES_KM.map((km, i) => `        waterline = max( waterline, ${WaterlineUtil.toLineOpacity(i).toFixed(3)} * toWaterline( coastKm, coastPixel, ${km.toFixed(1)}, ${(km - (LINES_KM[i - 1] ?? 0)).toFixed(1)} ) );`).join('\n')}
        diffuseColor.rgb = mix( diffuseColor.rgb, uWaterlineColor, waterline * uWaterlineOpacity );
    }
#endif
`;

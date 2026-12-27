import { Color, DataArrayTexture, DataTexture, FloatType, HalfFloatType, IUniform, LinearFilter, NearestFilter, RedFormat, RGBAFormat, WebGLProgramParametersWithUniforms } from "three";
import { IBuffer } from "../components/types/IBuffer";
import { TGeoJsonLayerGeometry } from "../components/types/IGeoJsonLayer";
import { BufferUtil, IBufferFillMap } from "./BufferUtil";
import { DeviceUtil } from "./DeviceUtil";
import { GeoUtil } from "./GeoUtil";
import { GreatCircleUtil } from "./GreatCircleUtil";
import { TwilightShaderUtil } from "./TwilightShaderUtil";

export interface IBufferFillUniforms {
    /**
     * the fill maps (see IBufferFillMap), a layer each
     */
    uBufferMaps: IUniform<DataArrayTexture>;
    /**
     * a row per ring, those of a buffer from the outermost in, three pixels:
     * center, radius | extent of the map, its layer (-1 for a circle around a point, which needs no map), its band, 1 for the first ring of a buffer | east at the center, share of the opacity
     */
    uBufferRings: IUniform<DataTexture>;
    /**
     * the number of rows, 0 for no fill
     */
    uBufferCount: IUniform<number>;
    uBufferColor: IUniform<Color>;
    uBufferOpacity: IUniform<number>;
}

/**
 * a ring that is filled
 */
export interface IBufferFillRing {
    source: TGeoJsonLayerGeometry;
    radiusKm: number;
    /**
     * share of the opacity, from this ring in to the next one
     */
    share: number;
    /**
     * the outermost ring of its buffer
     */
    first: boolean;
}

/**
 * a fill map with what it was made for
 */
export interface IBufferFillEntry {
    source: TGeoJsonLayerGeometry;
    radiusKm: number;
    map: IBufferFillMap;
}

/**
 * side of the fill maps: 2 MB each on the gpu, a quarter on touch devices and with many of them
 */
const MAP_SIZE = 1024;
const MAP_SIZE_SMALL = 512;
const MANY_MAPS = 16;

const toRingTexture = (rows: number[]): DataTexture => {
    const count = Math.max(1, rows.length / 12);
    const data = new Float32Array(count * 12);
    data.set(rows);
    const texture = new DataTexture(data, 3, count, RGBAFormat, FloatType);
    texture.minFilter = NearestFilter;
    texture.magFilter = NearestFilter;
    texture.needsUpdate = true;
    return texture;
};

const toMapTexture = (entries: IBufferFillEntry[]): DataArrayTexture => {
    const size = entries[0]?.map.size ?? 1;
    const data = new Uint16Array(size * size * Math.max(1, entries.length));
    entries.forEach(({ map }, layer) => data.set(map.data, layer * size * size));
    const texture = new DataArrayTexture(data, size, size, Math.max(1, entries.length));
    texture.format = RedFormat;
    texture.type = HalfFloatType;
    texture.minFilter = LinearFilter;
    texture.magFilter = LinearFilter;
    texture.generateMipmaps = false;
    texture.unpackAlignment = 2;
    texture.needsUpdate = true;
    return texture;
};

/**
 * the fill of the geodetic buffers, part of the globe's land material like that of the triangles (see TriangleFillUtil, whose place on the ground it uses)
 * the shader reads the distance to the ring from a map and cuts it off at the radius, so the edges are sharp at any zoom, a texture of the fill itself would show its pixels
 * blended after the lighting, the same on the day and the night side, buffers that overlap do not add up, nor do the rings of a buffer
 *
 * @author deprojected
 * @since 27.12.2026
 */
export class BufferFillUtil {

    static createUniforms(): IBufferFillUniforms {
        return {
            uBufferMaps: { value: toMapTexture([]) },
            uBufferRings: { value: toRingTexture([]) },
            uBufferCount: { value: 0 },
            uBufferColor: { value: new Color() },
            uBufferOpacity: { value: 0 },
        };
    }

    /**
     * the rings to fill of the visible buffers
     * @param feature with fade the polygons the buffers were made from as the innermost step, each a ring at the distance 0, otherwise they are part of the innermost ring
     * @param fade each ring fainter than the one inside of it, the innermost with the full opacity, otherwise the outermost ring fills all of a buffer alike
     */
    static toRings(buffers: IBuffer[], fade: boolean, feature: boolean): IBufferFillRing[] {
        return buffers.filter(({ visible }) => visible).flatMap(({ source, radiiKm }) => {
            const isArea = source.type === 'Polygon' || source.type === 'MultiPolygon';
            const outward = fade ? [...(feature && isArea ? [0] : []), ...radiiKm] : radiiKm.slice(-1);
            const count = outward.length;
            return outward.map((radiusKm, index) => ({ source, radiusKm, share: (count - index) / count, first: index === count - 1 })).reverse();
        });
    }

    static toMapSize(count: number, touch = DeviceUtil.isTouch()): number {
        return (touch ? MAP_SIZE_SMALL : MAP_SIZE) / (count > MANY_MAPS ? 2 : 1);
    }

    /**
     * the rings filled from now on, the textures of the previous ones are released
     * @param previous the maps of the last update, those still needed are kept, as making one takes up to a few hundred milliseconds
     * @returns the maps, for the next update
     */
    static updateRings(uniforms: IBufferFillUniforms, rings: IBufferFillRing[], previous: IBufferFillEntry[], touch?: boolean): IBufferFillEntry[] {
        const mapped = rings.filter(({ source }) => source.type !== 'Point');
        const size = BufferFillUtil.toMapSize(mapped.length, touch);
        const entries = mapped.map(({ source, radiusKm }): IBufferFillEntry =>
            previous.find(entry => entry.source === source && entry.radiusKm === radiusKm && entry.map.size === size) ?? { source, radiusKm, map: BufferUtil.toFillMap(source, radiusKm, size) });
        let layer = 0;
        const rows = rings.flatMap(({ source, radiusKm, share, first }) => {
            const radius = radiusKm / GreatCircleUtil.EARTH_RADIUS_KM;
            if (source.type === 'Point') {
                const { x, y, z } = GeoUtil.toUnitVector(source.coordinates[0], source.coordinates[1]);
                return [x, y, z, radius, Math.PI, -1, 1, first ? 1 : 0, 1, 0, 0, share];
            }
            const { center, east, extent, band } = entries[layer].map;
            return [...center, radius, extent, layer++, band, first ? 1 : 0, ...east, share];
        });
        if (entries.length !== previous.length || entries.some((entry, i) => entry !== previous[i])) {
            uniforms.uBufferMaps.value.dispose();
            uniforms.uBufferMaps.value = toMapTexture(entries);
        }
        uniforms.uBufferRings.value.dispose();
        uniforms.uBufferRings.value = toRingTexture(rows);
        uniforms.uBufferCount.value = rings.length;
        return entries;
    }

    static dispose(uniforms: IBufferFillUniforms): void {
        uniforms.uBufferMaps.value.dispose();
        uniforms.uBufferRings.value.dispose();
    }

    /**
     * after TriangleFillUtil.patchTerrainShader, whose function for the place on the ground it calls
     */
    static patchTerrainShader(shader: WebGLProgramParametersWithUniforms, uniforms: IBufferFillUniforms): void {
        Object.assign(shader.uniforms, uniforms);
        shader.fragmentShader = TwilightShaderUtil.replaceOnce(shader.fragmentShader, '#include <opaque_fragment>', `${FRAGMENT_MAIN}
#include <opaque_fragment>`);
        shader.fragmentShader = TwilightShaderUtil.replaceOnce(shader.fragmentShader, '#include <common>', `#include <common>
${FRAGMENT_PARS}`);
    }

}

const FRAGMENT_PARS = /* glsl */`
uniform highp sampler2DArray uBufferMaps;
uniform highp sampler2D uBufferRings;
uniform int uBufferCount;
uniform vec3 uBufferColor;
uniform float uBufferOpacity;
`;

/**
 * the edges are softened over the width of a pixel, as those of the triangles, but not beyond the band the map holds distances in
 */
const FRAGMENT_MAIN = /* glsl */`
#ifdef USE_MAP
    if ( uBufferCount > 0 && uBufferOpacity > 0.0 ) {
        vec3 bufferPlace = toTrianglePlace( vMapUv );
        float bufferSoft = max( 1e-7, 0.5 * length( fwidth( bufferPlace ) ) );
        float bufferShare = 0.0;
        float bufferShareOne = 0.0;
        for ( int i = 0; i < uBufferCount; i ++ ) {
            vec4 ringA = texelFetch( uBufferRings, ivec2( 0, i ), 0 );
            vec4 ringB = texelFetch( uBufferRings, ivec2( 1, i ), 0 );
            vec4 ringC = texelFetch( uBufferRings, ivec2( 2, i ), 0 );
            vec2 toSide = vec2( dot( bufferPlace, ringC.xyz ), dot( bufferPlace, cross( ringA.xyz, ringC.xyz ) ) );
            float angle = atan( length( cross( ringA.xyz, bufferPlace ) ), dot( bufferPlace, ringA.xyz ) );
            float excess = angle - ringA.w;
            float soft = bufferSoft;
            if ( ringB.y >= 0.0 ) {
                vec2 uvMap = 0.5 + 0.5 * toSide / max( 1e-9, length( toSide ) ) * min( 1.0, angle / ringB.x );
                excess = angle > ringB.x ? ringB.z : textureLod( uBufferMaps, vec3( uvMap, ringB.y ), 0.0 ).r * ringB.z;
                soft = min( soft, 0.9 * ringB.z );
            }
            if ( ringB.w > 0.5 ) {
                bufferShare = max( bufferShare, bufferShareOne );
                bufferShareOne = 0.0;
            }
            bufferShareOne = mix( bufferShareOne, ringC.w, 1.0 - smoothstep( - soft, soft, excess ) );
        }
        outgoingLight = mix( outgoingLight, uBufferColor, max( bufferShare, bufferShareOne ) * uBufferOpacity );
    }
#endif
`;

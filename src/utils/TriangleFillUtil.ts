import { Color, DataTexture, FloatType, IUniform, NearestFilter, RGBAFormat, Texture, WebGLProgramParametersWithUniforms } from "three";
import { ITriangle } from "../components/types/ITriangle";
import { GreatCircleUtil } from "./GreatCircleUtil";
import { TwilightShaderUtil } from "./TwilightShaderUtil";

export interface ITriangleFillUniforms {
    /**
     * a row per triangle, a pixel per side: the normal of the plane of its great circle, pointing to the inside of the triangle
     */
    uTriangleSides: IUniform<Texture>;
    /**
     * the number of rows, 0 for no fill
     */
    uTriangleCount: IUniform<number>;
    uTriangleColor: IUniform<Color>;
    uTriangleOpacity: IUniform<number>;
}

const toTexture = (triangles: ITriangle[]): DataTexture => {
    const data = new Float32Array(Math.max(1, triangles.length) * 3 * 4);
    triangles.forEach((triangle, row) => TriangleFillUtil.toSides(triangle.corners).forEach((side, col) => data.set(side, (row * 3 + col) * 4)));
    const texture = new DataTexture(data, 3, Math.max(1, triangles.length), RGBAFormat, FloatType);
    texture.minFilter = NearestFilter;
    texture.magFilter = NearestFilter;
    texture.needsUpdate = true;
    return texture;
};

/**
 * the fill of the spherical triangles, part of the globe's land material
 * every pixel is tested against the great circles of the sides, so the edges are sharp at any distance and follow the sides at any curvature, also around a pole or across the antimeridian
 * blended after the lighting, like the lines of the sides: the fill looks the same on the day and the night side, unlike the fills of the geojson layers (see GroundFillUtil)
 * overlapping triangles do not add up
 *
 * @author deprojected
 * @since 19.12.2026
 */
export class TriangleFillUtil {

    static createUniforms(): ITriangleFillUniforms {
        return {
            uTriangleSides: { value: toTexture([]) },
            uTriangleCount: { value: 0 },
            uTriangleColor: { value: new Color() },
            uTriangleOpacity: { value: 0 },
        };
    }

    /**
     * the unit normals of the planes of the three sides, pointing to the inside: a place is inside where it is on the positive side of all three
     * (the sides are shorter than half a circle, so the triangle is the intersection of three half spheres)
     */
    static toSides(corners: ITriangle['corners']): [number, number, number][] {
        const units = corners.map(corner => GreatCircleUtil.toUnit(corner.lon, corner.lat));
        return units.map((unit, index) => {
            const normal = unit.clone().cross(units[(index + 1) % 3]).normalize();
            if (normal.dot(units[(index + 2) % 3]) < 0) {
                normal.negate();
            }
            return [normal.x, normal.y, normal.z];
        });
    }

    /**
     * the triangles filled from now on, the texture of the previous ones is released
     */
    static updateTriangles(uniforms: ITriangleFillUniforms, triangles: ITriangle[]): void {
        uniforms.uTriangleSides.value.dispose();
        uniforms.uTriangleSides.value = toTexture(triangles);
        uniforms.uTriangleCount.value = triangles.length;
    }

    /**
     * before the light leaves the material, so the haze of the air lies over the fill (see AtmosphereShaderUtil)
     */
    static patchTerrainShader(shader: WebGLProgramParametersWithUniforms, uniforms: ITriangleFillUniforms): void {
        Object.assign(shader.uniforms, uniforms);
        shader.fragmentShader = TwilightShaderUtil.replaceOnce(shader.fragmentShader, '#include <opaque_fragment>', `${FRAGMENT_MAIN}
#include <opaque_fragment>`);
        shader.fragmentShader = TwilightShaderUtil.replaceOnce(shader.fragmentShader, '#include <common>', `#include <common>
${FRAGMENT_PARS}`);
    }

}

const FRAGMENT_PARS = /* glsl */`
uniform highp sampler2D uTriangleSides;
uniform int uTriangleCount;
uniform vec3 uTriangleColor;
uniform float uTriangleOpacity;
`;

/**
 * the place's unit vector from its uv (see SphereCapUtil.createUvs, u runs from lon -180), in the axes of GreatCircleUtil.toUnit
 * the edges are softened over the width of a pixel, the width is taken from the place, not from the distances, which jump from side to side
 */
const FRAGMENT_MAIN = /* glsl */`
#ifdef USE_MAP
    if ( uTriangleCount > 0 ) {
        float triangleLon = ( vMapUv.x * 2.0 - 1.0 ) * PI;
        float triangleLat = ( vMapUv.y - 0.5 ) * PI;
        vec3 trianglePlace = vec3( cos( triangleLat ) * cos( triangleLon ), cos( triangleLat ) * sin( triangleLon ), sin( triangleLat ) );
        float triangleSoft = max( 1e-6, 0.5 * length( fwidth( trianglePlace ) ) );
        float triangleCover = 0.0;
        for ( int i = 0; i < uTriangleCount; i ++ ) {
            float triangleInside = min( min(
                dot( trianglePlace, texelFetch( uTriangleSides, ivec2( 0, i ), 0 ).xyz ),
                dot( trianglePlace, texelFetch( uTriangleSides, ivec2( 1, i ), 0 ).xyz ) ),
                dot( trianglePlace, texelFetch( uTriangleSides, ivec2( 2, i ), 0 ).xyz ) );
            triangleCover = max( triangleCover, smoothstep( - triangleSoft, triangleSoft, triangleInside ) );
        }
        outgoingLight = mix( outgoingLight, uTriangleColor, triangleCover * uTriangleOpacity );
    }
#endif
`;

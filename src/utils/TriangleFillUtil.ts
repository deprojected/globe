import { Color, DataTexture, FloatType, IUniform, NearestFilter, RGBAFormat, Texture, Vector3, WebGLProgramParametersWithUniforms } from "three";
import { ITriangle } from "../components/types/ITriangle";
import { GeoUtil } from "./GeoUtil";
import { GreatCircleUtil } from "./GreatCircleUtil";
import { GroundLabelUtil } from "./GroundLabelUtil";
import { TFaceCorners, TriangleUtil } from "./TriangleUtil";
import { TwilightShaderUtil } from "./TwilightShaderUtil";

export interface ITriangleFillUniforms {
    /**
     * a row per triangle (each one of a strip), a pixel per side: the normal of the plane of its great circle, pointing to the inside of the triangle
     */
    uTriangleSides: IUniform<Texture>;
    /**
     * the number of rows, 0 for no fill
     */
    uTriangleCount: IUniform<number>;
    uTriangleColor: IUniform<Color>;
    uTriangleOpacity: IUniform<number>;
    /**
     * the curved surface (see GeoUtil.toSphereCapGeo): 1 / radius, the length on it of a radian of latitude, the share of the full globe's opening angle
     */
    uTriangleCap: IUniform<Vector3>;
}

const toTexture = (triangles: ITriangle[]): DataTexture => {
    const faces = triangles.flatMap(TriangleUtil.toFaceCorners);
    const data = new Float32Array(Math.max(1, faces.length) * 3 * 4);
    faces.forEach((corners, row) => TriangleFillUtil.toSides(corners).forEach((side, col) => data.set(side, (row * 3 + col) * 4)));
    const texture = new DataTexture(data, 3, Math.max(1, faces.length), RGBAFormat, FloatType);
    texture.minFilter = NearestFilter;
    texture.magFilter = NearestFilter;
    texture.needsUpdate = true;
    return texture;
};

/**
 * the fill of the spherical triangles, part of the globe's land material
 * every pixel is tested against the great circles of the sides, so the edges are sharp at any distance and follow the sides at any curvature, also around a pole or across the antimeridian
 * the fill lies at the level of the sides, also over water, where the land material is the seafloor: every pixel is tested where the line of sight passes that level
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
            uTriangleCap: { value: new Vector3(1, 1, 1) },
        };
    }

    /**
     * the unit normals of the planes of the three sides, pointing to the inside: a place is inside where it is on the positive side of all three
     * (the sides are shorter than half a circle, so the triangle is the intersection of three half spheres)
     */
    static toSides(corners: TFaceCorners): [number, number, number][] {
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
        uniforms.uTriangleCount.value = triangles.reduce((sum, { joins }) => sum + 1 + joins.length, 0);
    }

    static updateCurvature(uniforms: ITriangleFillUniforms, degS: number): void {
        const { radius, degS: geoDegS } = GeoUtil.toSphereCapGeo(degS, 0);
        uniforms.uTriangleCap.value.set(1 / radius, radius * geoDegS / 180, geoDegS / 180);
    }

    /**
     * @param offH height of the land's surface before its displacement (see GlobeComponent)
     * before the light leaves the material, so the haze of the air lies over the fill (see AtmosphereShaderUtil)
     */
    static patchTerrainShader(shader: WebGLProgramParametersWithUniforms, uniforms: ITriangleFillUniforms, offH: number): void {
        Object.assign(shader.uniforms, uniforms);
        shader.vertexShader = TwilightShaderUtil.replaceOnce(shader.vertexShader, '#include <common>', `#include <common>
${VARYING_PARS}`);
        shader.vertexShader = TwilightShaderUtil.replaceOnce(shader.vertexShader, '#include <project_vertex>', `#include <project_vertex>
${toVertexMain(offH)}`);
        shader.fragmentShader = TwilightShaderUtil.replaceOnce(shader.fragmentShader, '#include <opaque_fragment>', `${FRAGMENT_MAIN}
#include <opaque_fragment>`);
        shader.fragmentShader = TwilightShaderUtil.replaceOnce(shader.fragmentShader, '#include <common>', `#include <common>
${FRAGMENT_PARS}`);
    }

}

const VARYING_PARS = /* glsl */`
varying vec3 vTriangleView;
varying float vTriangleHeight;
`;

/**
 * the way to the camera in the geographic frame, and the height of the ground over sea level, as the displacement puts it
 */
const toVertexMain = (offH: number) => /* glsl */`
    vTriangleView = transpose( mat3( modelViewMatrix ) ) * - mvPosition.xyz;
    vTriangleHeight = ${offH.toFixed(6)};
#ifdef USE_DISPLACEMENTMAP
    vTriangleHeight += texture2D( displacementMap, vDisplacementMapUv ).x * displacementScale + displacementBias;
#endif
`;

const FRAGMENT_PARS = /* glsl */`
${VARYING_PARS}
uniform highp sampler2D uTriangleSides;
uniform int uTriangleCount;
uniform vec3 uTriangleColor;
uniform float uTriangleOpacity;
uniform vec3 uTriangleCap;

/**
 * the place (unit vector in the axes of GreatCircleUtil.toUnit) where the line of sight to the ground at this uv passes the level of the sides
 * written to hold for the huge radius of the flat disc (no difference of large numbers)
 */
vec3 toTrianglePlace( vec2 uvGround ) {
    float lon = ( uvGround.x * 2.0 - 1.0 ) * PI;
    float colat = ( 1.0 - uvGround.y ) * PI;
    vec3 place = vec3( sin( colat ) * cos( lon ), sin( colat ) * sin( lon ), cos( colat ) );

    // up, east and north on the curved surface, in the geographic frame (see GeoUtil.degToSphereCapPos)
    float capColat = colat * uTriangleCap.z;
    vec3 outward = vec3( cos( lon ), 0.0, - sin( lon ) );
    vec3 up = vec3( outward.x * sin( capColat ), cos( capColat ), outward.z * sin( capColat ) );
    vec3 north = vec3( - outward.x * cos( capColat ), sin( capColat ), - outward.z * cos( capColat ) );
    vec3 east = vec3( - sin( lon ), 0.0, - cos( lon ) );

    // the way from the ground toward the camera until it is at the level of the sides: the water surface, or the terrain, and their lift over it
    vec3 view = normalize( vTriangleView );
    float depth = max( 0.0, - vTriangleHeight ) + ${GroundLabelUtil.toOffH(0, 0).toFixed(6)};
    float invRadius = uTriangleCap.x;
    float rise = ( 1.0 - depth * invRadius ) * max( 0.0, dot( view, up ) );
    float way = depth * ( 2.0 - depth * invRadius ) / max( 1e-6, rise + sqrt( rise * rise + depth * invRadius * ( 2.0 - depth * invRadius ) ) );

    // how far that is along the ground, as angles on the earth
    float level = 1.0 + ( way * dot( view, up ) - depth ) * invRadius;
    float alongNorth = way * dot( view, north ) / level / uTriangleCap.y;
    float alongEast = way * dot( view, east ) / level * invRadius * sin( colat ) / max( 1e-9, sin( capColat ) );
    vec3 placeNorth = vec3( - cos( colat ) * cos( lon ), - cos( colat ) * sin( lon ), sin( colat ) );
    vec3 placeEast = vec3( - sin( lon ), cos( lon ), 0.0 );
    return normalize( place + placeNorth * alongNorth + placeEast * alongEast );
}
`;

/**
 * the edges are softened over the width of a pixel, the width is taken from the place, not from the distances, which jump from side to side
 */
const FRAGMENT_MAIN = /* glsl */`
#ifdef USE_MAP
    if ( uTriangleCount > 0 ) {
        vec3 trianglePlace = toTrianglePlace( vMapUv );
        float triangleSoft = max( 1e-6, 0.5 * length( fwidth( trianglePlace ) ) );
        float triangleCover = 0.0;
        for ( int i = 0; i < uTriangleCount; i ++ ) {
            float triangleInside = min( min(
                dot( trianglePlace, texelFetch( uTriangleSides, ivec2( 0, i ), 0 ).xyz ),
                dot( trianglePlace, texelFetch( uTriangleSides, ivec2( 1, i ), 0 ).xyz ) ),
                dot( trianglePlace, texelFetch( uTriangleSides, ivec2( 2, i ), 0 ).xyz ) );
            // added up, so there is no seam along a side shared by two triangles
            triangleCover = min( 1.0, triangleCover + smoothstep( - triangleSoft, triangleSoft, triangleInside ) );
        }
        outgoingLight = mix( outgoingLight, uTriangleColor, triangleCover * uTriangleOpacity );
    }
#endif
`;

import { Position } from "geojson";
import { IUniform, Texture, WebGLProgramParametersWithUniforms } from "three";
import { IGeoJsonLayer } from "../components/types/IGeoJsonLayer";
import { GeoJsonLayerGeometryUtil } from "./GeoJsonLayerGeometryUtil";
import { GeoJsonLayerUtil } from "./GeoJsonLayerUtil";
import { GeoUtil } from "./GeoUtil";
import { TerrainUtil } from "./TerrainUtil";
import { TwilightShaderUtil } from "./TwilightShaderUtil";

/**
 * a 2d canvas context, or the subset of it used here (so the drawing can be tested without a browser)
 */
export type TGroundFillContext = Pick<CanvasRenderingContext2D, 'beginPath' | 'moveTo' | 'lineTo' | 'closePath' | 'fill' | 'clearRect' | 'drawImage'> & {
    fillStyle: string | CanvasGradient | CanvasPattern;
    globalAlpha: number;
};

/**
 * polygon fills of the geojson layers, drawn into an equirectangular texture that the globe's land material blends over its own colors
 * so the fills are lit, shaded and shadowed exactly like the ground they cover, and fade into the night with it
 *
 * the texture spans lon -180..180 left to right and lat 90..-90 top to bottom, as the land's color map (see SphereCapUtil.createUvs)
 * each layer is drawn opaque into a scratch canvas first, then composited with its fill opacity, so overlapping polygons of one layer do not add up
 * layers higher in the list are drawn over those below them (see GeoJsonLayerUtil.sortByKind)
 *
 * @author deprojected
 * @since 08.12.2026
 */
export class GroundFillUtil {

    /**
     * texture widths (twice the height): about 5 km per pixel at the equator where the GPU allows it, about 10 km otherwise
     * the larger one takes 128 MB on the GPU (plus mipmaps) and two canvases of 128 MB each in the browser
     */
    static readonly WIDTH_LARGE = 8192;
    static readonly WIDTH_SMALL = 4096;

    /**
     * the texture widths to try, largest first, those the GPU supports (see WIDTH_LARGE)
     */
    static toWidths(maxTextureSize: number): number[] {
        return [GroundFillUtil.WIDTH_LARGE, GroundFillUtil.WIDTH_SMALL].filter(width => width <= maxTextureSize || width === GroundFillUtil.WIDTH_SMALL);
    }

    static toX(lon: number, width: number): number {
        return (lon + 180) / 360 * width;
    }

    static toY(lat: number, height: number): number {
        return (90 - lat) / 180 * height;
    }

    /**
     * the layers whose fills are drawn: visible, with a fill opacity, with polygons
     */
    static isFilled(layer: IGeoJsonLayer): boolean {
        return layer.visible && layer.fillOpacity > 0 && layer.features.some(f => f.geometry.type === 'Polygon' || f.geometry.type === 'MultiPolygon');
    }

    /**
     * add the rings of one polygon to the current path, at the given horizontal offset (in pixels)
     * the rings are unwrapped across the antimeridian, so a polygon crossing it reaches past the canvas edge, it is drawn once more a full width further to cover the other side
     */
    static addPolygonPath(context: TGroundFillContext, rings: Position[][], width: number, height: number, offsetX: number): void {
        for (const coordinates of rings) {
            const { ring } = GeoJsonLayerGeometryUtil.toRing(coordinates);
            if (ring.length < 3) {
                continue;
            }
            ring.forEach(([lon, lat], i) => {
                const x = GroundFillUtil.toX(lon, width) + offsetX;
                const y = GroundFillUtil.toY(lat, height);
                if (i === 0) {
                    context.moveTo(x, y);
                } else {
                    context.lineTo(x, y);
                }
            });
            context.closePath();
        }
    }

    /**
     * draw the fills of one layer, opaque, in the colors of its symbology
     */
    static drawLayer(context: TGroundFillContext, layer: IGeoJsonLayer, width: number, height: number): void {
        const colors = GeoJsonLayerUtil.featureColors(layer);
        layer.features.forEach(({ geometry }, feature) => {
            const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.type === 'MultiPolygon' ? geometry.coordinates : [];
            if (polygons.length === 0) {
                return;
            }
            context.fillStyle = `#${colors[feature].toString(16).padStart(6, '0')}`;
            // three copies, so polygons unwrapped past either edge also cover the other side
            for (const offsetX of [-width, 0, width]) {
                context.beginPath();
                polygons.forEach(rings => GroundFillUtil.addPolygonPath(context, rings, width, height, offsetX));
                // holes cut out, also where a hole shares the path with its outer ring only
                context.fill('evenodd');
            }
        });
    }

    /**
     * draw the fills of all given layers, from the bottom of the list up, each with its fill opacity
     * @param scratch a canvas of the same size for one layer at a time
     * @returns true if anything was drawn
     */
    static draw(context: TGroundFillContext, scratch: { context: TGroundFillContext, canvas: CanvasImageSource }, layers: IGeoJsonLayer[], width: number, height: number): boolean {
        context.clearRect(0, 0, width, height);
        const filled = layers.filter(GroundFillUtil.isFilled).reverse();
        for (const layer of filled) {
            scratch.context.clearRect(0, 0, width, height);
            scratch.context.globalAlpha = 1;
            GroundFillUtil.drawLayer(scratch.context, layer, width, height);
            context.globalAlpha = layer.fillOpacity;
            context.drawImage(scratch.canvas, 0, 0);
        }
        context.globalAlpha = 1;
        return filled.length > 0;
    }

    /**
     * blend the fill texture over the land's color, before the lighting and the twilight term, so the fills are shaded like the ground
     * fills under water are dimmed by its depth, as lines on the seafloor are (see TerrainUtil.toWaterDimWeight), read from the land's displacement map
     * the texture holds premultiplied colors (see GlobeComponent), so the edges of the fills do not darken in the mipmaps
     * to be applied after the twilight term, which also inserts its code after the color map
     */
    static patchTerrainShader(shader: WebGLProgramParametersWithUniforms, fillMap: IUniform<Texture>): void {
        shader.uniforms.uGroundFill = fillMap;
        shader.fragmentShader = TwilightShaderUtil.replaceOnce(shader.fragmentShader, '#include <map_fragment>', `#include <map_fragment>
${FRAGMENT_MAIN}`);
        shader.fragmentShader = TwilightShaderUtil.replaceOnce(shader.fragmentShader, '#include <common>', `#include <common>
${FRAGMENT_PARS}`);
    }

}

const FRAGMENT_PARS = /* glsl */`
uniform sampler2D uGroundFill;
#ifdef USE_DISPLACEMENTMAP
    uniform sampler2D displacementMap;
#endif
`;

const FRAGMENT_MAIN = /* glsl */`
#ifdef USE_MAP
    vec4 groundFill = texture2D( uGroundFill, vMapUv );
    float groundFillDim = 1.0;
    #ifdef USE_DISPLACEMENTMAP
        float groundFillDepth = max( 0.0, ${GeoUtil.TERRAIN_SEA_LEVEL_VALUE.toFixed(6)} - texture2D( displacementMap, vMapUv ).x ) * ${GeoUtil.TERRAIN_DISPLACEMENT_SCALE.toFixed(6)};
        groundFillDim = ${TerrainUtil.WATER_DIM_MIN.toFixed(4)} + ${(1 - TerrainUtil.WATER_DIM_MIN).toFixed(4)} * exp( - groundFillDepth / ${TerrainUtil.WATER_DIM_DEPTH.toFixed(6)} );
    #endif
    diffuseColor.rgb = diffuseColor.rgb * ( 1.0 - groundFill.a ) + groundFill.rgb * groundFillDim;
#endif
`;

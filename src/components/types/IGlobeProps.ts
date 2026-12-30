
/**
 * definition of properties for the GlobeComponent
 *
 * @author deprojected
 * @since 26.08.2023
 */
import { IBuffer } from "./IBuffer";
import { IGeoJsonLayer } from "./IGeoJsonLayer";
import { ITriangle } from "./ITriangle";

export interface IGlobeProps {
    instant: number;
    degS: number;
    /**
     * visibility of the atmosphere layer
     */
    atmosphere: boolean;
    /**
     * false for daylight everywhere: no twilight, night lights or eclipse darkening on the ground (see TwilightShaderUtil)
     */
    dayNight: boolean;
    /**
     * a glossy clear coat over the globe, reflecting a studio environment (see GlossUtil)
     */
    gloss: boolean;
    /**
     * 0..1, share of the terrain's relief, scaled around sea level (see GeoUtil.toTerrainHeight)
     */
    reliefHeight: number;
    /**
     * 0..1, strength of the shading of slopes (the relief normal map)
     */
    reliefShading: number;
    /**
     * 0..1, the color image washed out towards a faint, bright base (see BaseStyleShaderUtil)
     */
    wash: number;
    /**
     * the color the image is washed out towards (0xrrggbb)
     */
    washColor: number;
    /**
     * 0..1, the ground colored by its elevation (see HypsometricUtil)
     */
    tints: number;
    /**
     * 0..1, the waterlines of engraved maps, fine lines along the coasts (see WaterlineUtil), 0 for none
     */
    waterlines: number;
    /**
     * 0..1, the strength of the paper grain, 0 for none (see PaperUtil)
     */
    grain: number;
    waterlineColor: number;
    /**
     * hatching in place of the lines (see WaterlineUtil)
     */
    waterlinesHatched: boolean;
    /**
     * the geojson layers, their polygon fills are drawn onto the ground (see GroundFillUtil)
     */
    fillLayers?: IGeoJsonLayer[];
    /**
     * the spherical triangles, the visible ones are filled (see TriangleFillUtil)
     */
    triangles?: ITriangle[];
    /**
     * 0..1, 0 for no fill
     */
    triangleFillOpacity: number;
    triangleFillColor: number;
    /**
     * the geodetic buffers, the visible ones are filled (see BufferFillUtil)
     */
    buffers?: IBuffer[];
    /**
     * 0..1, 0 for no fill
     */
    bufferFillOpacity: number;
    bufferFillColor: number;
    /**
     * the fill fainter from ring to ring outwards
     */
    bufferFillFade: boolean;
    /**
     * the polygons the buffers were made from are a step of the fill too
     */
    bufferFillFeature: boolean;
    completeCallback: (canvas?: HTMLCanvasElement) => void;
}
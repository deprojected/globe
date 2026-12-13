
/**
 * definition of properties for the GlobeComponent
 *
 * @author deprojected
 * @since 26.08.2023
 */
import { IGeoJsonLayer } from "./IGeoJsonLayer";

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
     * the geojson layers, their polygon fills are drawn onto the ground (see GroundFillUtil)
     */
    fillLayers?: IGeoJsonLayer[];
    completeCallback: (canvas?: HTMLCanvasElement) => void;
}
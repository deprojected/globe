import { Vector3 } from "three";
import { GeoUtil } from "./GeoUtil";

/**
 * per vertex day / night coloring of merged geometries (GeoJsonLayerComponent)
 */
export class DayNightColorUtil {

    /**
     * sun altitude (degrees below the horizon) at which a vertex is fully in night color, matches the twilight range of the globe's night shading
     */
    static readonly TWILIGHT_DEG = 12;

    /**
     * unit vector for the given real lon/lat in degrees, the frame matches GeoUtil.getSubsolarPoint
     */
    static toUnitVector(degLon: number, degLat: number): Vector3 {
        const radLon = degLon * GeoUtil.GRAD_TO_RAD;
        const radLat = degLat * GeoUtil.GRAD_TO_RAD;
        return new Vector3(Math.cos(radLon) * Math.cos(radLat), Math.sin(radLat), Math.sin(radLon) * Math.cos(radLat));
    }

    /**
     * write colors darkened on the night side into the given color buffer, for geometries with a color per vertex
     * fully the base color while the sun is above the horizon, darkening to base color times nightFactor until it is TWILIGHT_DEG below
     *
     * @param geoVectors xyz unit vector of the geographic location per vertex (see toUnitVector)
     * @param baseColors rgb per vertex (linear)
     * @param colors rgb per vertex, written in place
     */
    static applyVertexColors(instant: number, geoVectors: Float32Array, baseColors: Float32Array, colors: Float32Array, nightFactor: number): void {

        const [degLonS, degLatS] = GeoUtil.getSubsolarPoint(instant);
        const sunVector = DayNightColorUtil.toUnitVector(degLonS, degLatS);
        const sinTwilight = Math.sin(DayNightColorUtil.TWILIGHT_DEG * GeoUtil.GRAD_TO_RAD);

        for (let i = 0; i < geoVectors.length; i += 3) {

            // sine of the sun's altitude at this location, the blend is linear in the sine (close to linear in degrees within 12°)
            const sinAlt = geoVectors[i] * sunVector.x + geoVectors[i + 1] * sunVector.y + geoVectors[i + 2] * sunVector.z;
            const fNight = Math.min(Math.max(-sinAlt / sinTwilight, 0), 1);
            const factor = 1 - fNight * (1 - nightFactor);

            colors[i + 0] = baseColors[i + 0] * factor;
            colors[i + 1] = baseColors[i + 1] * factor;
            colors[i + 2] = baseColors[i + 2] * factor;

        }

    }

}

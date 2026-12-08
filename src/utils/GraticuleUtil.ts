import { Position } from "geojson";
import { IGeoJsonLayerFeature } from "../components/types/IGeoJsonLayer";

/**
 * true if value is a whole multiple of incr (within floating point tolerance)
 */
const isMultiple = (value: number, incr: number): boolean => {
    const ratio = value / incr;
    return Math.abs(ratio - Math.round(ratio)) < 1e-6;
};

/**
 * the graticule as geojson features, for the built-in graticule layer
 *
 * @author deprojected
 * @since 08.12.2026
 */
export class GraticuleUtil {

    /**
     * name of the attribute telling the line type, its values are the grid increments, i.e. "15°" and "5°"
     */
    static readonly TYPE_FIELD = 'type';

    static toTypeValue(incr: number): string {
        return `${incr}°`;
    }

    /**
     * a primary and a secondary grid as line features, every line once, typed by the grid it belongs to
     * as the earlier graticule: meridians every secondary longitude, primary where the longitude is a primary multiple and within 90° - primary of the equator, secondary up to 90° - secondary
     * parallels every secondary latitude up to 90° - secondary, primary where the latitude is a primary multiple within the primary range
     */
    static toFeatures(incrPrimary = 15, incrSecondary = 5): IGeoJsonLayerFeature[] {

        const maxLatP = 90 - incrPrimary;
        const maxLatS = 90 - incrSecondary;
        const primary = GraticuleUtil.toTypeValue(incrPrimary);
        const secondary = GraticuleUtil.toTypeValue(incrSecondary);

        const features: IGeoJsonLayerFeature[] = [];
        const addLine = (coordinates: Position[], type: string) => {
            features.push({ geometry: { type: 'LineString', coordinates }, properties: { [GraticuleUtil.TYPE_FIELD]: type } });
        };

        // meridians, a primary one with its secondary ends towards the poles
        for (let lonIndex = 0; lonIndex < Math.round(360 / incrSecondary); lonIndex++) {
            const lon = -180 + lonIndex * incrSecondary;
            if (isMultiple(lon, incrPrimary)) {
                addLine([[lon, -maxLatS], [lon, -maxLatP]], secondary);
                addLine([[lon, -maxLatP], [lon, maxLatP]], primary);
                addLine([[lon, maxLatP], [lon, maxLatS]], secondary);
            } else {
                addLine([[lon, -maxLatS], [lon, maxLatS]], secondary);
            }
        }

        // parallels, closed circles (ending a full turn east of where they start)
        for (let latIndex = 0; latIndex <= Math.round(2 * maxLatS / incrSecondary); latIndex++) {
            const lat = -maxLatS + latIndex * incrSecondary;
            const isPrimary = isMultiple(lat, incrPrimary) && Math.abs(lat) <= maxLatP + 1e-6;
            const coordinates: Position[] = [];
            for (let lon = -180; lon <= 180; lon += 90) {
                coordinates.push([lon, lat]);
            }
            addLine(coordinates, isPrimary ? primary : secondary);
        }

        return features;

    }

}

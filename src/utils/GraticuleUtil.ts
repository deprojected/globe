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

    /**
     * name of the attribute holding the line's name, i.e. "30°N", "45°E", "Equator", "0°" (the prime meridian), "180°"
     */
    static readonly NAME_FIELD = 'name';

    /**
     * name of the attribute holding the line's grid increment as a number (15 or 5), to rank the names by (the primary lines named first)
     */
    static readonly STEP_FIELD = 'step';

    /**
     * the meridians the parallels' names repeat along, every 90° starting at the prime meridian
     */
    static readonly LABEL_LON_INCR = 90;

    static toTypeValue(incr: number): string {
        return `${incr}°`;
    }

    /**
     * the name of a parallel, i.e. "30°N", "15°S", "Equator"
     */
    static toParallelName(lat: number): string {
        const value = Math.round(Math.abs(lat) * 1e6) / 1e6;
        return value === 0 ? 'Equator' : `${value}°${lat > 0 ? 'N' : 'S'}`;
    }

    /**
     * the name of a meridian, i.e. "45°E", "120°W", "0°" (the prime meridian), "180°"
     */
    static toMeridianName(lon: number): string {
        const value = Math.round(Math.abs(lon) * 1e6) / 1e6;
        return value === 0 || value === 180 ? `${value}°` : `${value}°${lon > 0 ? 'E' : 'W'}`;
    }

    /**
     * a primary and a secondary grid as line features, every line once, typed by the grid it belongs to, named by its latitude or longitude (the parts of a meridian by the same name)
     * the name of a meridian goes on the equator, those of the parallels every 90° from the prime meridian, each halfway between two secondary lines
     * as the earlier graticule: meridians every secondary longitude, primary where the longitude is a primary multiple and within 90° - primary of the equator, secondary up to 90° - secondary
     * parallels every secondary latitude up to 90° - secondary, primary where the latitude is a primary multiple within the primary range
     */
    static toFeatures(incrPrimary = 15, incrSecondary = 5): IGeoJsonLayerFeature[] {

        const maxLatP = 90 - incrPrimary;
        const maxLatS = 90 - incrSecondary;
        const primary = GraticuleUtil.toTypeValue(incrPrimary);
        const secondary = GraticuleUtil.toTypeValue(incrSecondary);

        const features: IGeoJsonLayerFeature[] = [];
        const addLine = (coordinates: Position[], type: string, name: string, labelAt?: Position[]) => {
            const step = type === primary ? incrPrimary : incrSecondary;
            features.push({ geometry: { type: 'LineString', coordinates }, properties: { [GraticuleUtil.TYPE_FIELD]: type, [GraticuleUtil.NAME_FIELD]: name, [GraticuleUtil.STEP_FIELD]: step }, labelAt });
        };
        // names halfway between two secondary lines, so they cross none
        const half = incrSecondary / 2;

        // meridians, a primary one with its secondary ends towards the poles
        for (let lonIndex = 0; lonIndex < Math.round(360 / incrSecondary); lonIndex++) {
            const lon = -180 + lonIndex * incrSecondary;
            const name = GraticuleUtil.toMeridianName(lon);
            if (isMultiple(lon, incrPrimary)) {
                addLine([[lon, -maxLatS], [lon, -maxLatP]], secondary, name, []);
                addLine([[lon, -maxLatP], [lon, maxLatP]], primary, name, [[lon, half]]);
                addLine([[lon, maxLatP], [lon, maxLatS]], secondary, name, []);
            } else {
                addLine([[lon, -maxLatS], [lon, maxLatS]], secondary, name, [[lon, half]]);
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
            const labelAt: Position[] = [];
            for (let labelLon = 0; labelLon < 360; labelLon += GraticuleUtil.LABEL_LON_INCR) {
                labelAt.push([(labelLon + half + 180) % 360 - 180, lat]);
            }
            addLine(coordinates, isPrimary ? primary : secondary, GraticuleUtil.toParallelName(lat), labelAt);
        }

        return features;

    }

}

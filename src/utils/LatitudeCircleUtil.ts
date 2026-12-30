import { Position } from "geojson";
import { IGeoJsonLayerFeature } from "../components/types/IGeoJsonLayer";

/**
 * milliseconds of a julian century
 */
const MS_PER_CENTURY = 36525 * 86400000;
/**
 * J2000.0, 2000-01-01 12:00 TT (as UTC, the difference does not matter here)
 */
const J2000_MS = Date.UTC(2000, 0, 1, 12);

/**
 * the tropics and polar circles as geojson features, for the built-in layer of that name
 *
 * @author deprojected
 * @since 12.12.2026
 */
export class LatitudeCircleUtil {

    /**
     * name of the attribute telling the kind of circle, its values are TROPIC and POLAR
     */
    static readonly TYPE_FIELD = 'type';
    static readonly NAME_FIELD = 'name';
    /**
     * the names of old maps, for the style vintage, as for the oceans (see scripts/name-seas-latin.mjs)
     */
    static readonly LATIN_FIELD = 'latin';
    static readonly TROPIC = 'tropic';
    static readonly POLAR = 'polar circle';

    /**
     * mean obliquity of the ecliptic in degrees at the given instant (IAU 1976, linear term only, good to well under 0.001° for centuries around J2000)
     * it decreases by about 0.013° per century, the circles drift with it (the polar circles by roughly 15 m per year)
     */
    static obliquity(instant: number): number {
        const t = (instant - J2000_MS) / MS_PER_CENTURY;
        return 23.439291 - 0.0130042 * t;
    }

    /**
     * tropic of cancer and capricorn at the obliquity, the arctic and antarctic circle at its complement, as closed circles (ending a full turn east of where they start)
     */
    static toFeatures(instant = Date.now()): IGeoJsonLayerFeature[] {

        const tropic = LatitudeCircleUtil.obliquity(instant);
        const polar = 90 - tropic;

        const toCircle = (name: string, latin: string, type: string, lat: number): IGeoJsonLayerFeature => {
            const coordinates: Position[] = [];
            for (let lon = -180; lon <= 180; lon += 90) {
                coordinates.push([lon, lat]);
            }
            return {
                geometry: { type: 'LineString', coordinates },
                properties: { [LatitudeCircleUtil.NAME_FIELD]: name, [LatitudeCircleUtil.LATIN_FIELD]: latin, [LatitudeCircleUtil.TYPE_FIELD]: type },
            };
        };

        return [
            toCircle('Arctic Circle', 'Circulus Arcticus', LatitudeCircleUtil.POLAR, polar),
            toCircle('Tropic of Cancer', 'Tropicus Cancri', LatitudeCircleUtil.TROPIC, tropic),
            toCircle('Tropic of Capricorn', 'Tropicus Capricorni', LatitudeCircleUtil.TROPIC, -tropic),
            toCircle('Antarctic Circle', 'Circulus Antarcticus', LatitudeCircleUtil.POLAR, -polar),
        ];

    }

}

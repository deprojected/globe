import { Position } from "geojson";
import { IGeoJsonLayerFeature } from "../components/types/IGeoJsonLayer";

/**
 * the corners of the international date line from north to south, straight in lon/lat between them
 * from the geographic lines of natural earth (public domain), without the steps between the corners, a few places on its bent stretches kept, so it stays within about 0.1° of it
 */
const CORNERS: Position[] = [
    [180, 90], [180, 75],
    // east of wrangel island and through the bering strait, between the diomede islands
    [-174.13, 71.54], [-171.47, 69.79], [-169, 68], [-169, 65.5],
    // west of saint lawrence island and of the aleutians
    [-173.79, 63.05], [-179.49, 59.81], [175.08, 56.43], [170, 53], [180, 48],
    // around kiribati, whose line islands have the first hours of a day (since 1995)
    [180, -2.5], [-158.49, -2.5], [-158.49, -0.23], [-160.64, 1.5], [-160.64, 4.94], [-155.53, 4.94], [-150, -9.91], [-150, -11.65], [-154.57, -11.65], [-156.08, -5.84], [-169.4, -5.84],
    // between samoa and tokelau, west of the line since the end of 2011, and american samoa
    [-170.99, -9.43], [-171.29, -11.06], [-171, -13.97], [-171.24, -14.43], [-172.5, -15],
    // east of tonga, the kermadec and the chatham islands
    [-172.5, -45], [180, -51.01], [180, -90],
];

/**
 * the international date line as a geojson feature, for the built-in layer of that name
 *
 * @author deprojected
 * @since 30.12.2026
 */
export class DateLineUtil {

    static readonly NAME_FIELD = 'name';
    static readonly NAME = 'International Date Line';
    /**
     * for the style vintage, a name formed anew, there was no such line on old maps
     */
    static readonly LATIN_FIELD = 'latin';
    static readonly LATIN = 'Linea Mutationis Diei';

    /**
     * its name is on the two long straight stretches, in the north and the south pacific, clear of its zigzags
     */
    static readonly LABEL_AT: Position[] = [[180, 25], [-172.5, -31]];

    static toFeatures(): IGeoJsonLayerFeature[] {
        return [{
            geometry: { type: 'LineString', coordinates: CORNERS.map(p => [...p]) },
            properties: { [DateLineUtil.NAME_FIELD]: DateLineUtil.NAME, [DateLineUtil.LATIN_FIELD]: DateLineUtil.LATIN },
            labelAt: DateLineUtil.LABEL_AT,
        }];
    }

}

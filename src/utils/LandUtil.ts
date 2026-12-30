import { AssetUtil } from "./AssetUtil";
import { JsonLoader } from "./JsonLoader";

export interface ILandArea {
    rings: number[][][];
    west: number;
    east: number;
    south: number;
    north: number;
}

/**
 * the caspian sea belongs to no country in the file, for a line across the oceans it is land
 */
const CASPIAN: number[][] = [[46, 36], [55, 36], [55, 48], [46, 48], [46, 36]];

/**
 * even-odd over all rings, the polygons of the file end at the antimeridian (LabelPickUtil.isInside takes any polygon, it is too slow for thousands of places)
 */
const isInside = (rings: number[][][], lon: number, lat: number): boolean => {
    let inside = false;
    for (const ring of rings) {
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
            const [lonI, latI] = ring[i];
            const [lonJ, latJ] = ring[j];
            if ((latI > lat) !== (latJ > lat) && lon < (lonJ - lonI) * (lat - latI) / (latJ - latI) + lonI) {
                inside = !inside;
            }
        }
    }
    return inside;
};

/**
 * where there is land, by the countries file, inland waters count as land: the large lakes cut out of the countries (see scripts/cut-lakes.mjs) are taken from the oceans file
 *
 * @author deprojected
 * @since 30.12.2026
 */
export class LandUtil {

    private static loading: Promise<ILandArea[]> | undefined;

    /**
     * loaded once, a load that failed is tried again by the next call
     */
    static load(): Promise<ILandArea[]> {
        LandUtil.loading ??= Promise.all(['images/custom.geo6.json', 'images/oceans.json'].map(path => new JsonLoader().load(AssetUtil.url(path)))).then(([countries, oceans]) => LandUtil.toAreas(countries, oceans)).catch(e => {
            LandUtil.loading = undefined;
            throw e;
        });
        return LandUtil.loading;
    }

    /**
     * the polygons of the countries, of the lakes among the oceans and the caspian sea, with their bounds
     */
    static toAreas(countries: any, oceans?: any): ILandArea[] {
        const lakes = (oceans?.features ?? []).filter(({ properties }: any) => properties?.lake);
        const polygons: number[][][][] = [...(countries?.features ?? []), ...lakes].flatMap(({ geometry }: any) => geometry?.type === 'Polygon' ? [geometry.coordinates] : geometry?.type === 'MultiPolygon' ? geometry.coordinates : []);
        return [...polygons, [CASPIAN]].map(rings => {
            const area = { rings, west: 180, east: -180, south: 90, north: -90 };
            rings[0].forEach(([lon, lat]) => {
                area.west = Math.min(area.west, lon);
                area.east = Math.max(area.east, lon);
                area.south = Math.min(area.south, lat);
                area.north = Math.max(area.north, lat);
            });
            return area;
        });
    }

    /**
     * those that may reach within some degrees of latitude of a place, for many places close to it
     */
    static toNear(areas: ILandArea[], { lon, lat }: { lon: number, lat: number }, deg: number): ILandArea[] {
        // the degrees of longitude at the latitude closest to the pole, all of them around it
        const edge = Math.abs(lat) + deg;
        const lonDeg = edge < 89 ? deg / Math.cos(edge * Math.PI / 180) : 360;
        return areas.filter(({ west, east, south, north }) => lat + deg >= south && lat - deg <= north && [-360, 0, 360].some(turn => lon + turn + lonDeg >= west && lon + turn - lonDeg <= east));
    }

    static isLand(areas: ILandArea[], lon: number, lat: number): boolean {
        return areas.some(({ rings, west, east, south, north }) => lon >= west && lon <= east && lat >= south && lat <= north && isInside(rings, lon, lat));
    }

}

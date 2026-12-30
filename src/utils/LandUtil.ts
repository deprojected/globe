import { AssetUtil } from "./AssetUtil";
import { JsonLoader } from "./JsonLoader";

interface ILandArea {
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
 * where there is land, by the countries file (inland waters count as land)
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
        LandUtil.loading ??= new JsonLoader().load(AssetUtil.url('images/custom.geo6.json')).then(LandUtil.toAreas).catch(e => {
            LandUtil.loading = undefined;
            throw e;
        });
        return LandUtil.loading;
    }

    /**
     * the polygons of a feature collection with their bounds
     */
    static toAreas(geojson: any): ILandArea[] {
        const polygons: number[][][][] = (geojson?.features ?? []).flatMap(({ geometry }: any) => geometry?.type === 'Polygon' ? [geometry.coordinates] : geometry?.type === 'MultiPolygon' ? geometry.coordinates : []);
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

    static isLand(areas: ILandArea[], lon: number, lat: number): boolean {
        return areas.some(({ rings, west, east, south, north }) => lon >= west && lon <= east && lat >= south && lat <= north && isInside(rings, lon, lat));
    }

}

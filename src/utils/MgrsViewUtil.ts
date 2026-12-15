import { Vector3 } from "three";
import { IGeoJsonLayerFeature } from "../components/types/IGeoJsonLayer";
import { IViewApi } from "../components/types/IControlsProps";
import { GroundLabelUtil } from "./GroundLabelUtil";
import { IMgrsExtent, MgrsUtil, TMgrsLevel } from "./MgrsUtil";

/**
 * the screen is sampled in this many columns and rows, where the rays meet the globe gives the extent seen and the size of a pixel on the ground
 */
const SAMPLE_COLUMNS = 16;
const SAMPLE_ROWS = 10;
const EARTH_RADIUS_KM = 6371;
/**
 * the extent is rounded outward to multiples of these (degrees), so a small move of the view keeps the cells as they are
 */
const SNAP: Record<TMgrsLevel, number> = { 'zone': 8, '100km': 1, '10km': 0.1 };

/**
 * the distance of two positions on the ground in km (haversine on a sphere, plenty for the size of a pixel)
 */
const toDistanceKm = (a: { lon: number, lat: number }, b: { lon: number, lat: number }): number => {
    const toRad = Math.PI / 180;
    const dLat = (b.lat - a.lat) * toRad;
    const dLon = (b.lon - a.lon) * toRad;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * toRad) * Math.cos(b.lat * toRad) * Math.sin(dLon / 2) ** 2;
    return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
};

/**
 * the mgrs grid for the current view: the cells of the finest level that is still readable, within what is seen of the globe
 *
 * @author deprojected
 * @since 16.12.2026
 */
export class MgrsViewUtil {

    /**
     * the extent rounded outward to multiples of the level's snap, all longitudes stay all
     */
    static toSnapped(extent: IMgrsExtent, level: TMgrsLevel): IMgrsExtent {
        const snap = SNAP[level];
        const all = extent.west === -180 && extent.east === 180;
        return {
            west: all ? -180 : Math.max(-180, Math.floor(extent.west / snap) * snap),
            east: all ? 180 : Math.min(180, Math.ceil(extent.east / snap) * snap),
            south: Math.max(-90, Math.floor(extent.south / snap) * snap),
            north: Math.min(90, Math.ceil(extent.north / snap) * snap),
        };
    }

    /**
     * the grid for the view, a key telling the level and extent (the same key, the same cells), undefined where the globe is not seen
     * @param previousKey the key of the grid shown, its cells are not made again where the key stays the same (features undefined then)
     */
    static toGrid(viewApi: IViewApi, degS: number, previousKey?: string): { key: string, features?: IGeoJsonLayerFeature[] } | undefined {
        const rect = viewApi.getCanvas().getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) {
            return undefined;
        }
        const dx = rect.width / SAMPLE_COLUMNS;
        const dy = rect.height / SAMPLE_ROWS;
        const hits: ({ lon: number, lat: number } | undefined)[][] = [];
        for (let row = 0; row <= SAMPLE_ROWS; row++) {
            hits.push([]);
            for (let column = 0; column <= SAMPLE_COLUMNS; column++) {
                const { origin, direction } = viewApi.getRay(rect.left + column * dx, rect.top + row * dy);
                // at sea level, like the grid is drawn
                hits[row].push(GroundLabelUtil.intersectSurface(new Vector3(...origin), new Vector3(...direction), degS));
            }
        }
        // the size of a pixel on the ground: the median over neighbouring samples that both meet the globe
        const kmPerPx: number[] = [];
        for (let row = 0; row <= SAMPLE_ROWS; row++) {
            for (let column = 0; column < SAMPLE_COLUMNS; column++) {
                const a = hits[row][column];
                const b = hits[row][column + 1];
                if (a && b) {
                    kmPerPx.push(toDistanceKm(a, b) / dx);
                }
            }
        }
        const positions = hits.flat().filter((p): p is { lon: number, lat: number } => !!p);
        // where the rim of the globe is in view, part of what is seen lies between the samples and the rim
        const margin = positions.length < hits.flat().length ? 0.3 : 0.15;
        const extent = MgrsUtil.toExtent(positions, margin);
        if (!extent || kmPerPx.length === 0) {
            return undefined;
        }
        kmPerPx.sort((a, b) => a - b);
        const level = MgrsUtil.toLevel(kmPerPx[Math.floor(kmPerPx.length / 2)], extent);
        const snapped = MgrsViewUtil.toSnapped(extent, level);
        const key = `${level} ${snapped.west} ${snapped.east} ${snapped.south} ${snapped.north}`;
        // the same grid as before is not made again
        return key === previousKey ? { key } : { key, features: MgrsUtil.toFeatures(level, snapped) };
    }

}

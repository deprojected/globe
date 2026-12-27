import { Position } from "geojson";
import { IGeoJsonLayer, IGeoJsonLayerFeature } from "../components/types/IGeoJsonLayer";
import { GeoJsonLayerGeometryUtil } from "./GeoJsonLayerGeometryUtil";

/**
 * screen position (client pixels) of a geographic position, undefined where it can not be seen (the far side of the globe, behind the camera)
 */
export type TLabelProjector = (lon: number, lat: number) => { x: number, y: number } | undefined;

/**
 * a feature found for a label: its name and where the label goes
 */
export interface ILabelPick {
    text: string;
    lon: number;
    lat: number;
    /**
     * id of the layer the feature belongs to
     */
    layerId: string;
    feature: IGeoJsonLayerFeature;
}

/**
 * the closest place of one feature to the pointer
 */
interface ICandidate {
    distance: number;
    lon: number;
    lat: number;
}

/**
 * longest step along a line, in degrees, before it is measured on screen
 * lines are straight in lon/lat, on the globe they curve, so long segments (the graticule's) are split
 */
const MAX_STEP_DEG = 1;

/**
 * finding the feature under the pointer when a label is placed ("add label")
 * the layers are searched top down as listed (points, lines, polygons, see GeoJsonLayerUtil.sortByKind), the first layer with a point or line within the tolerance, or a polygon containing the pointer, gives the label
 * so a polygon never takes the place of a point or a line drawn over it
 *
 * @author deprojected
 * @since 08.12.2026
 */
export class LabelPickUtil {

    /**
     * distance in pixels within which a point or line counts as hit, polygons count only with the pointer inside
     */
    static readonly TOLERANCE_PX = 6;

    /**
     * the name of the feature under the pointer, undefined if there is none
     * @param layers in list order, only visible layers with a label field are searched
     * @param ground the geographic position on the surface under the pointer, undefined if the pointer is off the globe (points and lines are still found within the tolerance, polygons not)
     */
    static pick(layers: IGeoJsonLayer[], x: number, y: number, ground: { lon: number, lat: number } | undefined, project: TLabelProjector, tolerance = LabelPickUtil.TOLERANCE_PX): ILabelPick | undefined {
        for (const layer of layers) {
            const labelField = layer.labelField;
            if (!layer.visible || !labelField) {
                continue;
            }
            let best: (ICandidate & { text: string, feature: IGeoJsonLayerFeature }) | undefined;
            for (const feature of layer.features) {
                const value = feature.properties[labelField];
                if (value === null || value === undefined || String(value).trim() === '') {
                    continue;
                }
                const candidate = LabelPickUtil.measure(feature, x, y, ground, project);
                if (candidate && candidate.distance <= tolerance && (!best || candidate.distance < best.distance)) {
                    best = { ...candidate, text: String(value), feature };
                }
            }
            if (best) {
                return { text: best.text, lon: best.lon, lat: best.lat, layerId: layer.id, feature: best.feature };
            }
        }
        return undefined;
    }

    /**
     * the closest place of a feature to the pointer, in pixels, undefined if none of it can be seen
     * points: the point itself (the label goes onto it), lines: the closest place along them, polygons: the ground under the pointer if it is inside, else none
     */
    static measure(feature: IGeoJsonLayerFeature, x: number, y: number, ground: { lon: number, lat: number } | undefined, project: TLabelProjector): ICandidate | undefined {
        const { geometry } = feature;
        switch (geometry.type) {
            case 'Point':
                return LabelPickUtil.measurePoints([geometry.coordinates], x, y, project);
            case 'MultiPoint':
                return LabelPickUtil.measurePoints(geometry.coordinates, x, y, project);
            case 'LineString':
                return LabelPickUtil.measureLines([geometry.coordinates], x, y, project);
            case 'MultiLineString':
                return LabelPickUtil.measureLines(geometry.coordinates, x, y, project);
            case 'Polygon':
                return LabelPickUtil.measurePolygons([geometry.coordinates], ground);
            case 'MultiPolygon':
                return LabelPickUtil.measurePolygons(geometry.coordinates, ground);
        }
    }

    static measurePoints(points: Position[], x: number, y: number, project: TLabelProjector): ICandidate | undefined {
        let best: ICandidate | undefined;
        for (const [lon, lat] of points) {
            const p = project(lon, lat);
            if (p) {
                const distance = Math.hypot(p.x - x, p.y - y);
                if (!best || distance < best.distance) {
                    best = { distance, lon, lat };
                }
            }
        }
        return best;
    }

    /**
     * closest place along lines (or rings, closed by their last position), split into steps of at most MAX_STEP_DEG
     */
    static measureLines(lines: Position[][], x: number, y: number, project: TLabelProjector): ICandidate | undefined {
        let best: ICandidate | undefined;
        for (const line of lines) {
            for (let i = 1; i < line.length; i++) {
                const [lonA, latA] = line[i - 1];
                let [lonB] = line[i];
                const latB = line[i][1];
                // the short way across the antimeridian
                lonB += Math.round((lonA - lonB) / 360) * 360;
                const steps = Math.max(1, Math.ceil(Math.max(Math.abs(lonB - lonA), Math.abs(latB - latA)) / MAX_STEP_DEG));
                let prev = project(lonA, latA);
                let prevLon = lonA;
                let prevLat = latA;
                for (let s = 1; s <= steps; s++) {
                    const lon = lonA + (lonB - lonA) * s / steps;
                    const lat = latA + (latB - latA) * s / steps;
                    const next = project(lon, lat);
                    if (prev && next) {
                        const t = LabelPickUtil.toSegmentParam(prev.x, prev.y, next.x, next.y, x, y);
                        const distance = Math.hypot(prev.x + (next.x - prev.x) * t - x, prev.y + (next.y - prev.y) * t - y);
                        if (!best || distance < best.distance) {
                            const lonT = prevLon + (lon - prevLon) * t;
                            best = { distance, lon: ((lonT + 540) % 360) - 180, lat: prevLat + (lat - prevLat) * t };
                        }
                    }
                    prev = next;
                    prevLon = lon;
                    prevLat = lat;
                }
            }
        }
        return best;
    }

    /**
     * inside a polygon: distance 0 at the ground under the pointer, outside none (no tolerance, a polygon is found by its area only)
     */
    static measurePolygons(polygons: Position[][][], ground: { lon: number, lat: number } | undefined): ICandidate | undefined {
        if (ground && polygons.some(rings => LabelPickUtil.isInside(rings, ground.lon, ground.lat))) {
            return { distance: 0, lon: ground.lon, lat: ground.lat };
        }
        return undefined;
    }

    /**
     * even-odd test of a position against the rings of a polygon (holes excluded), in lon/lat
     * the rings are unwrapped across the antimeridian (and closed along the pole if they run around one, see GeoJsonLayerGeometryUtil.toRing), so the position is tried a full turn either way as well
     */
    static isInside(rings: Position[][], lon: number, lat: number): boolean {
        const unwrapped = rings.map(ring => GeoJsonLayerGeometryUtil.toRing(ring).ring).filter(ring => ring.length >= 3);
        return [0, -360, 360].some(shift => {
            let inside = false;
            for (const ring of unwrapped) {
                for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
                    const [lonI, latI] = ring[i];
                    const [lonJ, latJ] = ring[j];
                    if ((latI > lat) !== (latJ > lat) && lon + shift < (lonJ - lonI) * (lat - latI) / (latJ - latI) + lonI) {
                        inside = !inside;
                    }
                }
            }
            return inside;
        });
    }

    /**
     * parameter (0..1) of the point on segment a-b closest to p
     */
    static toSegmentParam(ax: number, ay: number, bx: number, by: number, px: number, py: number): number {
        const dx = bx - ax;
        const dy = by - ay;
        const lengthSq = dx * dx + dy * dy;
        return lengthSq > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSq)) : 0;
    }

}

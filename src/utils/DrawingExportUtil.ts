import { FeatureCollection, Geometry, MultiPolygon, Polygon, Position } from "geojson";
import { IDrawing } from "../components/types/IDrawing";
import { DrawingUtil } from "./DrawingUtil";
import { GreatCircleUtil, TLonLat } from "./GreatCircleUtil";
import { PolygonToolUtil } from "./PolygonToolUtil";

/**
 * decimals of the longitudes and latitudes written, about 10 cm, as RFC 7946 suggests
 */
const DECIMALS = 6;
const round = (value: number): number => {
    const factor = 10 ** DECIMALS;
    // no -0
    return Math.round(value * factor) / factor + 0;
};

const toRounded = (positions: Position[]): Position[] => positions
    .map(([lon, lat]) => [round(lon), round(lat)])
    .filter(([lon, lat], i, all) => i === 0 || lon !== all[i - 1][0] || lat !== all[i - 1][1]);

/**
 * a polygon as geodata has it: in -180..180, cut along the antimeridian and closed along the pole where it reaches there, counterclockwise
 */
const toPolygon = (geometry: Polygon | MultiPolygon): Geometry => {
    const parts = PolygonToolUtil.toParts(geometry);
    // without any it is too small to be rounded
    return parts.length === 0 ? geometry : PolygonToolUtil.toGeometry(parts);
};

const toLine = (coordinates: Position[]): Geometry => {
    const runs = GreatCircleUtil.splitAtAntimeridian(coordinates as TLonLat[]).map(toRounded).filter(run => run.length > 1);
    // too short to be rounded
    if (runs.length === 0) {
        return { type: 'LineString', coordinates };
    }
    return runs.length === 1 ? { type: 'LineString', coordinates: runs[0] } : { type: 'MultiLineString', coordinates: runs };
};

/**
 * the elements of a drawn group as a geojson file for other programs (RFC 7946): great circle edges with their steps, as edges are straight in lon/lat there, and nothing across the antimeridian
 *
 * @author deprojected
 * @since 29.12.2026
 */
export class DrawingExportUtil {

    /**
     * @param group the name of the collection, which QGIS and others take as the name of the layer
     */
    static toCollection(group: string, drawings: IDrawing[]): FeatureCollection & { name: string } {
        return {
            type: 'FeatureCollection',
            name: group,
            features: drawings.map(drawing => {
                const { geometry, properties } = DrawingUtil.toFeature(drawing);
                return {
                    type: 'Feature',
                    properties: { ...properties },
                    geometry: geometry.type === 'LineString' ? toLine(geometry.coordinates)
                        : geometry.type === 'Polygon' || geometry.type === 'MultiPolygon' ? toPolygon(geometry)
                            : { type: 'Point', coordinates: toRounded(drawing.positions)[0] },
                };
            }),
        };
    }

    /**
     * i.e. "my-routes.geojson", letters of all languages stay
     */
    static toFileName(group: string): string {
        return `${group.trim().replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '') || 'drawings'}.geojson`;
    }

    static download(group: string, drawings: IDrawing[]): void {
        const blob = new Blob([JSON.stringify(DrawingExportUtil.toCollection(group, drawings))], { type: 'application/geo+json' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = DrawingExportUtil.toFileName(group);
        link.click();
        URL.revokeObjectURL(url);
    }

}

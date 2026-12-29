import { FeatureCollection, Geometry, Position } from "geojson";
import { IDrawing } from "../components/types/IDrawing";
import { DrawingUtil } from "./DrawingUtil";
import { GeoJsonLayerGeometryUtil } from "./GeoJsonLayerGeometryUtil";
import { GreatCircleUtil, TLonLat } from "./GreatCircleUtil";

/**
 * decimals of the longitudes and latitudes written, about 10 cm, as RFC 7946 suggests
 */
const DECIMALS = 6;
/**
 * a part of a polygon with less than this (in square degrees) is a sliver left by rounding
 */
const MIN_AREA = 1e-11;

type TRing = [number, number][];

const round = (value: number): number => {
    const factor = 10 ** DECIMALS;
    // no -0
    return Math.round(value * factor) / factor + 0;
};

const toRounded = (positions: Position[]): Position[] => positions
    .map(([lon, lat]) => [round(lon), round(lat)])
    .filter(([lon, lat], i, all) => i === 0 || lon !== all[i - 1][0] || lat !== all[i - 1][1]);

/**
 * positive for a counterclockwise ring, measured from its first position, which keeps the numbers small
 */
const toArea = (ring: Position[]): number => {
    const [lon0, lat0] = ring[0];
    return ring.reduce((sum, [lonA, latA], i) => {
        const [lonB, latB] = ring[(i + 1) % ring.length];
        return sum + (lonA - lon0) * (latB - lat0) - (lonB - lon0) * (latA - lat0);
    }, 0) / 2;
};

/**
 * the parts of a ring on one side of a meridian, all of it if it does not reach across
 * the pieces of the ring on that side are joined along the meridian: sorted by latitude their ends are the borders of the stretches inside of the polygon, so each two of them belong together
 */
const cutAt = (ring: TRing, lon: number, side: 'east' | 'west'): TRing[] => {

    const isInside = (p: [number, number]) => side === 'east' ? p[0] > lon : p[0] < lon;
    const firstOutside = ring.findIndex(p => !isInside(p));
    if (firstOutside < 0) {
        return [ring];
    }

    const chains: TRing[] = [];
    let chain: TRing | undefined;
    for (let i = 0; i < ring.length; i++) {
        const a = ring[(firstOutside + i) % ring.length];
        const b = ring[(firstOutside + i + 1) % ring.length];
        if (isInside(a) !== isInside(b)) {
            const crossing: [number, number] = [lon, a[1] + (b[1] - a[1]) * (lon - a[0]) / (b[0] - a[0])];
            if (chain) {
                chain.push(crossing);
                chains.push(chain);
                chain = undefined;
            } else {
                chain = [crossing];
            }
        }
        if (isInside(b)) {
            chain?.push(b);
        }
    }

    const ends = chains.flatMap((c, index) => [{ index, start: true, lat: c[0][1] }, { index, start: false, lat: c[c.length - 1][1] }]).sort((a, b) => a.lat - b.lat);
    const partnerOf = (index: number, start: boolean) => ends[ends.findIndex(e => e.index === index && e.start === start) ^ 1];
    const used = new Set<number>();
    const result: TRing[] = [];
    chains.forEach((_chain, first) => {
        if (used.has(first)) {
            return;
        }
        const joined: TRing = [];
        let next = { index: first, start: true };
        while (!used.has(next.index)) {
            used.add(next.index);
            // entered at its end a chain is walked backwards, which only an outline that crosses itself needs
            joined.push(...(next.start ? chains[next.index] : [...chains[next.index]].reverse()));
            next = partnerOf(next.index, !next.start);
        }
        result.push(joined);
    });
    return result;

};

/**
 * a polygon as geodata has it: in -180..180, cut along the antimeridian and closed along the pole where it reaches there, counterclockwise
 */
const toPolygon = (coordinates: Position[]): Geometry => {
    const { ring } = GeoJsonLayerGeometryUtil.toRing(coordinates);
    const lons = ring.map(([lon]) => lon);
    const firstTurn = Math.floor((Math.min(...lons) + 180) / 360);
    const lastTurn = Math.floor((Math.max(...lons) + 180) / 360);
    const parts: Position[][] = [];
    for (let turn = firstTurn; turn <= lastTurn; turn++) {
        const shift = turn * 360;
        cutAt(ring, shift - 180, 'east').flatMap(part => cutAt(part, shift + 180, 'west')).forEach(part => {
            const closed = toRounded([...part, part[0]].map(([lon, lat]) => [lon - shift, lat]));
            const area = toArea(closed);
            if (closed.length >= 4 && Math.abs(area) >= MIN_AREA) {
                parts.push(area > 0 ? closed : closed.reverse());
            }
        });
    }
    // too small to be rounded
    if (parts.length === 0) {
        return { type: 'Polygon', coordinates: [coordinates] };
    }
    return parts.length === 1 ? { type: 'Polygon', coordinates: parts } : { type: 'MultiPolygon', coordinates: parts.map(part => [part]) };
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
                        : geometry.type === 'Polygon' ? toPolygon(geometry.coordinates[0])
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

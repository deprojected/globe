import { Position } from 'geojson';
import { TGeoJsonLayerGeometry } from '../components/types/IGeoJsonLayer';
import { BufferUtil } from './BufferUtil';
import { DrawingUtil } from './DrawingUtil';
import { LabelPickUtil } from './LabelPickUtil';
import { PolygonToolUtil, TParts } from './PolygonToolUtil';

const box = (west: number, south: number, east: number, north: number): Position[] => [[west, south], [east, south], [east, north], [west, north], [west, south]];
const polygon = (...rings: Position[][]): TGeoJsonLayerGeometry => ({ type: 'Polygon', coordinates: rings });
const toArea = (parts: TParts) => parts.flat().reduce((sum, ring) => sum + ring.slice(1).reduce((s, b, i) => s + (ring[i][0] * b[1] - b[0] * ring[i][1]) / 2, 0), 0);
// as the layers and the globe see it
const has = (parts: TParts, lon: number, lat: number) => parts.some(rings => LabelPickUtil.isInside(rings, lon, lat));
const A = PolygonToolUtil.toParts(polygon(box(0, 0, 10, 10)));
const B = PolygonToolUtil.toParts(polygon(box(5, 0, 20, 10)));

/**
 * places all over the globe, none of them at a round number
 */
const PLACES = Array.from({ length: 800 }, (_v, i) => ({ lat: Math.asin(1 - 2 * (i + 0.5) / 800) * 180 / Math.PI, lon: (i * 137.508) % 360 - 180 }));

describe('PolygonToolUtil', () => {

    it('intersects, joins and subtracts', () => {
        expect(toArea(PolygonToolUtil.combine('intersect', A, B))).toBeCloseTo(50, 6);
        expect(toArea(PolygonToolUtil.combine('union', A, B))).toBeCloseTo(200, 6);
        expect(toArea(PolygonToolUtil.combine('difference', A, B))).toBeCloseTo(50, 6);
        expect(PolygonToolUtil.combine('intersect', A, PolygonToolUtil.toParts(polygon(box(30, 0, 40, 10))))).toEqual([]);
        expect(PolygonToolUtil.combine('difference', A, A)).toEqual([]);
    });

    it('makes and keeps holes', () => {
        const ring = PolygonToolUtil.combine('difference', A, PolygonToolUtil.toParts(polygon(box(2, 2, 4, 4))));
        expect(ring).toHaveLength(1);
        expect(ring[0]).toHaveLength(2);
        expect(toArea(PolygonToolUtil.toParts(PolygonToolUtil.toGeometry(ring)))).toBeCloseTo(96, 6);
        expect(has(ring, 3, 3)).toBe(false);
    });

    it('works across the antimeridian, also with a hole there', () => {
        const across = PolygonToolUtil.toParts(polygon([[170, 0], [-170, 0], [-170, 10], [170, 10], [170, 0]], [[175, 2], [-175, 2], [-175, 8], [175, 8], [175, 2]]));
        expect(toArea(across)).toBeCloseTo(140, 6);
        const cut = PolygonToolUtil.combine('intersect', across, PolygonToolUtil.toParts(polygon(box(160, 0, 180, 5))));
        expect(toArea(cut)).toBeCloseTo(35, 6);
        expect(has(cut, 172, 4)).toBe(true);
        expect(has(cut, 178, 4)).toBe(false);
        expect(PolygonToolUtil.toOutlines(across).every(line => line.every(([lon], i) => i === 0 || Math.abs(lon) < 180 || Math.abs(line[i - 1][0]) < 180))).toBe(true);
    });

    it('fills a buffer where its distance says so, across the antimeridian, around the poles, larger than half of the earth, with holes and inwards', () => {
        const cases: [TGeoJsonLayerGeometry, number][] = [
            [{ type: 'Point', coordinates: [20, 30] }, 1500],
            [{ type: 'Point', coordinates: [179, -20] }, 2000],
            [{ type: 'Point', coordinates: [40, 80] }, 3000],
            [{ type: 'Point', coordinates: [40, -20] }, 13000],
            [{ type: 'LineString', coordinates: [[-180, 0], [-90, 0], [0, 0], [90, 0], [180, 0]] }, 2000],
            [polygon(box(-30, -30, 30, 30)), 1000],
            [polygon(box(-30, -30, 30, 30)), -1000],
            [polygon([[0, 60], [90, 60], [180, 60], [-90, 60], [0, 60]]), 1000],
        ];
        cases.forEach(([source, radiusKm]) => {
            const parts = PolygonToolUtil.toBufferParts(source, radiusKm);
            const wrong = PLACES.filter(({ lon, lat }) => {
                const distanceKm = BufferUtil.toRadiusKm(source, lon, lat);
                return Math.abs(distanceKm - radiusKm) > 30 && has(parts, lon, lat) !== distanceKm < radiusKm;
            });
            expect(wrong, `${source.type} ${radiusKm}`).toEqual([]);
        });
    // takes 3 s alone, more than the default limit of 5 s on a busy computer
    }, 20000);

    it('gives the same answer as both polygons do at every place', () => {
        const a = PolygonToolUtil.toBufferParts({ type: 'Point', coordinates: [170, 75] }, 3500);
        const b = PolygonToolUtil.toBufferParts({ type: 'Point', coordinates: [-120, 40] }, 5500);
        const intersected = PolygonToolUtil.combine('intersect', a, b);
        const joined = PolygonToolUtil.combine('union', a, b);
        const subtracted = PolygonToolUtil.combine('difference', b, a);
        PLACES.forEach(({ lon, lat }) => {
            const [inA, inB] = [has(a, lon, lat), has(b, lon, lat)];
            expect([has(intersected, lon, lat), has(joined, lon, lat), has(subtracted, lon, lat)], `${lon} ${lat}`).toEqual([inA && inB, inA || inB, inB && !inA]);
        });
    });

    it('is kept as a drawing, damaged ones are dropped', () => {
        const drawing = DrawingUtil.createShape('A ∩ B', '', PolygonToolUtil.combine('intersect', A, B));
        expect(drawing).toMatchObject({ kind: 'polygon', group: 'polygons', positions: [] });
        expect(DrawingUtil.sanitize(JSON.parse(JSON.stringify(drawing)))).toEqual(drawing);
        expect(DrawingUtil.toFeature(drawing).geometry.type).toBe('Polygon');
        [[], [[]], [[[[0, 0], [1, 1], [0, 0]]]], [[[[0, 0], [1, 'x'], [1, 1], [0, 0]]]], 'x'].forEach(parts => expect(DrawingUtil.sanitize({ ...drawing, parts })).toBeUndefined());
        expect(DrawingUtil.sanitize({ ...drawing, kind: 'line' })).toBeUndefined();
    });

});

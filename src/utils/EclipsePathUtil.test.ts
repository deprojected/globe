import { EclipsePathUtil } from './EclipsePathUtil';
import { EclipseUtil } from './EclipseUtil';

/**
 * greatest eclipse and the path width there, as published by NASA (Espenak)
 */
const PUBLISHED = [
    { name: 'total 2024-04-08', from: Date.UTC(2024, 3, 1), lon: -104.14, lat: 25.29, widthKm: 197.5 },
    { name: 'annular 2023-10-14', from: Date.UTC(2023, 9, 1), lon: -83.10, lat: 11.37, widthKm: 187.2 },
    { name: 'total 2026-08-12', from: Date.UTC(2026, 7, 1), lon: -25.23, lat: 65.22, widthKm: 293.9 },
];

describe('EclipsePathUtil', () => {

    it.each(PUBLISHED)('puts the center of the $name eclipse at the published point of greatest eclipse', ({ from, lon, lat }) => {
        const eclipse = EclipseUtil.search(from, 1)[0];
        const footprint = EclipsePathUtil.toFootprint(eclipse.peak)!;
        expect(footprint.center).toBeDefined();
        const [offsetEast, offsetNorth] = EclipsePathUtil.toLocalOffset([lon, lat], footprint.center!);
        // within 25 kilometers
        expect(Math.hypot(offsetEast, offsetNorth)).toBeLessThan(25);
    });

    it.each(PUBLISHED)('makes the $name path about as wide as published', ({ from, widthKm }) => {
        const eclipse = EclipseUtil.search(from, 1)[0];
        const footprint = EclipsePathUtil.toFootprint(eclipse.peak)!;
        const next = EclipsePathUtil.toFootprint(eclipse.peak + 60000)!;
        const along = EclipsePathUtil.toLocalOffset(footprint.center!, next.center!);
        expect(Math.abs(EclipsePathUtil.toWidth(footprint, along) - widthKm) / widthKm).toBeLessThan(0.1);
    });

    it('traces the 2024-04-08 path from the pacific across mexico and the united states', () => {
        const eclipse = EclipseUtil.search(Date.UTC(2024, 3, 1), 1)[0];
        const path = EclipsePathUtil.toPath(eclipse.peak);
        const center = path.center.flat();
        expect(center.length).toBeGreaterThan(100);
        // dallas (32.8 N, 96.8 W) lies inside the path, somewhat off the center line
        const toNearest = (lonLat: [number, number]) => Math.min(...center.map(point => Math.hypot(...EclipsePathUtil.toLocalOffset(lonLat, point))));
        expect(toNearest([-96.8, 32.8])).toBeLessThan(95);
        // houston (29.8 N, 95.4 W) lies outside of it
        expect(toNearest([-95.4, 29.8])).toBeGreaterThan(110);
        expect(path.limits.length).toBeGreaterThanOrEqual(2);
    });

    it('closes the footprint into a ring while the shadow lies on the earth as a whole', () => {
        const eclipse = EclipseUtil.search(Date.UTC(2024, 3, 1), 1)[0];
        const edges = EclipsePathUtil.toFootprint(eclipse.peak)!.edges;
        expect(edges.length).toBe(1);
        expect(edges[0][0]).toEqual(edges[0][edges[0].length - 1]);
    });

    it('traces a path quickly enough to compute once per eclipse', () => {
        const eclipse = EclipseUtil.search(Date.UTC(2026, 7, 1), 1)[0];
        const start = performance.now();
        EclipsePathUtil.toPath(eclipse.peak);
        expect(performance.now() - start).toBeLessThan(500);
    });

    it('times the center line from where the shadow touches the earth to where it leaves', () => {
        const eclipse = EclipseUtil.search(Date.UTC(2024, 3, 1), 1)[0];
        const track = EclipsePathUtil.toTrack('x', 'total solar eclipse 2024-04-08', eclipse.peak);
        // the center line of 2024-04-08 runs from 16:42 to 19:55 UTC (NASA), within the minute steps
        expect(Math.abs(track.start - Date.UTC(2024, 3, 8, 16, 42))).toBeLessThan(3 * 60000);
        expect(Math.abs(track.end - Date.UTC(2024, 3, 8, 19, 55))).toBeLessThan(3 * 60000);
        expect(track.times.length).toBe(track.coordinates.length);
    });

    it('finds no footprint away from a solar eclipse', () => {
        expect(EclipsePathUtil.toFootprint(Date.UTC(2026, 0, 3, 10))).toBeUndefined();
    });

    it('splits a line where it crosses the date line', () => {
        expect(EclipsePathUtil.splitAtDateLine([[170, 0], [179, 1], [-179, 2], [-170, 3]])).toEqual([[[170, 0], [179, 1]], [[-179, 2], [-170, 3]]]);
    });

});

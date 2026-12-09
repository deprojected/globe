import { Body, Equator, Horizon, Observer } from 'astronomy-engine';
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

    it("times the center line from where the shadow's axis meets the earth to where it leaves", () => {
        const eclipse = EclipseUtil.search(Date.UTC(2024, 3, 1), 1)[0];
        const track = EclipsePathUtil.toCenterTrack('x', 'total solar eclipse 2024-04-08', eclipse.peak);
        // the center line of 2024-04-08 runs from 16:42 to 19:55 UTC (NASA), within the minute steps
        expect(Math.abs(track.start - Date.UTC(2024, 3, 8, 16, 42))).toBeLessThan(3 * 60000);
        expect(Math.abs(track.end - Date.UTC(2024, 3, 8, 19, 55))).toBeLessThan(3 * 60000);
        expect(track.times.length).toBe(track.coordinates.length);
    });

    it('starts and ends the track for keys with the shadow off the earth', () => {
        const eclipse = EclipseUtil.search(Date.UTC(2024, 3, 1), 1)[0];
        const track = EclipsePathUtil.toTrack('x', 'total solar eclipse 2024-04-08', eclipse.peak);
        const center = EclipsePathUtil.toCenterTrack('x', '', eclipse.peak);
        expect(track.start).toBeLessThan(center.start);
        expect(track.end).toBeGreaterThan(center.end);
        expect(EclipsePathUtil.toFootprint(track.start)).toBeUndefined();
        expect(EclipsePathUtil.toFootprint(track.end)).toBeUndefined();
        // waiting at the ends of the center line until the shadow arrives, and after it has left
        expect(track.coordinates[0]).toEqual(center.coordinates[0]);
        expect(track.coordinates[track.coordinates.length - 1]).toEqual(center.coordinates[center.coordinates.length - 1]);
    });

    it('outlines the half shadow far wider than the full shadow, over a longer time', () => {
        const eclipse = EclipseUtil.search(Date.UTC(2024, 3, 1), 1)[0];
        const penumbra = EclipsePathUtil.toFootprint(eclipse.peak, 0)!;
        const umbra = EclipsePathUtil.toFootprint(eclipse.peak)!;
        const along = EclipsePathUtil.toLocalOffset(umbra.center!, EclipsePathUtil.toFootprint(eclipse.peak + 60000)!.center!);
        // the half shadow is about 7000 kilometers across
        expect(EclipsePathUtil.toWidth({ ...penumbra, center: umbra.center }, along)).toBeGreaterThan(5000);
        // the partial eclipse of 2024-04-08 lasts from 15:42 to 20:52 UTC on the earth (NASA)
        const { penumbraStart, penumbraEnd } = EclipsePathUtil.toPath(eclipse.peak);
        expect(Math.abs(penumbraStart! - Date.UTC(2024, 3, 8, 15, 42))).toBeLessThan(5 * 60000);
        expect(Math.abs(penumbraEnd! - Date.UTC(2024, 3, 8, 20, 52))).toBeLessThan(5 * 60000);
    });

    it('nests the lines of equal magnitude between the edges of the half and the full shadow', () => {
        const eclipse = EclipseUtil.search(Date.UTC(2024, 3, 1), 1)[0];
        const umbra = EclipsePathUtil.toFootprint(eclipse.peak)!;
        const along = EclipsePathUtil.toLocalOffset(umbra.center!, EclipsePathUtil.toFootprint(eclipse.peak + 60000)!.center!);
        const widths = [0.8, 0.6, 0.4].map(magnitude => EclipsePathUtil.toWidth({ ...EclipsePathUtil.toFootprint(eclipse.peak, magnitude)!, center: umbra.center }, along));
        expect(widths[0]).toBeGreaterThan(EclipsePathUtil.toWidth(umbra, along));
        expect(widths[1]).toBeGreaterThan(widths[0]);
        expect(widths[2]).toBeGreaterThan(widths[1]);
        // dallas, inside totality, sees magnitude 1; houston, about 100 km south of the path's edge, about 0.94 (NASA)
        // so the 0.8 line passes far beyond houston, about 700 kilometers from the center line
        expect(widths[0] / 2).toBeGreaterThan(500);
        expect(widths[0] / 2).toBeLessThan(900);
    });

    it('finds no footprint away from a solar eclipse', () => {
        expect(EclipsePathUtil.toFootprint(Date.UTC(2026, 0, 3, 10))).toBeUndefined();
    });

    it("runs open outlines up to the earth's edge, where the sun sets eclipsed, in short steps", () => {
        // 2026-08-12 16:53, the half shadow reaches over the arctic into the night
        const instant = Date.UTC(2026, 7, 12, 16, 53);
        const sunAltitude = ([lon, lat]: [number, number]): number => {
            const observer = new Observer(lat, lon, 0);
            const equator = Equator(Body.Sun, new Date(instant), observer, true, true);
            return Horizon(new Date(instant), observer, equator.ra, equator.dec).altitude;
        };
        [0, 0.4, 0.8].forEach(magnitude => {
            const edges = EclipsePathUtil.toFootprint(instant, magnitude)!.edges;
            const ends = edges.flatMap(edge => [edge[0], edge[edge.length - 1]]);
            // the ends not at the date line lie on the horizon
            expect(ends.filter(end => Math.abs(Math.abs(end[0]) - 180) > 1).every(end => Math.abs(sunAltitude(end)) < 0.2)).toBe(true);
            const steps = edges.flatMap(edge => edge.slice(1).map((point, i) => Math.hypot(...EclipsePathUtil.toLocalOffset(edge[i], point))));
            expect(Math.max(...steps)).toBeLessThan(60);
        });
    });

    it('adds points along the great circle between far apart neighbours', () => {
        const dense = EclipsePathUtil.densify([[0, 0], [10, 0], [10.1, 0]], 1);
        expect(dense.length).toBe(12);
        expect(dense[5][0]).toBeCloseTo(5, 6);
        expect(dense[dense.length - 1]).toEqual([10.1, 0]);
    });

    it('splits a line where it crosses the date line', () => {
        const runs = EclipsePathUtil.splitAtDateLine([[170, 0], [179, 1], [-179, 2], [-170, 3]]);
        expect(runs.length).toBe(2);
        // both runs reach the date line at the same place, so there is no gap
        const [endLon, endLat] = runs[0][runs[0].length - 1];
        const [startLon, startLat] = runs[1][0];
        expect([endLon, startLon]).toEqual([180, -180]);
        expect(endLat).toBeCloseTo(1.5, 2);
        expect(startLat).toBe(endLat);
        expect(runs[1][runs[1].length - 1]).toEqual([-170, 3]);
    });

});

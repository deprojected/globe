import { CompassRoseUtil } from './CompassRoseUtil';
import { GreatCircleUtil } from './GreatCircleUtil';
import { GroundPrintUtil } from './GroundPrintUtil';
import { LandUtil } from './LandUtil';
import { SymbologyUtil } from './SymbologyUtil';

// node:fs is imported untyped, since the project has no node types (as in ElevationUtil.test)
const fs = 'node:fs';
const { readFileSync } = await import(/* @vite-ignore */ fs);
const areas = LandUtil.toAreas(JSON.parse(readFileSync('public/images/custom.geo6.json', 'utf8')));
const isLand = (lon: number, lat: number) => LandUtil.isLand(areas, lon, lat);
const toBearing = ([lonA, latA]: number[], [lonB, latB]: number[]) => {
    const dLat = latB - latA;
    const dLon = (((lonB - lonA + 540) % 360) - 180) * Math.cos((latA + latB) / 2 * Math.PI / 180);
    return (Math.atan2(dLon, dLat) * 180 / Math.PI + 360) % 360;
};

describe('CompassRoseUtil', () => {

    it('follows the same bearing all along a rhumb line, its length measured along it', () => {
        CompassRoseUtil.toRhumbLines({ lon: 170, lat: -30, km: 1500, reachKm: 5000 }, () => false).forEach(({ bearing, runs }) => {
            expect(runs).toHaveLength(1);
            const [run] = runs;
            let km = 0;
            run.slice(1).forEach((place, index) => {
                const difference = toBearing(run[index], place) - bearing;
                expect(Math.abs((difference + 540) % 360 - 180)).toBeLessThan(0.05);
                const [a, b] = [run[index], place].map(([lon, lat]) => ({ lon, lat }));
                km += GreatCircleUtil.toDistanceKm(a, b);
            });
            const start = bearing % 90 === 0 ? 1.36 * 750 : 1.04 * 750;
            expect(km / (5000 - start)).toBeCloseTo(1, 3);
        });
    });

    it('keeps the parallel to the east and to the west, the meridian to the north', () => {
        const [lon, lat] = CompassRoseUtil.toRhumbPlace(-20, 50, 90, 3000)!;
        expect(lat).toBeCloseTo(50, 9);
        expect((lon + 20) * Math.PI / 180 * Math.cos(50 * Math.PI / 180) * GreatCircleUtil.EARTH_RADIUS_KM).toBeCloseTo(3000, 6);
        expect(CompassRoseUtil.toRhumbPlace(-20, 50, 0, 1000)![0]).toBeCloseTo(-20, 9);
        expect(CompassRoseUtil.toRhumbPlace(-20, 50, 0, 5000)).toBeUndefined();
    });

    it('draws the lines over the sea only, up to the coasts', () => {
        const lines = CompassRoseUtil.toRhumbLines({ lon: -18, lat: -32, km: 1500, reachKm: 7500 }, isLand);
        lines.forEach(({ runs }) => runs.forEach(run => run.forEach(([lon, lat]) => expect(isLand(lon, lat)).toBe(false))));
        // to the west it ends at the coast of brazil
        const west = lines[12].runs[0];
        const [lon, lat] = west[west.length - 1];
        expect(lon).toBeLessThan(-49);
        expect(lon).toBeGreaterThan(-54);
        expect(isLand(lon - 0.1, lat)).toBe(true);
    });

    it('ends a line to the next land in the water shortly before it', () => {
        // in the atlantic, with wide coasts all around, islets are too small for the check behind the shore
        const rose = { lon: -20, lat: -15, km: 1500, reachKm: CompassRoseUtil.TO_LAND };
        const lines = CompassRoseUtil.toRhumbLines(rose, isLand);
        const far = CompassRoseUtil.toRhumbLines({ ...rose, reachKm: 15000 }, isLand);
        lines.forEach(({ bearing, runs }, index) => {
            expect(runs).toHaveLength(1);
            const [run] = runs;
            const [lon, lat] = run[run.length - 1];
            expect(isLand(lon, lat)).toBe(false);
            // the same line, only shorter
            expect(run[0]).toEqual(far[index].runs[0][0]);
            if (Math.abs(lat) < 80) {
                expect(isLand(...CompassRoseUtil.toRhumbPlace(lon, lat, bearing, 90)!)).toBe(false);
                expect(isLand(...CompassRoseUtil.toRhumbPlace(lon, lat, bearing, 102)!)).toBe(true);
            }
        });
    });

    it('has no line to the next land where the rose lies on land, and ends without any land', () => {
        CompassRoseUtil.toRhumbLines({ lon: 20, lat: 20, km: 1000, reachKm: CompassRoseUtil.TO_LAND }, isLand).forEach(({ runs }) => expect(runs).toEqual([]));
        const [, , , , east] = CompassRoseUtil.toRhumbLines({ lon: 0, lat: -57, km: 1000, reachKm: CompassRoseUtil.TO_LAND }, () => false);
        const [run] = east.runs;
        expect(Math.abs(run[run.length - 1][0])).toBeCloseTo(180, 6);
    });

    it('is laid out along the rhumb lines and stays off the poles', () => {
        const { nx, ny, places } = GroundPrintUtil.toGrid(CompassRoseUtil, { lon: 10, lat: 40, km: 2000 });
        expect(places).toHaveLength((nx + 1) * (ny + 1));
        // the corners lie on the diagonals
        expect(toBearing([10, 40], places[places.length - 1])).toBeCloseTo(45, 0);
        CompassRoseUtil.LENGTHS_KM.forEach(km => [-90, 90].forEach(lat => {
            // the ring itself, the corners of the print are empty
            const at = CompassRoseUtil.toLat({ lat, km });
            expect(CompassRoseUtil.toRhumbPlace(0, at, lat > 0 ? 0 : 180, km / 2 * 1.42)).toBeDefined();
        }));
    });

    it('knows land from sea', () => {
        [[10, 50], [-60, -10], [0, -85], [51, 42]].forEach(([lon, lat]) => expect(isLand(lon, lat)).toBe(true));
        [[-30, 30], [-150, 0], [179.9, -10], [80, -30]].forEach(([lon, lat]) => expect(isLand(lon, lat)).toBe(false));
    });

    it('takes what is usable of a stored rose and look', () => {
        expect(GroundPrintUtil.sanitize(CompassRoseUtil, null)).toEqual(CompassRoseUtil.DEFAULT);
        expect(GroundPrintUtil.sanitize(CompassRoseUtil, { lon: 1, lat: 2 })).toEqual({ lon: 1, lat: 2 });
        expect(SymbologyUtil.sanitize({}).compassRose).toEqual(CompassRoseUtil.DEFAULT_LOOK);
        expect(SymbologyUtil.sanitize({ compassRose: { shown: true, color: 1, opacity: 0.5, lineOpacity: 4, km: 2000, reachKm: 7 } }).compassRose).toEqual({ shown: true, color: 1, opacity: 0.5, lineOpacity: 1, km: 2000, reachKm: CompassRoseUtil.TO_LAND });
    });

});

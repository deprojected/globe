import { LatitudeCircleUtil } from './LatitudeCircleUtil';

describe('LatitudeCircleUtil', () => {

    it('gives the obliquity of the ecliptic, decreasing slowly', () => {
        expect(LatitudeCircleUtil.obliquity(Date.UTC(2000, 0, 1, 12))).toBeCloseTo(23.4393, 4);
        expect(LatitudeCircleUtil.obliquity(Date.UTC(2026, 11, 12))).toBeCloseTo(23.4358, 3);
        expect(LatitudeCircleUtil.obliquity(Date.UTC(2100, 0, 1))).toBeLessThan(LatitudeCircleUtil.obliquity(Date.UTC(2000, 0, 1)));
    });

    it('draws the tropics at the obliquity and the polar circles at its complement, as named, typed, closed circles', () => {
        const instant = Date.UTC(2026, 11, 12);
        const tilt = LatitudeCircleUtil.obliquity(instant);
        const circles = LatitudeCircleUtil.toFeatures(instant).map(f => ({ name: f.properties.name, type: f.properties.type, coordinates: (f.geometry as GeoJSON.LineString).coordinates }));
        expect(circles.map(c => [c.name, c.type])).toEqual([
            ['Arctic Circle', 'polar circle'],
            ['Tropic of Cancer', 'tropic'],
            ['Tropic of Capricorn', 'tropic'],
            ['Antarctic Circle', 'polar circle'],
        ]);
        expect(LatitudeCircleUtil.toFeatures(instant).map(f => f.properties.latin)).toEqual(['Circulus Arcticus', 'Tropicus Cancri', 'Tropicus Capricorni', 'Circulus Antarcticus']);
        expect(circles.map(c => c.coordinates[0][1])).toEqual([90 - tilt, tilt, -tilt, tilt - 90]);
        circles.forEach(c => {
            expect(new Set(c.coordinates.map(p => p[1])).size).toBe(1);
            expect([c.coordinates[0][0], c.coordinates[c.coordinates.length - 1][0]]).toEqual([-180, 180]);
        });
    });

});

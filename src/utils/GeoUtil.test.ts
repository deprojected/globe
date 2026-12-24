import { Vector3 } from 'three';
import { GeoUtil } from './GeoUtil';

const isFiniteVec = (v: Vector3) => Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);

const INSTANT = Date.UTC(2026, 5, 21, 12);

describe('GeoUtil degS limits', () => {

    it.each([0, 0.01, 90, 179.9, 180])('builds a finite sphere cap at degS %d', degS => {
        const sphereCapGeo = GeoUtil.toSphereCapGeo(degS, 0.035);
        expect(Number.isFinite(sphereCapGeo.radius)).toBe(true);
        expect(Number.isFinite(sphereCapGeo.center)).toBe(true);
        expect(Number.isFinite(sphereCapGeo.areaF)).toBe(true);
        for (let degLat = -90; degLat <= 90; degLat += 15) {
            expect(isFiniteVec(GeoUtil.degToSphereCapPos(30, degLat, sphereCapGeo))).toBe(true);
        }
        expect(GeoUtil.getTerminatorPoints(INSTANT, degS, 0).points.every(isFiniteVec)).toBe(true);
    });

    it('treats degS 0 like the flat limit', () => {
        const a = GeoUtil.degToSphereCapPos(30, -45, GeoUtil.toSphereCapGeo(0));
        const b = GeoUtil.degToSphereCapPos(30, -45, GeoUtil.toSphereCapGeo(GeoUtil.DEG_S_GEO_MIN));
        expect(a.distanceTo(b)).toBeLessThan(1e-9);
    });

    it('builds the exact unit sphere at degS 180', () => {
        const sphereCapGeo = GeoUtil.toSphereCapGeo(180);
        expect(sphereCapGeo.radius).toBeCloseTo(1, 9);
        expect(sphereCapGeo.center).toBeCloseTo(0, 9);
    });

    it.each([0, 90, 179.9, 179.99, 180])('places the sun at a finite position at degS %d', degS => {
        const sunPos = GeoUtil.toSunFePosition(INSTANT, degS);
        expect(isFiniteVec(sunPos)).toBe(true);
        expect(sunPos.length()).toBeLessThan(1e4);
    });

    it('keeps the sun direction continuous towards degS 180', () => {
        const a = GeoUtil.toSunFePosition(INSTANT, 179.5).normalize();
        const b = GeoUtil.toSunFePosition(INSTANT, 180).normalize();
        expect(a.angleTo(b)).toBeLessThan(0.01);
    });

});

describe('GeoUtil.getEclipticPole', () => {

    const OBLIQUITY = 23.44;
    const UP = new Vector3(0, 1, 0);

    it.each([
        Date.UTC(2026, 2, 20, 0),
        Date.UTC(2026, 5, 21, 12),
        Date.UTC(2026, 8, 23, 6),
        Date.UTC(2026, 11, 21, 18),
        Date.UTC(2000, 0, 1, 12),
    ])('is a unit vector at the obliquity from the north pole at %d', instant => {
        const pole = GeoUtil.getEclipticPole(instant);
        expect(pole.length()).toBeCloseTo(1, 9);
        expect(pole.angleTo(UP) * GeoUtil.RAD_TO_GRAD).toBeCloseTo(OBLIQUITY, 1);
    });

    it('is perpendicular to the sun direction', () => {
        for (let day = 0; day < 365; day += 17) {
            const instant = INSTANT + day * 86400000 + day * 3600000;
            const pole = GeoUtil.getEclipticPole(instant);
            expect(Math.abs(pole.dot(GeoUtil.getSunDirection(instant)))).toBeLessThan(1e-3);
        }
    });

    it('leans away from the sun at the june solstice and toward it at the december solstice', () => {
        const horizontal = (v: Vector3) => new Vector3(v.x, 0, v.z).normalize();
        const june = Date.UTC(2026, 5, 21, 8);
        const december = Date.UTC(2026, 11, 21, 15);
        expect(horizontal(GeoUtil.getEclipticPole(june)).dot(horizontal(GeoUtil.getSunDirection(june)))).toBeLessThan(-0.99);
        expect(horizontal(GeoUtil.getEclipticPole(december)).dot(horizontal(GeoUtil.getSunDirection(december)))).toBeGreaterThan(0.99);
    });

    it('circles the north pole once per sidereal day', () => {
        const a = GeoUtil.getEclipticPole(INSTANT);
        const half = GeoUtil.getEclipticPole(INSTANT + GeoUtil.SIDEREAL_DAY_MS / 2);
        const full = GeoUtil.getEclipticPole(INSTANT + GeoUtil.SIDEREAL_DAY_MS);
        expect(a.angleTo(full) * GeoUtil.RAD_TO_GRAD).toBeLessThan(0.01);
        expect(half.y).toBeCloseTo(a.y, 6);
        expect(new Vector3(a.x, 0, a.z).angleTo(new Vector3(half.x, 0, half.z)) * GeoUtil.RAD_TO_GRAD).toBeCloseTo(180, 1);
    });

});

describe('GeoUtil.capOffsetToDeg', () => {

    it.each([1, 30, 90, 150, 179.9, 180])('reverses degToSphereCapPos at degS %d', degS => {
        const sphereCapGeo = GeoUtil.toSphereCapGeo(degS, 0.02);
        const center = new Vector3(0, sphereCapGeo.center, 0);
        for (let lat = -85; lat <= 85; lat += 17) {
            for (let lon = -175; lon <= 175; lon += 35) {
                const offset = GeoUtil.degToSphereCapPos(lon - 180, lat, sphereCapGeo).sub(center);
                const result = GeoUtil.capOffsetToDeg(offset, sphereCapGeo);
                expect(result.lat).toBeCloseTo(lat, 6);
                expect(result.rawLat).toBeCloseTo(lat, 6);
                expect(result.lon).toBeCloseTo(lon, 6);
            }
        }
    });

    it('reports points on the sphere beyond the cap below -90', () => {
        const sphereCapGeo = GeoUtil.toSphereCapGeo(90, 0);
        // straight down from the center of a half sphere: the cap ends at its equator
        const result = GeoUtil.capOffsetToDeg(new Vector3(0, -1, 0), sphereCapGeo);
        expect(result.rawLat).toBeLessThan(-90);
        expect(result.lat).toBe(-90);
    });

    it('keeps the subsolar longitude of the mesh longitude helper', () => {
        const [lon] = GeoUtil.getSubsolarPoint(INSTANT);
        // around 12:00 utc the sun is near the greenwich meridian
        expect(Math.abs(lon)).toBeLessThan(5);
    });

});

describe('GeoUtil.intersectSphereCap', () => {

    // a ray from outside, straight toward the surface point of lon / lat (positioned like flights and borders: degLon = lon - 180)
    const rayTo = (lon: number, lat: number, degS: number, offH: number) => {
        const sphereCapGeo = GeoUtil.toSphereCapGeo(degS, offH);
        const target = GeoUtil.degToSphereCapPos(lon - 180, lat, sphereCapGeo);
        const normal = GeoUtil.degToSphereCapNrm(lon - 180, lat, sphereCapGeo).normalize();
        const origin = target.clone().add(normal.multiplyScalar(3));
        return { origin, direction: target.clone().sub(origin) };
    };

    it.each([180, 120, 60, 1])('finds the clicked position at degS %d', degS => {
        for (const [lon, lat] of [[16.37, 48.21], [-122.4, 37.8], [139.7, 35.7], [-58.4, -34.6], [0, 0], [179.5, -10]]) {
            const { origin, direction } = rayTo(lon, lat, degS, -0.018);
            const hit = GeoUtil.intersectSphereCap(origin, direction, degS, -0.018)!;
            expect(hit.lon).toBeCloseTo(lon, 6);
            expect(hit.lat).toBeCloseTo(lat, 6);
        }
    });

    it('misses when the ray points away', () => {
        const { origin, direction } = rayTo(10, 10, 180, 0);
        expect(GeoUtil.intersectSphereCap(origin, direction.negate(), 180, 0)).toBeUndefined();
    });

});

describe('GeoUtil sun position', () => {

    it('puts the subsolar point on the equator at the march equinox 2026 (14:46 UTC)', () => {
        expect(GeoUtil.getSubsolarPoint(Date.UTC(2026, 2, 20, 14, 46))[1]).toBeCloseTo(0, 1);
    });

    it('puts the subsolar point on the tropic at the june solstice 2026 (08:24 UTC)', () => {
        expect(GeoUtil.getSubsolarPoint(Date.UTC(2026, 5, 21, 8, 24))[1]).toBeCloseTo(23.44, 1);
    });

    it('puts the subsolar point east of greenwich by the equation of time at noon', () => {
        // on 2026-03-20 the sun crosses the greenwich meridian at about 12:07:30 UTC (equation of time -7.5 minutes), so at 12:00 it is about 1.9 degrees east
        expect(GeoUtil.getSubsolarPoint(Date.UTC(2026, 2, 20, 12))[0]).toBeCloseTo(1.9, 0);
    });

});

describe('GeoUtil moon position', () => {

    const MONTH = Array.from({ length: 30 }, (_v, i) => Date.UTC(2026, 11, 1) + i * 86400000 + i * 3600000);

    it('keeps the sublunar point within the moon\'s declination range', () => {
        const lats = MONTH.map(instant => GeoUtil.getSublunarPoint(instant)[1]);
        expect(Math.max(...lats.map(Math.abs))).toBeLessThan(28.8);
        // over a month it reaches both far north and far south
        expect(Math.max(...lats)).toBeGreaterThan(15);
        expect(Math.min(...lats)).toBeLessThan(-15);
    });

    it.each(MONTH.slice(0, 30).filter((_v, i) => i % 6 === 0))('stands above the sublunar point on the flat disc at %d', instant => {
        const moon = GeoUtil.toMoonFePosition(instant, 0);
        const sphereCapGeo = GeoUtil.toSphereCapGeo(0);
        const [lon, lat] = GeoUtil.getSublunarPoint(instant);
        const ground = GeoUtil.degToSphereCapPos(lon - 180, lat, sphereCapGeo);
        expect(Math.hypot(moon.x - ground.x, moon.z - ground.z)).toBeLessThan(1e-3);
        // the same height as the sun, both come from the 60 degree lines of sight 30 degrees either side
        expect(moon.y).toBeCloseTo(GeoUtil.toSunFePosition(instant, 0).y, 3);
    });

    it.each(MONTH.filter((_v, i) => i % 6 === 0))('points at the moon on the full globe at %d', instant => {
        const moon = GeoUtil.toMoonFePosition(instant, 180).normalize();
        expect(moon.angleTo(GeoUtil.getMoonDirection(instant)) * GeoUtil.RAD_TO_GRAD).toBeLessThan(0.5);
    });

    it.each([30, 90, 150])('lies on the line from the cap center through the sublunar point at degS %d', degS => {
        for (const instant of MONTH.filter((_v, i) => i % 7 === 0)) {
            const sphereCapGeo = GeoUtil.toSphereCapGeo(degS);
            const center = new Vector3(0, sphereCapGeo.center, 0);
            const [lon, lat] = GeoUtil.getSublunarPoint(instant);
            const ground = GeoUtil.degToSphereCapPos(lon - 180, lat, sphereCapGeo).sub(center);
            const moon = GeoUtil.toMoonFePosition(instant, degS).sub(center);
            expect(moon.angleTo(ground) * GeoUtil.RAD_TO_GRAD).toBeLessThan(0.01);
            expect(moon.length()).toBeGreaterThan(ground.length());
        }
    });

    it('keeps the drawn moon within its largest distance', () => {
        const instant = MONTH[3];
        for (let degS = 0; degS <= 180; degS += 15) {
            const constructed = GeoUtil.toMoonFePosition(instant, degS);
            const drawn = GeoUtil.toMoonScenePosition(instant, degS);
            expect(drawn.length()).toBeLessThanOrEqual(GeoUtil.DIRECTION_LINE_MAX_DISTANCE + 1e-9);
            expect(drawn.clone().normalize().angleTo(constructed.clone().normalize())).toBeLessThan(1e-9);
            if (constructed.length() <= GeoUtil.DIRECTION_LINE_MAX_DISTANCE) {
                expect(drawn.distanceTo(constructed)).toBeLessThan(1e-12);
            }
        }
    });

    describe('conversions of places', () => {

        const places: [number, number][] = [[0, 0], [16.37, 48.21], [-122.42, 37.77], [151.21, -33.87], [179.5, 10], [-179.5, -60]];

        it('puts a place on the cap where the cap gives it back, on the globe and the flat disc', () => {
            for (const degS of [180, 90, 0.01]) {
                const cap = GeoUtil.toSphereCapGeo(degS, 0);
                for (const [lon, lat] of places) {
                    const position = GeoUtil.toCapPosition(lon, lat, cap);
                    const back = GeoUtil.capOffsetToDeg(position.clone().sub(new Vector3(0, cap.center, 0)), cap);
                    // the flat disc's huge radius leaves about 1e-6° of rounding
                    expect(back.lon).toBeCloseTo(lon, 5);
                    expect(back.lat).toBeCloseTo(lat, 5);
                }
            }
        });

        it('hits a place on the cap, looking at it from above, at its position (the intersection gives real longitudes)', () => {
            const cap = GeoUtil.toSphereCapGeo(180, 0);
            for (const [lon, lat] of places) {
                const position = GeoUtil.toCapPosition(lon, lat, cap);
                const normal = GeoUtil.toCapNormal(lon, lat, cap).normalize();
                const origin = position.clone().addScaledVector(normal, 0.5);
                const hit = GeoUtil.intersectSphereCap(origin, normal.clone().negate(), 180, 0)!;
                expect(GeoUtil.toCapPosition(hit.lon, hit.lat, cap).distanceTo(position)).toBeLessThan(1e-9);
            }
        });

        it('turns places into unit vectors and back, north along z', () => {
            for (const [lon, lat] of places) {
                const v = GeoUtil.toUnitVector(lon, lat);
                expect(v.length()).toBeCloseTo(1, 12);
                const [backLon, backLat] = GeoUtil.toLonLat(v.clone().multiplyScalar(3));
                expect(backLon).toBeCloseTo(lon, 9);
                expect(backLat).toBeCloseTo(lat, 9);
            }
            expect(GeoUtil.toUnitVector(0, 90).z).toBeCloseTo(1, 12);
            expect(GeoUtil.toUnitVector(90, 0).y).toBeCloseTo(1, 12);
            // a quarter turn from lon 0 to lon 90 on the equator
            expect(GeoUtil.toUnitVector(0, 0).angleTo(GeoUtil.toUnitVector(90, 0))).toBeCloseTo(Math.PI / 2, 12);
        });

    });

});

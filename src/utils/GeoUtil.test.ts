import { describe, expect, it } from 'vitest';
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

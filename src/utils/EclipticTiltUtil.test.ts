import { Quaternion, Vector3 } from 'three';
import { EclipticTiltUtil } from './EclipticTiltUtil';
import { GeoUtil } from './GeoUtil';

const INSTANTS = [Date.UTC(2026, 2, 20, 0), Date.UTC(2026, 5, 21, 12), Date.UTC(2026, 8, 23, 6), Date.UTC(2026, 11, 21, 18)];
const UP = new Vector3(0, 1, 0);
const toDeg = (q: Quaternion) => 2 * Math.acos(Math.min(1, Math.abs(q.w))) * GeoUtil.RAD_TO_GRAD;

describe('EclipticTiltUtil', () => {

    it('eases the weight from the flat disc to the globe', () => {
        expect(EclipticTiltUtil.toWeight(0)).toBe(0);
        expect(EclipticTiltUtil.toWeight(90)).toBeCloseTo(0.5, 9);
        expect(EclipticTiltUtil.toWeight(180)).toBe(1);
        expect(EclipticTiltUtil.toWeight(-180)).toBe(1);
        for (let degS = 0; degS < 180; degS += 10) {
            expect(EclipticTiltUtil.toWeight(degS + 10)).toBeGreaterThan(EclipticTiltUtil.toWeight(degS));
        }
    });

    it.each(INSTANTS)('keeps the flat disc upright at %d', instant => {
        expect(toDeg(EclipticTiltUtil.toQuaternion(instant, 0))).toBeCloseTo(0, 9);
    });

    it.each(INSTANTS)('turns the ecliptic pole up on the full globe at %d', instant => {
        const q = EclipticTiltUtil.toQuaternion(instant, 180);
        expect(GeoUtil.getEclipticPole(instant).applyQuaternion(q).angleTo(UP) * GeoUtil.RAD_TO_GRAD).toBeLessThan(1e-6);
        // the smallest such rotation, by the obliquity
        expect(toDeg(q)).toBeCloseTo(23.44, 1);
    });

    it.each(INSTANTS)('puts the sun on the horizontal plane on the full globe at %d', instant => {
        const q = EclipticTiltUtil.toQuaternion(instant, 180);
        const sun = GeoUtil.toSunFePosition(instant, 180).normalize().applyQuaternion(q);
        expect(Math.abs(sun.y)).toBeLessThan(0.01);
    });

    it.each([
        ['march equinox', Date.UTC(2026, 2, 20, 14, 46), 90],
        ['june solstice', Date.UTC(2026, 5, 21, 8, 24), 0],
        ['september equinox', Date.UTC(2026, 8, 23, 0, 5), 90],
        ['december solstice', Date.UTC(2026, 11, 21, 20, 50), 0],
    ])('measures the sun against the plane through the axis at the %s', (_name, instant, expected) => {
        expect(EclipticTiltUtil.toAxisPlane(instant).angle).toBeCloseTo(expected as number, 0);
    });

    it('moves the angle with the seasons, not with the time of day', () => {
        const instant = Date.UTC(2026, 3, 20, 0);
        const angle = EclipticTiltUtil.toAxisPlane(instant).angle;
        // about a month after the equinox, the sun has moved about 30 degrees along the ecliptic
        expect(angle).toBeGreaterThan(55);
        expect(angle).toBeLessThan(65);
        // within a day only the sun's slow motion along the ecliptic (about 1 degree per day) changes it, no daily swing
        for (let hour = 1; hour < 24; hour += 5) {
            expect(Math.abs(EclipticTiltUtil.toAxisPlane(instant + hour * 3600000).angle - angle)).toBeLessThan(hour / 24 * 1.2);
        }
    });

    it.each(INSTANTS)('points the sun ray at the sun drawn on the full globe at %d', instant => {
        const drawn = GeoUtil.toSunFePosition(instant, 180).normalize();
        expect(EclipticTiltUtil.toAxisPlane(instant).sun.angleTo(drawn) * GeoUtil.RAD_TO_GRAD).toBeLessThan(0.5);
    });

    it('builds the plane through the axis, upright on the ecliptic', () => {
        const { pole, lean, side, sun } = EclipticTiltUtil.toAxisPlane(INSTANTS[1]);
        expect(Math.abs(lean.dot(pole))).toBeLessThan(1e-9);
        expect(Math.abs(side.dot(pole))).toBeLessThan(1e-9);
        expect(Math.abs(side.dot(lean))).toBeLessThan(1e-9);
        expect(Math.abs(sun.dot(pole))).toBeLessThan(1e-9);
        // the axis lies in the plane of pole and lean
        expect(Math.abs(UP.dot(side))).toBeLessThan(1e-9);
    });

    it('converts between the scene and the geographic frame', () => {
        const q = EclipticTiltUtil.toQuaternion(INSTANTS[2], 120);
        const local = EclipticTiltUtil.toLocal(EclipticTiltUtil.toScene([0.3, -1.2, 2.5], q), q);
        expect(local[0]).toBeCloseTo(0.3, 9);
        expect(local[1]).toBeCloseTo(-1.2, 9);
        expect(local[2]).toBeCloseTo(2.5, 9);
    });

});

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

    it.each(INSTANTS)('turns the ecliptic pole up on the full rotating globe at %d', instant => {
        const q = EclipticTiltUtil.toQuaternion(instant, 180, true);
        expect(GeoUtil.getEclipticPole(instant).applyQuaternion(q).angleTo(UP) * GeoUtil.RAD_TO_GRAD).toBeLessThan(1e-6);
    });

    it.each(INSTANTS)('puts the sun on the horizontal plane on the full rotating globe at %d', instant => {
        const q = EclipticTiltUtil.toQuaternion(instant, 180, true);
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

    describe('rotating earth', () => {

        const DAY = Array.from({ length: 9 }, (_v, i) => Date.UTC(2026, 5, 21, 0) + i * 3 * 3600000);
        const azimuth = (v: Vector3) => Math.atan2(v.x, v.z);

        it.each([0, 90, 180])('keeps the sun at a fixed azimuth over a day at degS %d', degS => {
            for (const instant of DAY) {
                const sun = GeoUtil.getSunDirection(instant).applyQuaternion(EclipticTiltUtil.toQuaternion(instant, degS, true));
                expect(azimuth(sun)).toBeCloseTo(EclipticTiltUtil.SUN_AZIMUTH, 9);
            }
        });

        it('keeps the ecliptic horizontal on the full globe', () => {
            for (const instant of DAY) {
                const q = EclipticTiltUtil.toQuaternion(instant, 180, true);
                expect(GeoUtil.getEclipticPole(instant).applyQuaternion(q).angleTo(UP) * GeoUtil.RAD_TO_GRAD).toBeLessThan(1e-6);
            }
        });

        it('holds the axis still over a day on the full globe', () => {
            const axes = DAY.map(instant => UP.clone().applyQuaternion(EclipticTiltUtil.toQuaternion(instant, 180, true)));
            // only the sun's motion along the ecliptic (about 1 degree a day) turns it
            expect(Math.max(...axes.map(v => v.angleTo(axes[0]))) * GeoUtil.RAD_TO_GRAD).toBeLessThan(1.5);
        });

        it('leans the north end of the axis towards the sun in june and away from it in december', () => {
            const lean = (instant: number) => {
                const axis = UP.clone().applyQuaternion(EclipticTiltUtil.toQuaternion(instant, 180, true));
                const sun = GeoUtil.getSunDirection(instant).applyQuaternion(EclipticTiltUtil.toQuaternion(instant, 180, true));
                return new Vector3(axis.x, 0, axis.z).normalize().dot(new Vector3(sun.x, 0, sun.z).normalize());
            };
            expect(lean(Date.UTC(2026, 5, 21, 8))).toBeGreaterThan(0.99);
            expect(lean(Date.UTC(2026, 11, 21, 20))).toBeLessThan(-0.99);
        });

    });

    describe('resting earth', () => {

        const DAYS = Array.from({ length: 17 }, (_v, i) => Date.UTC(2026, 11, 14, 0) + i * 3 * 3600000);
        const angle = (a: Quaternion, b: Quaternion) => toDeg(a.clone().invert().multiply(b));

        it.each([0, 60, 120, 180])('holds the globe still over two days at degS %d', degS => {
            const first = EclipticTiltUtil.toQuaternion(DAYS[0], degS);
            for (const instant of DAYS) {
                expect(angle(first, EclipticTiltUtil.toQuaternion(instant, degS))).toBeLessThan(1e-4);
            }
        });

        it('holds the globe still over a year to within a hundredth of a degree', () => {
            expect(angle(EclipticTiltUtil.toQuaternion(Date.UTC(2026, 0, 1), 180), EclipticTiltUtil.toQuaternion(Date.UTC(2027, 0, 1), 180))).toBeLessThan(0.01);
        });

        it.each(INSTANTS)('tilts the axis by the obliquity towards the lean on the full globe at %d', instant => {
            const axis = UP.clone().applyQuaternion(EclipticTiltUtil.toQuaternion(instant, 180));
            expect(axis.angleTo(UP) * GeoUtil.RAD_TO_GRAD).toBeCloseTo(23.44, 1);
            expect(new Vector3(axis.x, 0, axis.z).normalize().dot(EclipticTiltUtil.RESTING_LEAN)).toBeCloseTo(1, 9);
        });

        it('moves the sun around the globe over a day', () => {
            const q = EclipticTiltUtil.toQuaternion(DAYS[0], 180);
            const sunA = GeoUtil.getSunDirection(DAYS[0]).applyQuaternion(q);
            const sunB = GeoUtil.getSunDirection(DAYS[4]).applyQuaternion(q);
            // half a day apart, on opposite sides of the axis
            expect(sunA.angleTo(sunB) * GeoUtil.RAD_TO_GRAD).toBeGreaterThan(90);
        });

    });

});

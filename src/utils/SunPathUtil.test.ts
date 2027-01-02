import { Vector3 } from 'three';
import { GeoUtil } from './GeoUtil';
import { GroundLabelUtil } from './GroundLabelUtil';
import { SunPathUtil } from './SunPathUtil';

const VIENNA = { lon: 16.37, lat: 48.21 };
const minutesOf = (instant: number, iso: string) => Math.abs(instant - Date.parse(iso)) / 60000;

describe('SunPathUtil', () => {

    afterEach(() => {
        delete (globalThis as { window?: unknown }).window;
    });

    it('knows when and where the sun rises, stands highest and sets', () => {
        // vienna at the summer solstice: 04:54 to 20:58 local summer time
        const { rise, set, highest, upMs } = SunPathUtil.toDay(Date.parse('2026-06-21T12:00Z'), VIENNA.lon, VIENNA.lat);
        expect(minutesOf(rise!.instant, '2026-06-21T02:54Z')).toBeLessThan(2);
        expect(minutesOf(set!.instant, '2026-06-21T18:58Z')).toBeLessThan(2);
        expect(highest.altitude).toBeCloseTo(90 - VIENNA.lat + 23.44, 1);
        expect(highest.azimuth).toBeCloseTo(180, 0);
        expect(rise!.altitude).toBeCloseTo(SunPathUtil.HORIZON_DEG, 2);
        expect(rise!.azimuth).toBeGreaterThan(50);
        expect(rise!.azimuth).toBeLessThan(55);
        expect(set!.azimuth).toBeCloseTo(360 - rise!.azimuth, 0);
        expect(upMs).toBe(set!.instant - rise!.instant);
    });

    it('takes the day by the sun at the place, so the sunset follows the sunrise where the utc day cuts through daylight', () => {
        // honolulu, a day there from about 10:30 utc
        for (const iso of ['2026-03-20T11:00Z', '2026-03-20T20:00Z', '2026-03-21T03:00Z', '2026-03-21T10:00Z']) {
            const { rise, set } = SunPathUtil.toDay(Date.parse(iso), -157.86, 21.31);
            expect(minutesOf(rise!.instant, '2026-03-20T16:34Z')).toBeLessThan(5);
            expect(minutesOf(set!.instant, '2026-03-21T04:42Z')).toBeLessThan(5);
        }
    });

    it('gives the same day for all of its instants', () => {
        const noon = Date.parse('2026-11-03T11:00Z');
        const midnight = SunPathUtil.toMidnight(noon, VIENNA.lon, VIENNA.lat);
        for (let hour = -10; hour <= 11; hour++) {
            expect(Math.abs(SunPathUtil.toMidnight(noon + hour * 3600000, VIENNA.lon, VIENNA.lat) - midnight)).toBeLessThanOrEqual(60000);
        }
        expect(SunPathUtil.toDay(noon, VIENNA.lon, VIENNA.lat)).toBe(SunPathUtil.toDay(noon, VIENNA.lon, VIENNA.lat));
    });

    it('has the sun up at the minute sunrise and sunset are shown as, also rounded away from the day', () => {
        for (let day = 0; day < 365; day += 5) {
            [[-123.365, 48.428], [36.82, -1.29], [18.96, 64]].forEach(([lon, lat]) => {
                const { rise, set } = SunPathUtil.toDay(Date.parse('2027-01-03T20:00Z') + day * 86400000, lon, lat);
                [rise, set].forEach(mark => mark && expect(SunPathUtil.isUp(SunPathUtil.toMark(SunPathUtil.toMinute(mark.instant), lon, lat))).toBe(true));
            });
        }
    });

    it('is fainter while the sun is down, gradually through civil twilight', () => {
        [60, 0, SunPathUtil.HORIZON_DEG].forEach(altitude => expect(SunPathUtil.toDayShare(altitude)).toBe(1));
        [-6, -40].forEach(altitude => expect(SunPathUtil.toDayShare(altitude)).toBe(SunPathUtil.NIGHT_SHARE));
        expect(SunPathUtil.toDayShare(-2)).toBeGreaterThan(SunPathUtil.toDayShare(-4));
    });

    it('knows polar day and night', () => {
        const summer = SunPathUtil.toDay(Date.parse('2026-06-21T12:00Z'), 15.6, 78.2);
        expect(summer.rise).toBeUndefined();
        expect(summer.set).toBeUndefined();
        expect(summer.upMs).toBe(24 * 3600000);
        expect(SunPathUtil.formatLength(summer)).toBe('sun does not set');
        const sweep = SunPathUtil.toSweep(summer);
        expect(sweep[sweep.length - 1] - sweep[0]).toBe(360);
        const winter = SunPathUtil.toDay(Date.parse('2026-12-21T12:00Z'), 15.6, 78.2);
        expect(winter.arc).toEqual([]);
        expect(SunPathUtil.toSweep(winter)).toEqual([]);
        expect(SunPathUtil.formatLength(winter)).toBe('sun does not rise');
        // at the poles too
        [90, -90].forEach(lat => expect(SunPathUtil.toDay(Date.parse('2026-06-21T12:00Z'), 0, lat).arc.length > 0).toBe(lat > 0));
    });

    it('sweeps the side the sun passes: south of vienna, north of sydney', () => {
        const at = Date.parse('2026-06-21T12:00Z');
        const vienna = SunPathUtil.toSweep(SunPathUtil.toDay(at, VIENNA.lon, VIENNA.lat));
        expect(vienna[0]).toBeLessThan(180);
        expect(vienna[vienna.length - 1]).toBeGreaterThan(180);
        expect(vienna[vienna.length - 1] - vienna[0]).toBeGreaterThan(180);
        const sydney = SunPathUtil.toSweep(SunPathUtil.toDay(at, 151.2, -33.87));
        expect(sydney[0]).toBeGreaterThan(50);
        expect(sydney[sydney.length - 1]).toBeLessThan(0);
        expect(sydney[sydney.length - 1]).toBeGreaterThan(-90);
    });

    it('points to the sun on the globe, whose rays are parallel', () => {
        const instant = Date.parse('2026-04-10T10:00Z');
        const sun = GeoUtil.getSunDirection(instant);
        for (const [lon, lat] of [[16.37, 48.21], [60, -30], [0, 0], [25, 89.9], [10, 90]]) {
            const mark = SunPathUtil.toMark(instant, lon, lat);
            expect(mark.altitude).toBeGreaterThan(0);
            const direction = SunPathUtil.toDirection(SunPathUtil.toFrame(lon, lat, 180, undefined, 1), mark);
            expect(direction.dot(sun)).toBeGreaterThan(0.99999);
        }
    });

    it('draws sunrise and sunset along the horizon, straight to the arc, lifted only where the ground is higher', () => {
        [0, 90, 180].forEach(degS => {
            const frame = SunPathUtil.toFrame(VIENNA.lon, VIENNA.lat, degS, undefined, 1);
            expect(frame.east.length()).toBeCloseTo(1, 6);
            // north and east as the map has them
            const toward = (lon: number, lat: number) => GeoUtil.toCapPosition(lon, lat, frame.cap).sub(GeoUtil.toCapPosition(VIENNA.lon, VIENNA.lat, frame.cap)).normalize();
            expect(toward(VIENNA.lon, VIENNA.lat + 0.1).dot(frame.north)).toBeGreaterThan(0.999);
            expect(toward(VIENNA.lon + 0.1, VIENNA.lat).dot(frame.east)).toBeGreaterThan(0.999);
            const arc = SunPathUtil.toArcPosition(frame, { instant: 0, azimuth: 120, altitude: SunPathUtil.HORIZON_DEG }, 0.2);
            expect(arc.distanceTo(SunPathUtil.toHorizonPosition(frame, 120, 0.2, undefined, 1))).toBeLessThan(1e-5);
            const middle = SunPathUtil.toHorizonPosition(frame, 120, 0.1, undefined, 1);
            expect(middle.distanceTo(frame.origin.clone().add(arc).multiplyScalar(0.5))).toBeLessThan(1e-5);
            // a place lower than the ground around it: on the ground there, not below it
            const high = { ...frame, origin: frame.origin.clone().addScaledVector(frame.up, -0.01) };
            const lifted = SunPathUtil.toHorizonPosition(high, 120, 0.02, undefined, 1);
            expect(lifted.distanceTo(new Vector3(0, frame.cap.center, 0))).toBeCloseTo(frame.cap.radius + GroundLabelUtil.toOffH(0, 0), 6);
            const { horizonDip } = SunPathUtil.toLabelHorizon(frame, arc);
            expect(horizonDip).toBeGreaterThanOrEqual(0);
            expect(horizonDip).toBeLessThan(0.25);
        });
    });

    it('formats times, angles and the length of the day', () => {
        expect(SunPathUtil.formatTime(Date.parse('2026-06-21T02:53:40Z'))).toBe('02:54 UTC');
        expect(SunPathUtil.formatAngle(53.04)).toBe('53.0°');
        expect(SunPathUtil.formatLength(SunPathUtil.toDay(Date.parse('2026-06-21T12:00Z'), VIENNA.lon, VIENNA.lat))).toMatch(/^day 16 h \d+ min$/);
    });

    it('stores sun paths and drops what is not one', () => {
        const map = new Map<string, string>();
        (globalThis as { window?: unknown }).window = { localStorage: { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k, v); } } };
        const path = SunPathUtil.create(16.37, 48.21, 'Vienna');
        expect(SunPathUtil.save([path])).toBe(true);
        expect(SunPathUtil.load()).toEqual([path]);
        map.set('globe.sunPaths.v1', JSON.stringify([path, { text: 'x', lon: 'a', lat: 1 }, null]));
        expect(SunPathUtil.load()).toEqual([path]);
        map.set('globe.sunPaths.v1', '{');
        expect(SunPathUtil.load()).toEqual([]);
    });

});

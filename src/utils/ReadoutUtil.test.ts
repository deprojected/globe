import { ReadoutUtil } from './ReadoutUtil';

describe('ReadoutUtil.toSolarTime', () => {

    it('is near noon at the subsolar meridian and twelve hours off on the far side', () => {
        // the equation of time is a few minutes at most around the solstice
        const instant = Date.UTC(2026, 11, 22, 12, 0);
        expect(Math.abs(ReadoutUtil.toSolarTime(instant, 0, 48) - 12)).toBeLessThan(0.1);
        const far = ReadoutUtil.toSolarTime(instant, 180, 48);
        expect(Math.min(far, 24 - far)).toBeLessThan(0.1);
    });

    it('moves an hour per 15° of longitude', () => {
        const instant = Date.UTC(2026, 5, 1, 6, 0);
        const a = ReadoutUtil.toSolarTime(instant, 0, 0);
        const b = ReadoutUtil.toSolarTime(instant, 15, 0);
        expect((b - a + 24) % 24).toBeCloseTo(1, 2);
    });

});

describe('ReadoutUtil.toSunPhase', () => {

    it('ends each phase at its altitude', () => {
        expect(ReadoutUtil.toSunPhase(30)).toBe('day');
        expect(ReadoutUtil.toSunPhase(-0.5)).toBe('day');
        expect(ReadoutUtil.toSunPhase(-1)).toBe('civil twilight');
        expect(ReadoutUtil.toSunPhase(-6.5)).toBe('nautical twilight');
        expect(ReadoutUtil.toSunPhase(-12.5)).toBe('astronomical twilight');
        expect(ReadoutUtil.toSunPhase(-20)).toBe('night');
    });

});

describe('ReadoutUtil.toReadout', () => {

    it('has the sun high at noon in the tropics of the season and below the horizon at midnight', () => {
        // december solstice: overhead near 23.4°S
        const noon = ReadoutUtil.toReadout(0, -23.4, Date.UTC(2026, 11, 21, 12, 0));
        expect(noon.sunAltitude).toBeGreaterThan(89);
        expect(noon.sunPhase).toBe('day');
        const midnight = ReadoutUtil.toReadout(0, 48, Date.UTC(2026, 11, 21, 0, 0));
        expect(midnight.sunPhase).toBe('night');
    });

    it('leaves the elevation out without the image and takes it from the image otherwise', () => {
        const instant = Date.UTC(2026, 11, 22, 12, 0);
        expect(ReadoutUtil.toReadout(10, 10, instant).elevation).toBeUndefined();
        const sea = ReadoutUtil.toReadout(10, 10, instant, { width: 1, height: 1, data: new Uint16Array([20000]) });
        expect(sea.elevation).toBeLessThan(-3000);
        const land = ReadoutUtil.toReadout(10, 10, instant, { width: 1, height: 1, data: new Uint16Array([50000]) });
        expect(land.elevation).toBeGreaterThan(2900);
        expect(land.elevationApprox).toBe(true);
    });

    it('takes the detailed elevation of a terrain tile over the image', () => {
        const readout = ReadoutUtil.toReadout(16.37, 48.21, Date.UTC(2026, 11, 22, 12, 0), { width: 1, height: 1, data: new Uint16Array([50000]) }, 171.8);
        expect(readout.elevation).toBe(171.8);
        expect(readout.elevationApprox).toBe(false);
    });

});

describe('ReadoutUtil.toLines', () => {

    const base = { lon: 16.37, lat: 48.21, elevationApprox: false, solarTime: 13.5, sunAltitude: 18.04, sunPhase: 'day' as const };

    it('lists the place, the elevation to the meter, the solar time and the sun', () => {
        expect(ReadoutUtil.toLines({ ...base, elevation: 171.8 })).toEqual(['48.21°N 16.37°E', '172 m', 'solar time 13:30', 'sun 18.0° · day']);
    });

    it('marks the elevation of the image as approximate, to 10 m', () => {
        expect(ReadoutUtil.toLines({ ...base, elevation: 184.9, elevationApprox: true })[1]).toBe('≈ 180 m');
    });

    it('gives depths as negative meters, 0 m at the coast, and leaves the elevation out while it is not loaded', () => {
        expect(ReadoutUtil.toLines({ ...base, elevation: -3712, elevationApprox: true })[1]).toBe('≈ -3710 m');
        expect(ReadoutUtil.toLines({ ...base, elevation: -0.4 })[1]).toBe('0 m');
        expect(ReadoutUtil.toLines(base)).toHaveLength(3);
    });

    it('rounds the time across midnight', () => {
        expect(ReadoutUtil.formatTime(23.999)).toBe('00:00');
        expect(ReadoutUtil.formatTime(0.25)).toBe('00:15');
    });

});

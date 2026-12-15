import { FlightUtil } from './FlightUtil';
import { GeoUtil } from './GeoUtil';
import { IWindIndex, WindUtil } from './WindUtil';

const index = (...times: string[]): IWindIndex => ({
    source: 'test', level: 250, width: 720, height: 361, offset: 128,
    steps: times.map(time => ({ time, file: `${time}.png` })),
});

describe('WindUtil', () => {

    it('mixes the two steps around the instant', () => {
        const span = WindUtil.toSpan(index('2025-01-15T00:00:00Z', '2025-01-15T03:00:00Z', '2025-01-15T06:00:00Z'), Date.parse('2025-01-15T04:00:00Z'));
        expect(span?.a.time).toBe('2025-01-15T03:00:00Z');
        expect(span?.b.time).toBe('2025-01-15T06:00:00Z');
        expect(span?.mix).toBeCloseTo(1 / 3);
    });

    it('takes a step exactly at the instant as the start', () => {
        const span = WindUtil.toSpan(index('2025-01-15T00:00:00Z', '2025-01-15T03:00:00Z'), Date.parse('2025-01-15T00:00:00Z'));
        expect(span?.a.time).toBe('2025-01-15T00:00:00Z');
        expect(span?.mix).toBe(0);
    });

    it('holds the first and last step a while, then shows nothing', () => {
        const winds = index('2025-01-15T00:00:00Z', '2025-01-15T03:00:00Z');
        expect(WindUtil.toSpan(winds, Date.parse('2025-01-14T20:00:00Z'))).toMatchObject({ a: { time: '2025-01-15T00:00:00Z' }, mix: 0 });
        expect(WindUtil.toSpan(winds, Date.parse('2025-01-15T08:00:00Z'))).toMatchObject({ a: { time: '2025-01-15T03:00:00Z' }, mix: 0 });
        expect(WindUtil.toSpan(winds, Date.parse('2025-01-14T17:00:00Z'))).toBeUndefined();
        expect(WindUtil.toSpan(winds, Date.parse('2025-01-15T10:00:00Z'))).toBeUndefined();
        expect(WindUtil.toSpan(undefined, 0)).toBeUndefined();
    });

    it('does not mix across a long gap', () => {
        const winds = index('2025-01-15T00:00:00Z', '2025-03-01T00:00:00Z');
        expect(WindUtil.toSpan(winds, Date.parse('2025-01-15T02:00:00Z'))).toMatchObject({ a: { time: '2025-01-15T00:00:00Z' }, b: { time: '2025-01-15T00:00:00Z' } });
        expect(WindUtil.toSpan(winds, Date.parse('2025-02-01T00:00:00Z'))).toBeUndefined();
    });

    it('puts 250 hPa at about 10.4 km, on the scale of the terrain at full relief', () => {
        expect(WindUtil.toAltitude(250)).toBeCloseTo(10363, -1);
        const peak = GeoUtil.toTerrainHeight(1) - GeoUtil.toTerrainHeight(GeoUtil.TERRAIN_SEA_LEVEL_VALUE);
        expect(WindUtil.toOffH(250, 1)).toBeCloseTo(peak * 10363 / 8849, 4);
        expect(WindUtil.toOffH(250, 1)).toBeGreaterThan(peak);
    });

    it('keeps the wind on the scale of the flight routes while the relief is low', () => {
        expect(WindUtil.toOffH(250, 0)).toBeCloseTo(FlightUtil.ROUTE_OFF_H + 0.010363, 4);
        expect(WindUtil.toOffH(250, 0.15)).toBeCloseTo(FlightUtil.ROUTE_OFF_H + 0.010363, 4);
        expect(WindUtil.toOffH(250, 0.8)).toBeGreaterThan(WindUtil.toOffH(250, 0.15));
    });

    it('mixes by the instant between two times, clamped', () => {
        expect(WindUtil.toMix(15, 10, 20)).toBe(0.5);
        expect(WindUtil.toMix(25, 10, 20)).toBe(1);
        expect(WindUtil.toMix(5, 10, 20)).toBe(0);
        expect(WindUtil.toMix(15, 10, 10)).toBe(0);
    });

    it('gives the same random numbers for the same seed', () => {
        const a = WindUtil.createRandom(1736906400000);
        const b = WindUtil.createRandom(1736906400000);
        const c = WindUtil.createRandom(1736906400001);
        const first = [a(), a(), a()];
        expect([b(), b(), b()]).toEqual(first);
        expect(c()).not.toBe(first[0]);
        expect(first.every(v => v >= 0 && v < 1)).toBe(true);
    });

    it('draws dark trails on a bright base, white ones otherwise', () => {
        expect(WindUtil.toTrailColor(0.9, 0xffffff)).not.toBe(0xffffff);
        expect(WindUtil.toTrailColor(0, 0xffffff)).toBe(0xffffff);
        expect(WindUtil.toTrailColor(0.9, 0x000000)).toBe(0xffffff);
    });

});

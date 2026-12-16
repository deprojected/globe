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

    it('puts the storms above the highest peak and below the wind, at any relief', () => {
        const peak = GeoUtil.toTerrainHeight(1) - GeoUtil.toTerrainHeight(GeoUtil.TERRAIN_SEA_LEVEL_VALUE);
        expect(WindUtil.toOffHAt(9000, 1)).toBeGreaterThan(peak);
        [0, 0.15, 0.8, 1].forEach(relief => expect(WindUtil.toOffHAt(9000, relief)).toBeLessThan(WindUtil.toOffH(250, relief)));
    });

    it('shows storms only where a step holds the reflectivity', () => {
        const winds = index('2025-01-15T00:00:00Z', '2025-01-15T03:00:00Z');
        expect(WindUtil.hasStorms(winds)).toBe(false);
        expect(WindUtil.hasStorms(undefined)).toBe(false);
        expect(WindUtil.hasStorms({ ...winds, refcScale: 4 })).toBe(false);
        expect(WindUtil.hasStorms({ ...winds, refcScale: 4, steps: [winds.steps[0], { ...winds.steps[1], refc: true }] })).toBe(true);
    });

    it('credits the data while a level of the wind or the storms are shown at the instant', () => {
        const winds = index('2025-01-15T00:00:00Z', '2025-01-15T03:00:00Z');
        const stormy = { ...winds, refcScale: 4, steps: winds.steps.map(step => ({ ...step, refc: true })) };
        const low = { ...winds, level: 850, dir: 'wind/850' };
        const inside = Date.parse('2025-01-15T01:00:00Z');
        expect(WindUtil.toCredit([winds], winds, inside, false)).toBe(WindUtil.CREDIT);
        expect(WindUtil.toCredit([low], winds, inside, false)).toBe(WindUtil.CREDIT);
        expect(WindUtil.toCredit([], stormy, inside, true)).toBe(WindUtil.CREDIT);
        // the storms are not shown without the reflectivity, nothing is shown far from the steps or while both are off
        expect(WindUtil.toCredit([], winds, inside, true)).toBeUndefined();
        expect(WindUtil.toCredit([stormy], stormy, Date.parse('2025-02-01T00:00:00Z'), true)).toBeUndefined();
        expect(WindUtil.toCredit([], stormy, inside, false)).toBeUndefined();
        expect(WindUtil.toCredit([], undefined, inside, true)).toBeUndefined();
    });

    it('shows the main level unless switched off, further levels once switched on, each with its own styles and defaults', () => {
        const main = { ...index('2025-01-15T00:00:00Z', '2025-01-15T03:00:00Z'), dir: 'wind' };
        const low = { ...main, level: 850, dir: 'wind/850' };
        const none = { styles: {}, shown: {} };
        expect(WindUtil.isMain(main)).toBe(true);
        expect(WindUtil.isMain(low)).toBe(false);
        expect(WindUtil.isShown(none, main)).toBe(true);
        expect(WindUtil.isShown(none, low)).toBe(false);
        expect(WindUtil.isShown({ styles: {}, shown: { '250': false, '850': true } }, main)).toBe(false);
        expect(WindUtil.isShown({ styles: {}, shown: { '250': false, '850': true } }, low)).toBe(true);
        const inside = Date.parse('2025-01-15T01:00:00Z');
        expect(WindUtil.toLevelStyle(none, main, inside)).toEqual(WindUtil.DEFAULT_STYLE);
        expect(WindUtil.toLevelStyle(none, low, inside)).toEqual(WindUtil.FURTHER_STYLE);
        const settings = { styles: { '850': { '2025-01-15T00:00:00Z': { opacity: 0.2 } } }, shown: {} };
        expect(WindUtil.toLevelStyle(settings, low, inside)).toEqual({ ...WindUtil.FURTHER_STYLE, opacity: 0.2 });
        expect(WindUtil.toLevelStyle(settings, main, inside)).toEqual(WindUtil.DEFAULT_STYLE);
        expect(WindUtil.toUrl(low, low.steps[0])).toContain('wind/850/2025-01-15T00:00:00Z.png');
    });

    it('keeps valid stored settings only', () => {
        expect(WindUtil.toSanitizedSettings({
            styles: { '850': { '2025-01-15T00:00:00Z': { opacity: 3 }, 'nope': { opacity: 0.5 } }, 'x': {} },
            shown: { '850': true, '250': 'yes', 'y': false },
        })).toEqual({ styles: { '850': { '2025-01-15T00:00:00Z': { opacity: 1 } } }, shown: { '850': true } });
        expect(WindUtil.toSanitizedSettings(null)).toEqual({ styles: {}, shown: {} });
    });

    it('makes the particles of slower levels fully opaque at slower winds', () => {
        expect(WindUtil.toSpeedFull(250)).toBeCloseTo(WindUtil.SPEED_FULL_HIGH);
        expect(WindUtil.toSpeedFull(850)).toBeCloseTo(WindUtil.SPEED_FULL_LOW);
        expect(WindUtil.toSpeedFull(500)).toBeGreaterThan(WindUtil.SPEED_FULL_LOW);
        expect(WindUtil.toSpeedFull(500)).toBeLessThan(WindUtil.SPEED_FULL_HIGH);
        expect(WindUtil.toSpeedFull(1000)).toBe(WindUtil.SPEED_FULL_LOW);
        expect(WindUtil.toSpeedFull(100)).toBe(WindUtil.SPEED_FULL_HIGH);
    });

    it('keeps a range chosen across levels by the range overlapping it', () => {
        const high = WindUtil.toRanges(index('2026-12-01T00:00:00Z', '2026-12-01T03:00:00Z', '2026-12-01T06:00:00Z', '2026-12-13T00:00:00Z', '2026-12-13T03:00:00Z'));
        const low = WindUtil.toRanges(index('2026-12-13T03:00:00Z', '2026-12-13T06:00:00Z'));
        expect(WindUtil.toOverlappingRange(low, high[1])).toBe(low[0]);
        expect(WindUtil.toOverlappingRange(high, low[0])).toBe(high[1]);
        expect(WindUtil.toOverlappingRange(low, high[0])).toBeUndefined();
        expect(WindUtil.toOverlappingRange(low, undefined)).toBeUndefined();
    });

    it('names a level by its pressure and altitude', () => {
        expect(WindUtil.toLevelLabel(250)).toBe('250 hPa · 10.4 km');
        expect(WindUtil.toLevelLabel(850)).toBe('850 hPa · 1.5 km');
    });

    it('draws the levels below the storms before them', () => {
        expect(WindUtil.toAltitude(250)).toBeGreaterThan(WindUtil.STORM_ALTITUDE);
        expect(WindUtil.toAltitude(850)).toBeLessThan(WindUtil.STORM_ALTITUDE);
    });

    it('slows the particles in a video by the time per frame, between a still and the real wind', () => {
        // a flight of 10 hours in 30 seconds
        const flight = WindUtil.toTimeScale(36000 / 30);
        expect(flight).toBeCloseTo(0.21, 2);
        // faster than the wind, slower than a still
        expect(flight).toBeGreaterThan(36000 / 30 / WindUtil.REAL_RATE);
        expect(flight).toBeLessThan(1);
        // as a still where the wind moves as fast, never faster, the slowest where the instant stands still
        expect(WindUtil.toTimeScale(WindUtil.REAL_RATE)).toBeCloseTo(1);
        expect(WindUtil.toTimeScale(10 * WindUtil.REAL_RATE)).toBe(1);
        expect(WindUtil.toTimeScale(0)).toBe(WindUtil.TIME_SCALE_MIN);
        expect(WindUtil.toTimeScale(Number.NaN)).toBe(1);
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

    describe('ranges and styles', () => {

        const winds = index('2025-01-15T00:00:00Z', '2025-01-15T03:00:00Z', '2025-01-15T06:00:00Z', '2026-12-14T00:00:00Z', '2026-12-14T03:00:00Z');
        const ranges = WindUtil.toRanges(winds);

        it('splits the steps into ranges at gaps longer than MAX_GAP_MS', () => {
            expect(ranges).toEqual([
                { key: '2025-01-15T00:00:00Z', start: Date.parse('2025-01-15T00:00:00Z'), end: Date.parse('2025-01-15T06:00:00Z'), steps: 3 },
                { key: '2026-12-14T00:00:00Z', start: Date.parse('2026-12-14T00:00:00Z'), end: Date.parse('2026-12-14T03:00:00Z'), steps: 2 },
            ]);
            expect(WindUtil.toRanges(undefined)).toEqual([]);
        });

        it('finds the range shown at an instant, as far as the wind is held', () => {
            expect(WindUtil.toRangeAt(ranges, Date.parse('2025-01-15T04:00:00Z'))).toBe(ranges[0]);
            expect(WindUtil.toRangeAt(ranges, Date.parse('2025-01-15T11:00:00Z'))).toBe(ranges[0]);
            expect(WindUtil.toRangeAt(ranges, Date.parse('2026-12-13T19:00:00Z'))).toBe(ranges[1]);
            expect(WindUtil.toRangeAt(ranges, Date.parse('2025-06-01T00:00:00Z'))).toBeUndefined();
        });

        it('keeps the style of a range that grew by a later fetch', () => {
            const styles = { '2026-12-14T00:00:00Z': { opacity: 0.5 } };
            const grown = WindUtil.toRanges(index('2026-12-13T21:00:00Z', '2026-12-14T00:00:00Z', '2026-12-14T03:00:00Z'))[0];
            expect(grown.key).toBe('2026-12-13T21:00:00Z');
            expect(WindUtil.toStyleKey(grown, styles)).toBe('2026-12-14T00:00:00Z');
            expect(WindUtil.toStyle(grown, styles)).toEqual({ ...WindUtil.DEFAULT_STYLE, opacity: 0.5 });
            expect(WindUtil.toStyle(ranges[0], styles)).toEqual(WindUtil.DEFAULT_STYLE);
            expect(WindUtil.toStyle(undefined, styles)).toEqual(WindUtil.DEFAULT_STYLE);
        });

        it('keeps the style in its bounds, the particles in whole rows', () => {
            expect(WindUtil.toSanitizedStyle({ opacity: 2, advance: 0, particles: 50000 })).toEqual({ opacity: 1, advance: WindUtil.ADVANCE_MIN, particles: 49920 });
            expect(WindUtil.toSanitizedStyle({ particles: 1e9 })).toEqual({ particles: WindUtil.PARTICLES_MAX });
            expect(WindUtil.toSanitizedStyle({ opacity: 'x' })).toEqual({});
            expect(WindUtil.toSanitizedStyle({ color: 0xff8800 })).toEqual({ color: 0xff8800 });
            expect(WindUtil.toSanitizedStyle({ color: 0x1000000 })).toEqual({});
            expect(WindUtil.toSanitizedStyle({ color: undefined, opacity: 0.5 })).toEqual({ opacity: 0.5 });
            expect(WindUtil.DEFAULT_STYLE.particles % WindUtil.PARTICLE_ROW).toBe(0);
        });

    });

    it('draws light trails fainter than dark ones', () => {
        expect(WindUtil.toOpacityWeight(0xffffff)).toBeCloseTo(1 - WindUtil.LIGHT_DAMPING, 9);
        expect(WindUtil.toOpacityWeight(0x000000)).toBe(1);
        expect(WindUtil.toOpacityWeight(WindUtil.DARK_TRAIL_COLOR)).toBeGreaterThan(0.95);
    });

    it('draws dark trails on a bright base, white ones otherwise', () => {
        expect(WindUtil.toTrailColor(0.9, 0xffffff)).not.toBe(0xffffff);
        expect(WindUtil.toTrailColor(0, 0xffffff)).toBe(0xffffff);
        expect(WindUtil.toTrailColor(0.9, 0x000000)).toBe(0xffffff);
    });

});

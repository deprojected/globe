import { SearchLunarEclipse } from 'astronomy-engine';
import { MoonPhaseUtil } from './MoonPhaseUtil';

/**
 * the share of a unit disc around the origin covered by a circle of radius r at distance d
 */
const coverage = (d: number, r: number): number => {
    if (d >= 1 + r) {
        return 0;
    }
    if (d <= r - 1) {
        return 1;
    }
    if (d <= 1 - r) {
        return r * r;
    }
    const a = r * r * Math.acos((d * d + r * r - 1) / (2 * d * r));
    const b = Math.acos((d * d + 1 - r * r) / (2 * d));
    const c = 0.5 * Math.sqrt((-d + r + 1) * (d + r - 1) * (d - r + 1) * (d + r + 1));
    return (a + b - c) / Math.PI;
};

describe('MoonPhaseUtil', () => {

    it('names a full moon and lights the whole disc', () => {
        const { name, fraction } = MoonPhaseUtil.toPhase(Date.UTC(2024, 0, 25, 17, 54));
        expect(name).toBe('full moon');
        expect(fraction).toBeGreaterThan(0.99);
    });

    it('names a new moon and lights none of the disc', () => {
        const { name, fraction } = MoonPhaseUtil.toPhase(Date.UTC(2024, 0, 11, 11, 57));
        expect(name).toBe('new moon');
        expect(fraction).toBeLessThan(0.01);
    });

    it('names the phases between the principal ones', () => {
        expect(MoonPhaseUtil.toName(0.12)).toBe('waxing crescent');
        expect(MoonPhaseUtil.toName(0.25)).toBe('first quarter');
        expect(MoonPhaseUtil.toName(0.38)).toBe('waxing gibbous');
        expect(MoonPhaseUtil.toName(0.62)).toBe('waning gibbous');
        expect(MoonPhaseUtil.toName(0.75)).toBe('last quarter');
        expect(MoonPhaseUtil.toName(0.88)).toBe('waning crescent');
    });

    it('puts the terminator on the lit limb at new moon, through the center at the quarters and on the opposite limb at full moon', () => {
        expect(MoonPhaseUtil.toLitShape(0, 0)).toEqual({ side: 1, terminator: 1 });
        expect(MoonPhaseUtil.toLitShape(0.25, 0.5).side).toBe(1);
        expect(MoonPhaseUtil.toLitShape(0.25, 0.5).terminator).toBeCloseTo(0, 6);
        expect(MoonPhaseUtil.toLitShape(0.5, 1).side).toBe(-1);
        expect(MoonPhaseUtil.toLitShape(0.5, 1).terminator).toBeCloseTo(1, 6);
        expect(MoonPhaseUtil.toLitShape(0.75, 0.5).side).toBe(-1);
        expect(MoonPhaseUtil.toLitShape(0.75, 0.5).terminator).toBeCloseTo(0, 6);
        // a waning crescent: lit on the left, the terminator on the left too
        expect(MoonPhaseUtil.toLitShape(0.9, 0.1).terminator).toBeLessThan(0);
    });

    it('lights the reported fraction of the disc', () => {
        for (let day = 0; day < 30; day += 0.5) {
            const { phase, fraction } = MoonPhaseUtil.toPhase(Date.UTC(2024, 0, 1) + day * 86400000);
            const { side, terminator } = MoonPhaseUtil.toLitShape(phase, fraction);
            // the lit area of a unit disc is half the disc minus (or plus) half the terminator ellipse
            const lit = (Math.PI / 2 - side * terminator * Math.PI / 2) / Math.PI;
            expect(lit).toBeCloseTo(fraction, 6);
        }
    });

    it('takes the polar angle of the view from the direction the camera looks in', () => {
        expect(MoonPhaseUtil.toPolar({ x: 0, y: -1, z: 0 })).toBeCloseTo(0, 6);
        expect(MoonPhaseUtil.toPolar({ x: 0, y: 0, z: -2 })).toBeCloseTo(Math.PI / 2, 6);
        expect(MoonPhaseUtil.toPolar({ x: 0, y: 1, z: 0 })).toBeCloseTo(Math.PI, 6);
    });

    it('slides down the right border from the top to above the signature', () => {
        const top = MoonPhaseUtil.toCenter(0, 1280, 800);
        const middle = MoonPhaseUtil.toCenter(Math.PI / 2, 1280, 800);
        const bottom = MoonPhaseUtil.toCenter(Math.PI, 1280, 800);
        expect(top.x).toBe(bottom.x);
        expect(top.y).toBeLessThan(middle.y);
        expect(middle.y).toBeLessThan(bottom.y);
        expect(bottom.y).toBeLessThan(800 - 28 - 22);
    });

    it.each([
        ['total, 2026-03-03', Date.UTC(2026, 1, 15)],
        ['partial, 2026-08-28', Date.UTC(2026, 7, 15)],
        ['partial, 2023-10-28', Date.UTC(2023, 9, 15)],
    ])('covers the disc with the umbra as astronomy-engine reports at the peak of the %s eclipse', (_name, from) => {
        const eclipse = SearchLunarEclipse(new Date(from));
        const shadow = MoonPhaseUtil.toShadow(eclipse.peak.date.getTime())!;
        expect(shadow).toBeDefined();
        expect(coverage(Math.hypot(shadow.x, shadow.y), shadow.umbra)).toBeCloseTo(eclipse.obscuration, 1);
    });

    it('shows no shadow away from an eclipse', () => {
        expect(MoonPhaseUtil.toShadow(Date.UTC(2026, 0, 3, 10))).toBeUndefined();
        expect(MoonPhaseUtil.toPhase(Date.UTC(2026, 0, 3, 10)).shadow).toBeUndefined();
    });

    it('moves the shadow across the disc from east to west', () => {
        // the moon moves east through the shadow, so relative to the moon the shadow moves west, to the right on the disc: it first bites into the east (left) limb
        const peak = SearchLunarEclipse(new Date(Date.UTC(2026, 1, 15))).peak.date.getTime();
        const before = MoonPhaseUtil.toShadow(peak - 3600000)!;
        const after = MoonPhaseUtil.toShadow(peak + 3600000)!;
        expect(before.x).toBeLessThan(after.x);
    });

});

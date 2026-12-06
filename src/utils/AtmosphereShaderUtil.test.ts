import { describe, expect, it } from 'vitest';
import { AtmosphereShaderUtil } from './AtmosphereShaderUtil';

/**
 * the path through the shell by plain ray / sphere intersection, in double precision
 * the ray starts on the outer sphere (radius r) at (0, r) and runs along (sin, -cos) of the angle to the inward normal
 */
const referencePath = (mu: number, radius: number, height: number) => {
    const dx = Math.sqrt(1 - mu * mu), dy = mu; // mu is the cosine to the outward normal (0, 1)
    const oy = radius;
    // |o + t d|² = rr  =>  t² + 2 (o·d) t + |o|² - rr = 0
    const b = oy * dy, inner = radius - height;
    const discInner = b * b - (oy * oy - inner * inner);
    if (discInner > 0) {
        return -b - Math.sqrt(discInner);
    }
    return -2 * b;
};

describe('AtmosphereShaderUtil', () => {

    it.each([
        [1.0, -1.0], [1.0, -0.5], [1.0, -0.2], [1.0, -0.05], [1.0, -0.01],
        [5.0, -0.3], [50.0, -0.03], [50.0, -0.001],
    ])('matches the ray / sphere path (radius %d, mu %d)', (radius, mu) => {
        const h = AtmosphereShaderUtil.HEIGHT;
        expect(AtmosphereShaderUtil.toPathLength(mu, 1 / radius, h)).toBeCloseTo(referencePath(mu, radius, h), 8);
    });

    it('is the thickness looking straight down', () => {
        expect(AtmosphereShaderUtil.toPathLength(-1, 1, 0.025)).toBeCloseTo(0.025, 10);
    });

    it('becomes the path through a flat layer for a very large radius', () => {
        const h = AtmosphereShaderUtil.HEIGHT;
        [-1, -0.3, -0.1].forEach(mu => {
            expect(AtmosphereShaderUtil.toPathLength(mu, 1e-6, h)).toBeCloseTo(h / -mu, 5);
        });
    });

    it('is longest just above the inner sphere and nothing leaving the shell', () => {
        const h = AtmosphereShaderUtil.HEIGHT;
        const k = h * (2 - h);
        const grazing = AtmosphereShaderUtil.toPathLength(-Math.sqrt(k) + 1e-9, 1, h);
        expect(grazing).toBeCloseTo(2 * Math.sqrt(k), 4); // the chord tangent to the inner sphere
        expect(AtmosphereShaderUtil.toPathLength(0.1, 1, h)).toBe(0);
    });

    it('fades the edge only once the cap is open', () => {
        expect(AtmosphereShaderUtil.toEdgeFade(180)).toBe(0);
        expect(AtmosphereShaderUtil.toEdgeFade(175)).toBe(0.5);
        expect(AtmosphereShaderUtil.toEdgeFade(90)).toBe(1);
        expect(AtmosphereShaderUtil.toEdgeFade(0)).toBe(1);
    });

});

describe('AtmosphereShaderUtil edge', () => {

    it('limits only lines heading toward the edge of an open cap', () => {
        expect(AtmosphereShaderUtil.toEdgePathLength(2, 0.1, 0.5, 1)).toBeCloseTo(0.2, 10); // leaves through the cut side
        expect(AtmosphereShaderUtil.toEdgePathLength(2, 0.1, -0.5, 1)).toBe(2); // heading inward
        expect(AtmosphereShaderUtil.toEdgePathLength(2, 0.1, 0.5, 0)).toBe(2); // full globe, no edge
        expect(AtmosphereShaderUtil.toEdgePathLength(2, 0.1, 0.5, 0.1)).toBe(2); // the limit vanishes toward the full globe
    });

});

describe('AtmosphereShaderUtil glow', () => {

    const g = AtmosphereShaderUtil.GLOW_HEIGHT;
    const kGlow = g * (2 - g);
    const kGround = AtmosphereShaderUtil.HEIGHT * (2 - AtmosphereShaderUtil.HEIGHT);

    it('is the band thickness looking straight down', () => {
        expect(AtmosphereShaderUtil.toGlowPathLength(-1, 1)).toBeCloseTo(g, 10);
    });

    it('has no jump where a line just touches the lower boundary of the band', () => {
        const mu = -Math.sqrt(kGlow);
        expect(AtmosphereShaderUtil.toGlowPathLength(mu - 1e-12, 1)).toBeCloseTo(AtmosphereShaderUtil.toGlowPathLength(mu + 1e-12, 1), 4);
    });

    it('is longest just above the band and much shorter for lines that pass lower, above the ground', () => {
        const atLine = AtmosphereShaderUtil.toGlowPathLength(-Math.sqrt(kGlow), 1);
        const lower = AtmosphereShaderUtil.toGlowPathLength(-(Math.sqrt(kGlow) + Math.sqrt(kGround)) / 2, 1);
        expect(atLine).toBeCloseTo(2 * Math.sqrt(kGlow), 6);
        expect(lower).toBeLessThan(atLine / 2);
    });

});

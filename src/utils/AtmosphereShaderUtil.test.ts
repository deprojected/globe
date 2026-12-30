import { AtmosphereShaderUtil } from './AtmosphereShaderUtil';
import { FlightUtil } from './FlightUtil';
import { WindUtil } from './WindUtil';

/**
 * the path through the shell by plain ray / sphere intersection, in double precision
 * the ray starts on the outer sphere (radius r) at (0, r) and runs along (sin, -cos) of the angle to the inward normal
 */
const referencePath = (mu: number, radius: number, height: number) => {
    const dy = mu; // mu is the cosine to the outward normal (0, 1), the x component sqrt(1 - mu²) is not needed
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
        const h = AtmosphereShaderUtil.HEIGHT_MIN;
        expect(AtmosphereShaderUtil.toPathLength(mu, 1 / radius, h)).toBeCloseTo(referencePath(mu, radius, h), 8);
    });

    it('is the thickness looking straight down', () => {
        expect(AtmosphereShaderUtil.toPathLength(-1, 1, 0.025)).toBeCloseTo(0.025, 10);
    });

    it('becomes the path through a flat layer for a very large radius', () => {
        const h = AtmosphereShaderUtil.HEIGHT_MIN;
        [-1, -0.3, -0.1].forEach(mu => {
            expect(AtmosphereShaderUtil.toPathLength(mu, 1e-6, h)).toBeCloseTo(h / -mu, 5);
        });
    });

    it('is longest just above the inner sphere and nothing leaving the shell', () => {
        const h = AtmosphereShaderUtil.HEIGHT_MIN;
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
    const kGround = AtmosphereShaderUtil.HEIGHT_MIN * (2 - AtmosphereShaderUtil.HEIGHT_MIN);

    it('is the band thickness looking straight down', () => {
        expect(AtmosphereShaderUtil.toGlowPathLength(-1, 1, AtmosphereShaderUtil.HEIGHT_MIN)).toBeCloseTo(g, 10);
    });

    it('has no jump where a line just touches the lower boundary of the band', () => {
        const mu = -Math.sqrt(kGlow);
        expect(AtmosphereShaderUtil.toGlowPathLength(mu - 1e-12, 1, AtmosphereShaderUtil.HEIGHT_MIN)).toBeCloseTo(AtmosphereShaderUtil.toGlowPathLength(mu + 1e-12, 1, AtmosphereShaderUtil.HEIGHT_MIN), 4);
    });

    it('is longest just above the band and much shorter for lines that pass lower, above the ground', () => {
        const atLine = AtmosphereShaderUtil.toGlowPathLength(-Math.sqrt(kGlow), 1, AtmosphereShaderUtil.HEIGHT_MIN);
        const lower = AtmosphereShaderUtil.toGlowPathLength(-(Math.sqrt(kGlow) + Math.sqrt(kGround)) / 2, 1, AtmosphereShaderUtil.HEIGHT_MIN);
        expect(atLine).toBeCloseTo(2 * Math.sqrt(kGlow), 6);
        expect(lower).toBeLessThan(atLine / 2);
    });

});

describe('AtmosphereShaderUtil terrain', () => {

    /**
     * from the point (0, r) toward the camera, along (sin, cos) of the angle to the outward normal, until it leaves the outer sphere (radius R)
     */
    const referenceTerrainPath = (cosT: number, radius: number, depth: number) => {
        const r = radius - depth;
        const b = r * cosT;
        return -b + Math.sqrt(b * b - (r * r - radius * radius));
    };

    it.each([
        [1.0, 1.0, 0.025], [1.0, 0.3, 0.01], [1.0, 0.02, 0.015], [1.0, 0.0, 0.01], [1.0, -0.05, 0.01],
        [5.0, 0.1, 0.02], [50.0, 0.01, 0.025],
    ])('matches the ray / sphere path (radius %d, cosT %d, depth %d)', (radius, cosT, depth) => {
        expect(AtmosphereShaderUtil.toTerrainPathLength(cosT, depth, 1 / radius)).toBeCloseTo(referenceTerrainPath(cosT, radius, depth), 8);
    });

    it('is the path through the whole shell for a point at sea level', () => {
        const h = AtmosphereShaderUtil.HEIGHT_MIN;
        [1, 0.5, 0.2].forEach(cosT => {
            const mu = -Math.sqrt(1 - (1 - h) ** 2 * (1 - cosT * cosT));
            expect(AtmosphereShaderUtil.toTerrainPathLength(cosT, h, 1)).toBeCloseTo(AtmosphereShaderUtil.toPathLength(mu, 1, h), 10);
        });
    });

    it('is much shorter for a mountain at the rim than the path down to sea level', () => {
        const h = AtmosphereShaderUtil.HEIGHT_MIN;
        const grazing = AtmosphereShaderUtil.toPathLength(-Math.sqrt(h * (2 - h)) + 1e-9, 1, h);
        const peak = AtmosphereShaderUtil.toTerrainPathLength(0.05, h - 0.015, 1);
        expect(peak).toBeLessThan(grazing / 2);
    });

    it('becomes the path through a flat layer for a very large radius', () => {
        expect(AtmosphereShaderUtil.toTerrainPathLength(0.2, 0.01, 1e-6)).toBeCloseTo(0.01 / 0.2, 5);
    });

});

describe('AtmosphereShaderUtil air colors', () => {

    const luminance = (c: { x: number, y: number, z: number }) => 0.2126 * c.x + 0.7152 * c.y + 0.0722 * c.z;

    it('keeps the blue day and warm dusk air without wash', () => {
        const { day, dusk } = AtmosphereShaderUtil.toAirColors(0, 0xffffff);
        expect(day.equals(AtmosphereShaderUtil.COLOR_DAY)).toBe(true);
        expect(dusk.equals(AtmosphereShaderUtil.COLOR_DUSK)).toBe(true);
    });

    it('turns the air towards the wash color by the wash, at the brightness of the day air', () => {
        // white wash, all the way: grey air as bright as the blue
        const white = AtmosphereShaderUtil.toAirColors(1, 0xffffff);
        expect(white.day.x).toBeCloseTo(white.day.z, 6);
        expect(luminance(white.day)).toBeCloseTo(luminance(AtmosphereShaderUtil.COLOR_DAY), 6);
        expect(luminance(white.dusk)).toBeCloseTo(luminance(AtmosphereShaderUtil.COLOR_DUSK), 6);
        // a warm parchment, most of the way: warmer than blue
        const parchment = AtmosphereShaderUtil.toAirColors(0.9, 0xf0e2c0);
        expect(parchment.day.x).toBeGreaterThan(parchment.day.z);
        // black: grey air, not none
        const black = AtmosphereShaderUtil.toAirColors(1, 0x000000);
        expect(luminance(black.day)).toBeCloseTo(luminance(AtmosphereShaderUtil.COLOR_DAY), 6);
        expect(black.day.x).toBeCloseTo(black.day.y, 6);
    });

});

describe('AtmosphereShaderUtil relief', () => {

    it('keeps flights at cruising altitude and the wind inside the air at any relief', () => {
        [0, 0.15, 0.5, 0.62, 0.8, 1].forEach(relief => {
            const height = AtmosphereShaderUtil.toHeight(relief);
            expect(height).toBeGreaterThan(FlightUtil.ROUTE_OFF_H + FlightUtil.toAltitudeH(12500, relief) + AtmosphereShaderUtil.GLOW_HEIGHT);
            expect(height).toBeGreaterThan(WindUtil.toOffH(250, relief) + AtmosphereShaderUtil.GLOW_HEIGHT);
        });
    });

    it('stays at its smallest height while the relief is low', () => {
        [0, 0.15, 0.6].forEach(relief => expect(AtmosphereShaderUtil.toHeight(relief)).toBe(AtmosphereShaderUtil.HEIGHT_MIN));
        expect(AtmosphereShaderUtil.toHeight(1)).toBeCloseTo(0.04, 3);
        expect(AtmosphereShaderUtil.toDensity(AtmosphereShaderUtil.HEIGHT_MIN)).toBe(AtmosphereShaderUtil.DENSITY);
    });

    it('keeps the haze at the rim as the shell grows', () => {
        const toRimHaze = (h: number) => 1 - Math.exp(-AtmosphereShaderUtil.toDensity(h) * AtmosphereShaderUtil.toPathLength(-Math.sqrt(h * (2 - h)) + 1e-9, 1, h) / h);
        expect(toRimHaze(AtmosphereShaderUtil.toHeight(1))).toBeCloseTo(toRimHaze(AtmosphereShaderUtil.HEIGHT_MIN), 2);
    });

});

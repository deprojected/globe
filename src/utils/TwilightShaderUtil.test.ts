import { EclipsePathUtil } from './EclipsePathUtil';
import { GeoUtil } from './GeoUtil';
import { TwilightShaderUtil } from './TwilightShaderUtil';

const INSTANTS = [Date.UTC(2026, 5, 21, 12), Date.UTC(2026, 11, 21, 3, 30), Date.UTC(2026, 2, 20, 18, 15)];

describe('GeoUtil.getSunElevation', () => {

    // the terminator circles (offT degrees beyond the terminator) were the edges of the shading drawn into canvases
    // their points, converted to the globe's uv longitude / latitude the way the canvas drawing did, must be at elevation offT
    it.each(INSTANTS)('matches the terminator circles at %d', instant => {
        const sunDir = GeoUtil.getSunDirection(instant);
        for (const offT of [0, -6, -12]) {
            const points = GeoUtil.getTerminatorPoints(instant, 180, offT).points;
            for (let i = 0; i < points.length; i += 37) {
                const point = points[i];
                const degLon = -Math.atan2(point.z, point.x) * GeoUtil.RAD_TO_GRAD + 180;
                const degLat = Math.asin(point.y) * GeoUtil.RAD_TO_GRAD;
                expect(GeoUtil.getSunElevation(sunDir, degLon, degLat)).toBeCloseTo(offT, 6);
            }
        }
    });

    it.each(INSTANTS)('has the sun in zenith at the subsolar point at %d', instant => {
        const [lon, lat] = GeoUtil.getSubsolarPoint(instant);
        // real longitude to mesh longitude, as for flights and borders (degLon = lon - 180), the direction is periodic
        expect(GeoUtil.getSunElevation(GeoUtil.getSunDirection(instant), lon - 180, lat)).toBeCloseTo(90, 4);
    });

});

describe('TwilightShaderUtil.toTwilightLayers', () => {

    it('has no shading in daylight and full shading beyond the twilight depth', () => {
        expect(TwilightShaderUtil.toTwilightLayers(30)).toBe(0);
        expect(TwilightShaderUtil.toTwilightLayers(0)).toBe(0);
        expect(TwilightShaderUtil.toTwilightLayers(-6)).toBeCloseTo(6.5, 9);
        expect(TwilightShaderUtil.toTwilightLayers(-12)).toBe(TwilightShaderUtil.TWILIGHT_LAYERS);
        expect(TwilightShaderUtil.toTwilightLayers(-60)).toBe(TwilightShaderUtil.TWILIGHT_LAYERS);
    });

});

describe('TwilightShaderUtil.toGlow', () => {

    it('glows from sunset through twilight, fainter the deeper the sun, and not at night', () => {
        expect(TwilightShaderUtil.toGlow(10)).toBe(TwilightShaderUtil.GLOW);
        expect(TwilightShaderUtil.toGlow(0)).toBe(TwilightShaderUtil.GLOW);
        const glows = [-3, -6, -9, -12].map(TwilightShaderUtil.toGlow);
        glows.reduce((previous, glow) => {
            expect(glow).toBeLessThan(previous);
            return glow;
        }, TwilightShaderUtil.GLOW);
        expect(TwilightShaderUtil.toGlow(-12)).toBe(0);
        expect(TwilightShaderUtil.toGlow(-30)).toBe(0);
    });

});

describe('TwilightShaderUtil.toObscuration', () => {

    const SUN = 0.00465;

    it('is 0 while the discs do not touch, 1 in totality and the area ratio in annularity', () => {
        expect(TwilightShaderUtil.toObscuration(SUN, SUN * 1.05, SUN * 2.1)).toBe(0);
        expect(TwilightShaderUtil.toObscuration(SUN, SUN * 1.05, SUN * 0.02)).toBe(1);
        expect(TwilightShaderUtil.toObscuration(SUN, SUN * 0.95, SUN * 0.02)).toBeCloseTo(0.95 * 0.95, 9);
    });

    it('covers half the disc where two equal discs overlap by about 0.4 of their radius', () => {
        // two equal discs at distance d overlap by 2 acos(d / 2) - d / 2 * sqrt(4 - d^2) over pi, half at d = 0.8079
        expect(TwilightShaderUtil.toObscuration(SUN, SUN, SUN * 0.8079)).toBeCloseTo(0.5, 3);
    });

    it('grows continuously as the moon moves in', () => {
        let previous = 0;
        for (let d = 2.2; d >= 0; d -= 0.01) {
            const obscuration = TwilightShaderUtil.toObscuration(SUN, SUN * 1.03, SUN * d);
            expect(obscuration).toBeGreaterThanOrEqual(previous - 1e-12);
            expect(obscuration - previous).toBeLessThan(0.03);
            previous = obscuration;
        }
        expect(previous).toBe(1);
    });

});

describe('TwilightShaderUtil.toEclipseLayers', () => {

    it('adds nothing without an eclipse, little in a deep partial eclipse and about the darkness of civil twilight in totality', () => {
        expect(TwilightShaderUtil.toEclipseLayers(0)).toBeCloseTo(0, 9);
        expect(TwilightShaderUtil.toEclipseLayers(0.9)).toBeCloseTo(TwilightShaderUtil.ECLIPSE_LAYERS_PER_DECADE, 9);
        expect(TwilightShaderUtil.toEclipseLayers(1)).toBeCloseTo(TwilightShaderUtil.toTwilightLayers(-7.4), 1);
    });

});

describe('TwilightShaderUtil.toEclipseDim', () => {

    it('keeps all light without an eclipse and dims like the land, about to a fifteenth, in totality', () => {
        expect(TwilightShaderUtil.toEclipseDim(0)).toBe(1);
        const totality = TwilightShaderUtil.toEclipseDim(TwilightShaderUtil.toEclipseLayers(1));
        // the land keeps its color darkened by the color term and the share the night lights leave (1 - twilightLights)
        const layers = TwilightShaderUtil.toEclipseLayers(1);
        expect(totality).toBeCloseTo(Math.pow(TwilightShaderUtil.COLOR_KEEP, layers * TwilightShaderUtil.SRGB_GAMMA) * Math.pow(TwilightShaderUtil.NIGHT_KEEP, layers), 9);
        expect(totality).toBeGreaterThan(0.05);
        expect(totality).toBeLessThan(0.08);
    });

});

describe('TwilightShaderUtil.toObscurationAt', () => {

    // the place on the ellipsoid of a real longitude / latitude, as the shader sees it, mesh longitude = lon - 180
    const toPlace = ([lon, lat]: [number, number]) => TwilightShaderUtil.toGeoPlace(lon - 180, lat);

    const TOTAL = Date.UTC(2024, 3, 8, 18, 17, 20);
    const ANNULAR = Date.UTC(2024, 9, 2, 18, 45);
    const GREENLAND = Date.UTC(2026, 7, 12, 17, 30);
    const MAGNITUDE_TOLERANCE = 0.0005;

    it('is total on the shadow axis of a total eclipse', () => {
        const uniforms = TwilightShaderUtil.createUniforms(TOTAL);
        const center = EclipsePathUtil.toFootprint(TOTAL)!.center!;
        expect(TwilightShaderUtil.toObscurationAt(toPlace(center), uniforms)).toBe(1);
    });

    it('leaves a ring of the sun on the shadow axis of an annular eclipse', () => {
        const uniforms = TwilightShaderUtil.createUniforms(ANNULAR);
        const center = EclipsePathUtil.toFootprint(ANNULAR)!.center!;
        const obscuration = TwilightShaderUtil.toObscurationAt(toPlace(center), uniforms);
        expect(obscuration).toBeGreaterThan(0.8);
        expect(obscuration).toBeLessThan(0.95);
    });

    it('is 0 away from the eclipse and on the far side of the earth', () => {
        const uniforms = TwilightShaderUtil.createUniforms(TOTAL);
        const [lon, lat] = EclipsePathUtil.toFootprint(TOTAL)!.center!;
        expect(TwilightShaderUtil.toObscurationAt(toPlace([lon + 90, 0]), uniforms)).toBe(0);
        expect(TwilightShaderUtil.toObscurationAt(toPlace([lon + 180, -lat]), uniforms)).toBe(0);
    });

    // magnitude 1 is the outline of the full shadow, a low sun (17:30 UTC over greenland, 24 degrees high) stretches it and shows any error in the height of the ground
    // 0.0005 of magnitude is about 2 km at the edge of the full shadow there (on a sphere, or seen without the sun's parallax, it was 0.004 to 0.01)
    it.each([[TOTAL, 0.2], [TOTAL, 0.6], [TOTAL, 1], [GREENLAND, 1], [GREENLAND, 0.5]])('matches the magnitude line at %d of magnitude %d', (instant, magnitude) => {
        const uniforms = TwilightShaderUtil.createUniforms(instant);
        const outline = EclipsePathUtil.toFootprint(instant, magnitude)!.outline;
        for (let i = 0; i < outline.length; i += Math.max(1, Math.floor(outline.length / 12))) {
            const place = toPlace(outline[i]);
            const toMoon = uniforms.uMoonPos.value.clone().sub(place);
            const toSun = uniforms.uSunDir.value.clone().multiplyScalar(uniforms.uSunDistance.value).sub(place);
            const moonRadius = Math.asin(uniforms.uMoonRadius.value / toMoon.length());
            const sunRadius = Math.asin(uniforms.uSunRadius.value / toSun.length());
            const separation = toMoon.angleTo(toSun);
            // the magnitude, the part of the sun's diameter covered
            expect(Math.abs((sunRadius + moonRadius - separation) / (2 * sunRadius) - magnitude)).toBeLessThan(MAGNITUDE_TOLERANCE);
        }
    });

});

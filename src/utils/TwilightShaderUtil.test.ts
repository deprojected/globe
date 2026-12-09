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

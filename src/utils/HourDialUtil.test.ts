import { Texture, Vector2 } from 'three';
import { GroundPrintUtil } from './GroundPrintUtil';
import { HourDialUtil } from './HourDialUtil';
import { ReadoutUtil } from './ReadoutUtil';
import { SymbologyUtil } from './SymbologyUtil';

const INSTANTS = [Date.UTC(2026, 11, 30, 17, 0), Date.UTC(2026, 5, 21, 3, 20), Date.UTC(2026, 10, 3, 12, 0)];

describe('HourDialUtil', () => {

    it('gives the solar time of the readout at any longitude', () => {
        INSTANTS.forEach(instant => [-170, -60, 0, 11.5, 125].forEach(lon => {
            const difference = HourDialUtil.toHour(lon, instant) - ReadoutUtil.toSolarTime(instant, lon, 0);
            // hours apart, around midnight too, half a minute at most
            expect(Math.abs((difference + 36) % 24 - 12)).toBeLessThan(0.01);
        }));
    });

    it('turns the texture so the meridian of a place meets its hour', () => {
        const texture = new Texture();
        texture.center.set(0.5, 0.5);
        INSTANTS.forEach(instant => {
            texture.rotation = HourDialUtil.toRotation(instant);
            texture.updateMatrix();
            // a point of the mesh, 1000 km from the pole, as shares of the print
            [[600, -800], [-1000, 0], [0, 1000]].forEach(([x, y]) => {
                const [lon, lat] = HourDialUtil.toPlace(undefined, x, y);
                expect(lat).toBeCloseTo(81.007, 2);
                const uv = texture.transformUv(new Vector2(0.5 + x / 4000, 0.5 + y / 4000));
                // what is drawn there: its direction counterclockwise from straight down (transformUv flips v, as a canvas has its first row on top)
                const direction = Math.atan2(uv.x - 0.5, uv.y - 0.5) * 180 / Math.PI;
                const difference = direction - HourDialUtil.toDirection(HourDialUtil.toHour(lon, instant));
                expect(Math.abs((difference + 900) % 360 - 180)).toBeLessThan(0.01);
            });
        });
    });

    it('lies around the pole, as wide as its diameter', () => {
        const { nx, ny, places } = GroundPrintUtil.toGrid(HourDialUtil, { lon: 0, lat: 90, km: 3000 });
        expect(places).toHaveLength((nx + 1) * (ny + 1));
        // the middle of its lower edge, on the prime meridian, a little beyond the ring (1500 km from the pole)
        const [lon, lat] = places[nx / 2];
        expect(lon).toBeCloseTo(0, 6);
        expect(lat).toBeCloseTo(90 - 1530 / 111.195, 1);
    });

    it('is hidden where a symbology was stored before there was a dial, in the color of its scale bar', () => {
        expect(SymbologyUtil.sanitize({ scaleBar: { color: 0x1b2246 } }).hourDial).toEqual({ ...HourDialUtil.DEFAULT_LOOK, color: 0x1b2246 });
        expect(SymbologyUtil.sanitize({ hourDial: { shown: true, color: 1, opacity: 2, km: 17 } }).hourDial).toEqual({ shown: true, color: 1, opacity: 1, km: 2000 });
    });

});

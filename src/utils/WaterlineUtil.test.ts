import { PngUtil } from './PngUtil';
import { WaterlineUtil } from './WaterlineUtil';

describe('WaterlineUtil', () => {

    it('has lines farther apart and fainter the farther out, all within the distances of the image', () => {
        const { LINES_KM } = WaterlineUtil;
        const gaps = LINES_KM.map((km, i) => km - (LINES_KM[i - 1] ?? 0));
        expect(gaps.slice(1).every((gap, i) => gap > gaps[i])).toBe(true);
        expect(LINES_KM[LINES_KM.length - 1]).toBeLessThan(WaterlineUtil.TO_KM);
        const opacities = LINES_KM.map((_, i) => WaterlineUtil.toLineOpacity(i));
        expect(opacities[0]).toBe(1);
        expect(opacities.slice(1).every((opacity, i) => opacity < opacities[i])).toBe(true);
    });

    it('takes the borders between countries for land, not the coasts', () => {
        // two countries side by side, their border and their coasts half covered, across the edge of the image too
        const row = [255, 192, 255, 128, 0, 0, 128, 255];
        const land = Uint8Array.from([...row, ...row, ...row]);
        const closed = [255, 255, 255, 128, 0, 0, 128, 255];
        expect([...WaterlineUtil.closeBorders(land, 8, 3)]).toEqual([...closed, ...closed, ...closed]);
    });

    it('reads the distance to the coast from the image', async () => {
        const fs = 'node:fs';
        const { readFileSync } = await import(/* @vite-ignore */ fs);
        const { width, height, data } = await PngUtil.decodeGray(new Uint8Array(readFileSync(`public/${WaterlineUtil.PATH}`)).buffer);
        const at = (lon: number, lat: number) => {
            const sample = data[Math.floor((90 - lat) / 180 * height) * width + Math.floor((lon + 180) / 360 * width)] / 65535;
            return WaterlineUtil.FROM_KM + sample * (WaterlineUtil.TO_KM - WaterlineUtil.FROM_KM);
        };
        // far inland and far out both ends of the scale
        expect(at(20, 5)).toBeCloseTo(WaterlineUtil.FROM_KM, 0);
        expect(at(-140, 40)).toBeCloseTo(WaterlineUtil.TO_KM, 0);
        // off the straight coast of chile at 25° S (70.48° W), 200 km west
        expect(Math.abs(at(-70.48 - 200 / (111.19 * Math.cos(25 * Math.PI / 180)), -25) - 200)).toBeLessThan(15);
        // it runs on across the antimeridian, north of Wrangel Island
        expect(Math.abs(at(179.95, 72.5) - at(-179.95, 72.5))).toBeLessThan(5);
        // a small island (Saint Helena, 120 km²) has none
        expect(at(-5.7, -15.95)).toBeCloseTo(WaterlineUtil.TO_KM, 0);
    });

});

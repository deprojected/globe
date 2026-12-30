import { ElevationUtil } from './ElevationUtil';
import { GeoUtil } from './GeoUtil';
import { PngUtil } from './PngUtil';

/**
 * read a file of the project, node:fs is imported untyped, since the project has no node types (as in PngUtil.test)
 */
const readProjectFile = async (path: string): Promise<ArrayBuffer> => {
    const fs: { readFileSync: (path: string) => Uint8Array<ArrayBuffer> } = await import(/* @vite-ignore */ ['node', 'fs'].join(':'));
    const file = fs.readFileSync(path);
    return file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
};

describe('ElevationUtil.toMeters', () => {

    it('has sea level in the middle of the samples and one scale above and below it', () => {
        expect(Math.abs(ElevationUtil.toMeters(36340))).toBeLessThan(1);
        const up = ElevationUtil.toMeters(46340);
        const down = ElevationUtil.toMeters(26340);
        // linear: as far up as down from the middle
        expect(up + down).toBeCloseTo(2 * ElevationUtil.toMeters(36340), 6);
        expect(up).toBeGreaterThan(2150);
        expect(up).toBeLessThan(2250);
    });

    it('spans from deep sea to high mountains', () => {
        expect(ElevationUtil.toMeters(0)).toBeLessThan(-7900);
        expect(ElevationUtil.toMeters(65535)).toBeGreaterThan(6300);
    });

});

describe('ElevationUtil.toSample', () => {

    // 4 x 2 pixels, each 90° by 90°: the west half 0, the east half 1000 in the north, all 500 in the south
    const image = { width: 4, height: 2, data: new Uint16Array([0, 0, 1000, 1000, 500, 500, 500, 500]) };

    it('takes the pixel a place lies in, at its center', () => {
        expect(ElevationUtil.toSample(image, -135, 45)).toBe(0);
        expect(ElevationUtil.toSample(image, 135, 45)).toBe(1000);
        expect(ElevationUtil.toSample(image, 45, -45)).toBe(500);
    });

    it('interpolates between the centers and holds the edges', () => {
        expect(ElevationUtil.toSample(image, 0, 45)).toBeCloseTo(500, 9);
        expect(ElevationUtil.toSample(image, 180, 90)).toBe(1000);
        expect(ElevationUtil.toSample(image, -180, -90)).toBe(500);
    });

});

describe('ElevationUtil with the elevation image of the app', () => {

    // broad, flat places of known elevation, as the scale was fitted on (see ElevationUtil), within 60 m
    const PLACES: [string, number, number, number][] = [
        ['Lake Titicaca', -15.8, -69.4, 3812],
        ['Lake Victoria', -1.0, 33.0, 1135],
        ['Lake Superior', 47.7, -87.5, 183],
        ['Dome A', -80.37, 77.35, 4093],
        ['Black Sea abyssal plain', 43.0, 34.0, -2200],
        ['Hatteras abyssal plain', 31.0, -70.0, -5400],
    ];

    it('gives the elevation of known places', async () => {
        const image = await PngUtil.decodeGray(await readProjectFile('public/images/elev_merge.png'));
        expect([image.width, image.height]).toEqual([5400, 2700]);
        PLACES.forEach(([name, lat, lon, meters]) => {
            const elevation = ElevationUtil.toElevation(image, lon, lat);
            expect(Math.abs(elevation - meters), `${name}: ${elevation.toFixed(0)} m, known ${meters} m`).toBeLessThan(60);
        });
    }, 30000);

    it('converts the relief to its exaggeration and back', () => {
        expect(ElevationUtil.toExaggeration(0)).toBe(0);
        expect(ElevationUtil.toExaggeration(1)).toBe(15.5);
        expect(ElevationUtil.toExaggeration(0.15)).toBe(2.3);
        expect(ElevationUtil.toReliefHeight(0)).toBe(0);
        expect(ElevationUtil.toReliefHeight(15.5)).toBe(1);
        for (let tenths = 0; tenths <= 155; tenths++) {
            expect(ElevationUtil.toExaggeration(ElevationUtil.toReliefHeight(tenths / 10))).toBe(tenths / 10);
        }
        // to scale, a mountain of 6371 m is a thousandth of the radius high
        const value = GeoUtil.TERRAIN_SEA_LEVEL_VALUE + 6371 / ElevationUtil.METERS_PER_VALUE;
        expect(GeoUtil.toTerrainHeight(value, ElevationUtil.toReliefHeight(1)) - GeoUtil.toTerrainHeight(GeoUtil.TERRAIN_SEA_LEVEL_VALUE)).toBeCloseTo(0.001, 9);
    });

});

describe('ElevationUtil.toHighest', () => {

    it('keeps the highest ground of a cell, rows from the south, the sea at 0', () => {
        // 4 x 2 pixels into 2 x 2 cells: sea and a peak in the north west, sea in the north east, plains in the south
        const image = { width: 4, height: 2, data: new Uint16Array([0, 65535, 0, 36340, 41000, 40000, 36340, 40000]) };
        const highest = ElevationUtil.toHighest(image, 2, 2);
        const toMeters = (index: number) => highest[index] * ElevationUtil.HIGHEST_STEP_M;
        // rounded up, by less than a step
        [[0, 41000], [1, 40000], [2, 65535]].forEach(([index, sample]) => {
            expect(toMeters(index)).toBeGreaterThanOrEqual(ElevationUtil.toMeters(sample));
            expect(toMeters(index)).toBeLessThan(ElevationUtil.toMeters(sample) + ElevationUtil.HIGHEST_STEP_M);
        });
        expect(highest[3]).toBe(0);
    });

});

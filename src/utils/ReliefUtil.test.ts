import { describe, expect, it } from 'vitest';
import { IGrayImage } from './PngUtil';
import { ReliefUtil } from './ReliefUtil';

const WIDTH = 360;
const HEIGHT = 180;

const imageOf = (height: (x: number, y: number) => number): IGrayImage => {
    const data = new Uint16Array(WIDTH * HEIGHT);
    for (let y = 0; y < HEIGHT; y++) {
        for (let x = 0; x < WIDTH; x++) {
            data[y * WIDTH + x] = height(x, y);
        }
    }
    return { width: WIDTH, height: HEIGHT, data };
};

/**
 * the decoded normal at image column x and image row y (top row first), the texture stores rows bottom up
 */
const normalAt = (normals: Uint8Array, x: number, y: number) => {
    const o = ((HEIGHT - 1 - y) * WIDTH + x) * 4;
    return [normals[o], normals[o + 1], normals[o + 2]].map(c => c / 255 * 2 - 1);
};

describe('ReliefUtil.toNormals', () => {

    it('points straight out on flat terrain', () => {
        const [nx, ny, nz] = normalAt(ReliefUtil.toNormals(imageOf(() => 30000), 0.035), 100, 90);
        expect(nx).toBeCloseTo(0, 2);
        expect(ny).toBeCloseTo(0, 2);
        expect(nz).toBeCloseTo(1, 2);
    });

    it('leans toward -u where the terrain rises toward +u (east)', () => {
        const normals = ReliefUtil.toNormals(imageOf((x, y) => 30000 + (x - 180) * 100), 3.5);
        const [nx, ny, nz] = normalAt(normals, 180, 90);
        expect(nx).toBeLessThan(-0.05);
        expect(ny).toBeCloseTo(0, 2);
        expect(nz).toBeGreaterThan(0);
        // the slope at the equator is rise / run, with rise 100 / 65535 * 3.5 and run 2 pi / 360 per pixel
        const slope = 100 / 65535 * 3.5 / (2 * Math.PI / WIDTH);
        expect(nx).toBeCloseTo(-slope / Math.sqrt(1 + slope * slope), 2);
    });

    it('leans toward -v where the terrain rises toward +v (north, the top rows)', () => {
        const normals = ReliefUtil.toNormals(imageOf((x, y) => 40000 - y * 100), 3.5);
        const [nx, ny] = normalAt(normals, 100, 90);
        expect(nx).toBeCloseTo(0, 2);
        expect(ny).toBeLessThan(-0.05);
    });

    it('wraps east-west at the image edge', () => {
        // a step between the last and the first column is a slope at both edge columns
        const normals = ReliefUtil.toNormals(imageOf(x => (x === 0 ? 30000 : 20000)), 0.035);
        expect(normalAt(normals, WIDTH - 1, 90)[0]).toBeLessThan(-0.05);
        expect(normalAt(normals, 1, 90)[0]).toBeGreaterThan(0.05);
    });

});

describe('ReliefUtil.toFitted', () => {

    const ramp = (width: number, height: number) => ({ width, height, data: Uint16Array.from({ length: width * height }, (_, i) => (i % width) * 10) });

    it('keeps an image that fits', () => {
        const image = ramp(8, 4);
        expect(ReliefUtil.toFitted(image, 8)).toBe(image);
    });

    it('scales down to the limit, keeping the aspect', () => {
        const fitted = ReliefUtil.toFitted(ramp(5400, 2700), 4096);
        expect(fitted.width).toBe(4096);
        expect(fitted.height).toBe(2048);
        expect(fitted.data.length).toBe(4096 * 2048);
    });

    it('averages the source pixels of each target pixel', () => {
        const fitted = ReliefUtil.toFitted(ramp(8, 4), 4); // 2 x 2 source pixels each
        expect(fitted.width).toBe(4);
        expect(fitted.height).toBe(2);
        expect(Array.from(fitted.data.slice(0, 4))).toEqual([5, 25, 45, 65]);
    });

    it('builds a normal map texture within the limit', () => {
        const texture = ReliefUtil.toNormalMap(ramp(16, 8), 0.035, 8);
        expect(texture.image.width).toBe(8);
        expect(texture.image.height).toBe(4);
    });

});

import { PaperUtil } from './PaperUtil';

describe('PaperUtil', () => {

    const noise = PaperUtil.toNoise();
    const size = Math.cbrt(noise.length);

    it('makes the same noise every time, as light as dark on average', () => {
        expect(size).toBe(64);
        expect(PaperUtil.toNoise()).toEqual(noise);
        expect(noise.reduce((sum, value) => sum + value, 0) / noise.length).toBeCloseTo(127.5, 0);
        expect(noise.filter(value => value === 0 || value === 255).length / noise.length).toBeLessThan(0.01);
    });

    it('repeats without a seam, in each direction', () => {
        const at = (x: number, y: number, z: number) => noise[(z * size + y) * size + x];
        const toStep = (from: (i: number, j: number) => number, to: (i: number, j: number) => number) => {
            let sum = 0;
            for (let i = 0; i < size; i++) {
                for (let j = 0; j < size; j++) {
                    sum += Math.abs(from(i, j) - to(i, j));
                }
            }
            return sum / size ** 2;
        };
        // across the edge no more than between two pixels inside, by the same place in the cells
        const middle = size / 2;
        expect(toStep((i, j) => at(size - 1, i, j), (i, j) => at(0, i, j))).toBeLessThan(1.3 * toStep((i, j) => at(middle - 1, i, j), (i, j) => at(middle, i, j)));
        expect(toStep((i, j) => at(i, size - 1, j), (i, j) => at(i, 0, j))).toBeLessThan(1.3 * toStep((i, j) => at(i, middle - 1, j), (i, j) => at(i, middle, j)));
        expect(toStep((i, j) => at(i, j, size - 1), (i, j) => at(i, j, 0))).toBeLessThan(1.3 * toStep((i, j) => at(i, j, middle - 1), (i, j) => at(i, j, middle)));
    });

});

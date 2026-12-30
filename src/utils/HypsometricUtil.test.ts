import { HypsometricUtil } from './HypsometricUtil';

/**
 * the 16 bit sample of an elevation, the inverse of ElevationUtil.toMeters
 */
const toSample = (meters: number) => Math.round(meters * 4.5493 + 36340.2);

describe('HypsometricUtil', () => {

    it('places every elevation in its class', () => {
        const { CLASSES } = HypsometricUtil;
        CLASSES.forEach(({ from }, index) => expect(HypsometricUtil.toPosition(from)).toBeCloseTo(index, 9));
        expect(Math.floor(HypsometricUtil.toPosition(150))).toBe(HypsometricUtil.SEA_LEVEL_CLASS);
        expect(Math.floor(HypsometricUtil.toPosition(-150))).toBe(HypsometricUtil.SEA_LEVEL_CLASS - 1);
        expect(HypsometricUtil.toPosition(100)).toBeCloseTo(HypsometricUtil.SEA_LEVEL_CLASS + 0.5, 9);
        // what is beyond the scale stays at its ends
        expect(HypsometricUtil.toPosition(-11000)).toBe(0);
        expect(HypsometricUtil.toPosition(8849)).toBe(CLASSES.length);
    });

    it('puts class and water into the texture, the south first', () => {
        const image = { width: 2, height: 2, data: Uint16Array.from([1500, -3000, 50, -20].map(toSample)) };
        const texels = HypsometricUtil.toTexels(image, Uint8Array.from([0, 255, 0, 255]));
        const classes = [0, 2, 4, 6].map(i => Math.floor(texels[i] / 255 * HypsometricUtil.CLASSES.length));
        expect(classes.map(i => HypsometricUtil.CLASSES[i].from)).toEqual([0, -200, 1000, -4000]);
        expect([1, 3, 5, 7].map(i => texels[i])).toEqual([0, 255, 0, 255]);
    });

});

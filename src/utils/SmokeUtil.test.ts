import { MountainUtil } from './MountainUtil';
import { SmokeUtil } from './SmokeUtil';

describe('SmokeUtil', () => {

    it('has room in the drawing of each smoking volcano', () => {
        const width = MountainUtil.TEXTURE_WIDTH / 4;
        MountainUtil.CRATERS.forEach(([x, y]) => {
            expect(x - SmokeUtil.REACH.west).toBeGreaterThan(0);
            expect(x + SmokeUtil.REACH.east).toBeLessThan(width);
            expect(y - SmokeUtil.REACH.up).toBeGreaterThan(0);
        });
    });

    it('writes all its numbers as glsl floats', () => {
        expect(`${SmokeUtil.FRAGMENT_PARS}${SmokeUtil.FRAGMENT_MAIN}`).not.toMatch(/NaN|undefined|Infinity/);
    });

});

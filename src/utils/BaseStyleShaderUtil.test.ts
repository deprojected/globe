import { BaseStyleShaderUtil } from './BaseStyleShaderUtil';

describe('BaseStyleShaderUtil', () => {

    it('tells how dark the washed base is', () => {
        // no wash or a white one: not dark
        expect(BaseStyleShaderUtil.toDarkness(0, 0x000000)).toBeCloseTo(0);
        expect(BaseStyleShaderUtil.toDarkness(0.9, 0xffffff)).toBeCloseTo(0);
        // black at full wash: fully dark
        expect(BaseStyleShaderUtil.toDarkness(1, 0x000000)).toBeCloseTo(1);
        // darker colors and more wash are darker
        const slate = BaseStyleShaderUtil.toDarkness(0.9, 0x1c2430);
        expect(BaseStyleShaderUtil.toDarkness(0.9, 0xf2e6c8)).toBeLessThan(0.1);
        expect(slate).toBeGreaterThan(0.7);
        expect(BaseStyleShaderUtil.toDarkness(0.5, 0x1c2430)).toBeLessThan(slate);
    });

});

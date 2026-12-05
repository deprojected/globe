import { describe, expect, it } from 'vitest';
import { ViewStorageUtil } from './ViewStorageUtil';

describe('ViewStorageUtil.sanitize', () => {

    const valid = { degS: 120, position: [1, 2, 3], target: [0, 0, 0] };

    it('keeps a valid view', () => {
        expect(ViewStorageUtil.sanitize(valid)).toEqual(valid);
    });

    it('clamps the curvature to 0..180', () => {
        expect(ViewStorageUtil.sanitize({ ...valid, degS: 200 })?.degS).toBe(180);
        expect(ViewStorageUtil.sanitize({ ...valid, degS: -5 })?.degS).toBe(0);
    });

    it.each([
        ['nothing', null],
        ['a missing curvature', { position: [1, 2, 3], target: [0, 0, 0] }],
        ['a short vector', { ...valid, position: [1, 2] }],
        ['a non finite value', { ...valid, target: [0, Number.NaN, 0] }],
        ['a camera on its target', { ...valid, position: [0, 0, 0] }],
    ])('drops %s', (_name, value) => {
        expect(ViewStorageUtil.sanitize(value)).toBeUndefined();
    });

});

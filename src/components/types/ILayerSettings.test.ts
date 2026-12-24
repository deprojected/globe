import { DEFAULT_LAYER_SETTINGS, FOV_MAX, FOV_MIN, sanitizeLayerSetting } from './ILayerSettings';

describe('sanitizeLayerSetting', () => {

    it('keeps the field of view within its range in degrees, not 0..1 as the amounts', () => {
        expect(sanitizeLayerSetting('fov', 60)).toBe(60);
        expect(sanitizeLayerSetting('fov', 1)).toBe(FOV_MIN);
        expect(sanitizeLayerSetting('fov', 500)).toBe(FOV_MAX);
        expect(sanitizeLayerSetting('fov', 'wide')).toBeUndefined();
        expect(sanitizeLayerSetting('fov', Number.NaN)).toBeUndefined();
        expect(DEFAULT_LAYER_SETTINGS.fov).toBeGreaterThanOrEqual(FOV_MIN);
        expect(DEFAULT_LAYER_SETTINGS.fov).toBeLessThanOrEqual(FOV_MAX);
    });

    it('still clamps the amounts to 0..1', () => {
        expect(sanitizeLayerSetting('wash', 40)).toBe(1);
        expect(sanitizeLayerSetting('wash', -1)).toBe(0);
    });

});

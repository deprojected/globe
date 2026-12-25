import { DeviceUtil } from './DeviceUtil';

describe('DeviceUtil', () => {

    it('takes the smaller texture on touch devices, never more than the gpu takes', () => {
        expect(DeviceUtil.toTextureSize(4096, 2048, 16384, false)).toBe(4096);
        expect(DeviceUtil.toTextureSize(4096, 2048, 16384, true)).toBe(2048);
        expect(DeviceUtil.toTextureSize(4096, 2048, 2048, false)).toBe(2048);
        expect(DeviceUtil.toTextureSize(4096, 2048, 1024, true)).toBe(1024);
    });

    it('is no touch device without a window', () => {
        expect(DeviceUtil.isTouch()).toBe(false);
    });

});

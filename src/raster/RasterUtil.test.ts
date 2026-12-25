import { RasterLoader } from './RasterLoader';
import { RasterUtil } from './RasterUtil';

describe('RasterUtil', () => {

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('loads a raster once, also for those asking while it loads', async () => {
        const load = vi.spyOn(RasterLoader.prototype, 'load').mockImplementation(async () => ({ width: 1, height: 1, samples: new Uint8Array([128]) }));
        const all = await Promise.all([RasterUtil.getRasterData('a'), RasterUtil.getRasterData('a'), RasterUtil.getRasterData('a')]);
        expect(await RasterUtil.getRasterData('a')).toBe(all[0]);
        expect(all[2]).toBe(all[0]);
        expect(load).toHaveBeenCalledTimes(1);
    });

    it('tries a failed load again', async () => {
        const load = vi.spyOn(RasterLoader.prototype, 'load').mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ width: 1, height: 1, samples: new Uint8Array([128]) });
        await expect(RasterUtil.getRasterData('b')).rejects.toThrow('offline');
        expect((await RasterUtil.getRasterData('b')).width).toBe(1);
        expect(load).toHaveBeenCalledTimes(2);
    });

    it('interpolates between the pixels, scaled to 0..1', () => {
        const raster = { width: 2, height: 2, samples: new Uint8Array([0, 255, 51, 102]) };
        expect(RasterUtil.getRasterValue(raster, 1, 0)).toBe(1);
        expect(RasterUtil.getRasterValue(raster, 0, 1)).toBeCloseTo(0.2, 12);
        expect(RasterUtil.getRasterValue(raster, 0.5, 0)).toBeCloseTo(0.5, 12);
        expect(RasterUtil.getRasterValue(raster, 0.5, 0.5)).toBeCloseTo(0.4, 12);
    });

});

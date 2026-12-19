import { RasterLoader } from './RasterLoader';
import { RasterUtil } from './RasterUtil';

describe('RasterUtil', () => {

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('loads a raster once, also for those asking while it loads', async () => {
        const load = vi.spyOn(RasterLoader.prototype, 'load').mockImplementation(async () => ({ width: 1, height: 1, values: [0.5] }));
        const all = await Promise.all([RasterUtil.getRasterData('a'), RasterUtil.getRasterData('a'), RasterUtil.getRasterData('a')]);
        expect(await RasterUtil.getRasterData('a')).toBe(all[0]);
        expect(all[2]).toBe(all[0]);
        expect(load).toHaveBeenCalledTimes(1);
    });

    it('tries a failed load again', async () => {
        const load = vi.spyOn(RasterLoader.prototype, 'load').mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ width: 1, height: 1, values: [0.5] });
        await expect(RasterUtil.getRasterData('b')).rejects.toThrow('offline');
        expect((await RasterUtil.getRasterData('b')).width).toBe(1);
        expect(load).toHaveBeenCalledTimes(2);
    });

});

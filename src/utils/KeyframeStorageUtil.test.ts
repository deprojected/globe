import { FOV_MAX } from '../components/types/ILayerSettings';
import { KeyframeStorageUtil } from './KeyframeStorageUtil';

describe('KeyframeStorageUtil', () => {

    const stored = { id: 'a', instant: 0, degS: 180, position: [0, 0, 5], target: [0, 0, 0], framesToNext: 30, mode: 'smooth' };

    it('gives keys stored before the field of view was part of them 40°, the angle they were taken with', () => {
        expect(KeyframeStorageUtil.sanitize([stored])[0].fov).toBe(40);
    });

    it('keeps the field of view of a key, within its range', () => {
        expect(KeyframeStorageUtil.sanitize([{ ...stored, fov: 65 }])[0].fov).toBe(65);
        expect(KeyframeStorageUtil.sanitize([{ ...stored, fov: 400 }])[0].fov).toBe(FOV_MAX);
        expect(KeyframeStorageUtil.sanitize([{ ...stored, fov: 'wide' }])[0].fov).toBe(40);
    });

});

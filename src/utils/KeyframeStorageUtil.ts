import { DEFAULT_LAYER_SETTINGS, FOV_MAX, FOV_MIN } from "../components/types/ILayerSettings";
import { IKeyframe, TVec3 } from "./IKeyframe";
import { KeyframeUtil } from "./KeyframeUtil";
import { ObjectUtil } from "./ObjectUtil";

const STORAGE_KEY = 'globe.keyframes.v1';

const isVec3 = (value: unknown): value is TVec3 => Array.isArray(value) && value.length === 3 && value.every(v => typeof v === 'number' && Number.isFinite(v));

/**
 * persistence of keyframes in local storage, and validation of keyframes from storage or an imported file
 *
 * @author deprojected
 * @since 14.12.2026
 */
export class KeyframeStorageUtil {

    /**
     * frames from a key to the next one, for new keys and for stored keys without a valid count
     */
    static readonly DEFAULT_FRAMES = 120;

    /**
     * validate keys from storage or an imported file, invalid entries are dropped
     */
    static sanitize(value: unknown): IKeyframe[] {
        if (!Array.isArray(value)) {
            return [];
        }
        return value.filter(k => k && Number.isFinite(k.instant) && Number.isFinite(k.degS) && isVec3(k.position) && isVec3(k.target)).map(k => ({
            id: typeof k.id === 'string' ? k.id : ObjectUtil.createId(),
            instant: k.instant,
            degS: Math.max(KeyframeUtil.DEG_S_MIN, Math.min(KeyframeUtil.DEG_S_MAX, k.degS)),
            // keys stored before the field of view was part of them were taken at 40°
            fov: Number.isFinite(k.fov) ? Math.max(FOV_MIN, Math.min(FOV_MAX, k.fov)) : DEFAULT_LAYER_SETTINGS.fov,
            position: k.position,
            target: k.target,
            framesToNext: Math.max(1, Math.round(Number(k.framesToNext) || KeyframeStorageUtil.DEFAULT_FRAMES)),
            mode: k.mode === 'stop' ? 'stop' : 'smooth',
            flight: typeof k.flight === 'string' ? k.flight : undefined,
            pathDate: Number.isFinite(k.pathDate) ? k.pathDate : undefined,
            // keys stored before great circles and eclipses could be followed name it flightId
            pathId: typeof k.pathId === 'string' ? k.pathId : typeof k.flightId === 'string' ? k.flightId : undefined,
        }));
    }

    /**
     * the keys stored in local storage, invalid entries are dropped
     */
    static load(): IKeyframe[] {
        try {
            return KeyframeStorageUtil.sanitize(JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '[]'));
        } catch {
            return [];
        }
    }

    /**
     * throws if the keys can not be stored (i.e. the storage quota is exceeded)
     */
    static save(keys: IKeyframe[]): void {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(keys));
    }

}

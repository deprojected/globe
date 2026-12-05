import { TVec3 } from "./IKeyframe";

const STORAGE_KEY = 'globe.view.v1';

/**
 * the last view: curvature and camera (origin and target, which hold azimuth, polar and distance)
 */
export interface IStoredView {
    degS: number;
    position: TVec3;
    target: TVec3;
}

const isVec3 = (value: unknown): value is TVec3 => Array.isArray(value) && value.length === 3 && value.every(v => typeof v === 'number' && Number.isFinite(v));

/**
 * persistence of the last view in local storage, so a reload shows the same view
 *
 * @author deprojected
 * @since 05.12.2026
 */
export class ViewStorageUtil {

    /**
     * validate a stored view, undefined if it is not usable
     */
    static sanitize(value: any): IStoredView | undefined {
        if (!value || typeof value.degS !== 'number' || !Number.isFinite(value.degS) || !isVec3(value.position) || !isVec3(value.target)) {
            return undefined;
        }
        // a camera on its target has no direction
        const [px, py, pz] = value.position;
        const [tx, ty, tz] = value.target;
        if (Math.hypot(px - tx, py - ty, pz - tz) < 1e-6) {
            return undefined;
        }
        return {
            degS: Math.min(180, Math.max(0, value.degS)),
            position: [px, py, pz],
            target: [tx, ty, tz],
        };
    }

    static load(): IStoredView | undefined {
        try {
            return ViewStorageUtil.sanitize(JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? 'null'));
        } catch {
            return undefined;
        }
    }

    static save(view: IStoredView): void {
        try {
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify(view));
        } catch {
            // storage unavailable or full, the default view shows after reload
        }
    }

}

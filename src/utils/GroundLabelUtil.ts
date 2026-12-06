import { IGroundLabel } from "../components/types/IGroundLabel";
import { ObjectUtil } from "./ObjectUtil";

const STORAGE_KEY = 'globe.groundLabels.v1';

const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/**
 * validate a stored label, undefined if it is not usable
 */
const sanitizeLabel = (value: any): IGroundLabel | undefined => {
    if (!value || typeof value.text !== 'string' || !isFiniteNumber(value.lon) || !isFiniteNumber(value.lat)) {
        return undefined;
    }
    return {
        id: typeof value.id === 'string' ? value.id : ObjectUtil.createId(),
        text: value.text,
        lon: Math.max(-180, Math.min(180, value.lon)),
        lat: Math.max(-90, Math.min(90, value.lat)),
        visible: typeof value.visible === 'boolean' ? value.visible : true,
        length: isFiniteNumber(value.length) ? Math.max(0, value.length) : GroundLabelUtil.DEFAULT_LENGTH,
    };
};

/**
 * creation, formatting and persistence of labels on the ground
 *
 * @author deprojected
 * @since 06.12.2026
 */
export class GroundLabelUtil {

    static readonly DEFAULT_LENGTH = 50;
    /**
     * color of the leader line and the dot
     */
    static readonly COLOR = 0xe6e6e6;
    /**
     * height of the anchor, the same as the country borders (about sea level)
     */
    static readonly OFF_H = -0.018;

    /**
     * i.e. "48.21°N 16.37°E"
     */
    static formatCoordinates(lon: number, lat: number): string {
        const latText = `${Math.abs(lat).toFixed(2)}°${lat >= 0 ? 'N' : 'S'}`;
        const lonText = `${Math.abs(lon).toFixed(2)}°${lon >= 0 ? 'E' : 'W'}`;
        return `${latText} ${lonText}`;
    }

    /**
     * a new label at the given position, its text are the coordinates until edited
     */
    static create(lon: number, lat: number): IGroundLabel {
        return {
            id: ObjectUtil.createId(),
            text: GroundLabelUtil.formatCoordinates(lon, lat),
            lon,
            lat,
            visible: true,
            length: GroundLabelUtil.DEFAULT_LENGTH,
        };
    }

    /**
     * stored labels, invalid entries are dropped
     */
    static load(): IGroundLabel[] {
        try {
            const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '[]');
            return Array.isArray(stored) ? stored.map(sanitizeLabel).filter((l): l is IGroundLabel => l !== undefined) : [];
        } catch {
            return [];
        }
    }

    /**
     * @returns false if the labels could not be stored (i.e. the storage quota is exceeded)
     */
    static save(labels: IGroundLabel[]): boolean {
        try {
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify(labels));
            return true;
        } catch (error) {
            console.warn('failed to store labels', error);
            return false;
        }
    }

}

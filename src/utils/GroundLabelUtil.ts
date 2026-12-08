import { IGroundLabel } from "../components/types/IGroundLabel";
import { Vector3 } from "three";
import { IRasterData } from "../raster/IRasterData";
import { GeoUtil } from "./GeoUtil";
import { ObjectUtil } from "./ObjectUtil";
import { TerrainUtil } from "./TerrainUtil";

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
     * lift of the anchor over the raster value, the same as the country borders: OFF_H + value * TERRAIN_DISPLACEMENT_SCALE (like the layers' lines and points)
     */
    static readonly OFF_H = -0.018;
    /**
     * the elevation raster the layers' points and lines are placed on
     */
    static readonly ELEVATION_PATH = 'images/elev_merge.jpg';
    /**
     * steps along a ray through the height of the relief, before the step that enters the surface is refined
     */
    static readonly MARCH_STEPS = 256;

    /**
     * height of the anchor at a position: on the visible surface, the terrain on land and sea level on the water, lifted like the borders
     * without elevation data (not loaded yet) at sea level
     */
    static toOffH(lon: number, lat: number, rasterData?: IRasterData): number {
        const value = rasterData ? Math.max(TerrainUtil.toSurfaceValue(lon, lat, rasterData), GeoUtil.TERRAIN_SEA_LEVEL_VALUE) : GeoUtil.TERRAIN_SEA_LEVEL_VALUE;
        return GroundLabelUtil.OFF_H + value * GeoUtil.TERRAIN_DISPLACEMENT_SCALE;
    }

    /**
     * geographic position where a ray first meets the visible surface (see toOffH), undefined if it misses the globe
     * the ray is followed in steps from where it enters the height of the highest terrain to where it reaches sea level, the first step that ends below the surface is then halved down
     */
    static intersectSurface(origin: Vector3, direction: Vector3, degS: number, rasterData?: IRasterData): { lon: number, lat: number } | undefined {
        const seaOffH = GroundLabelUtil.toOffH(0, 0);
        if (!rasterData) {
            return GeoUtil.intersectSphereCap(origin, direction, degS, seaOffH);
        }
        const sphereCapGeo = GeoUtil.toSphereCapGeo(degS, 0);
        const { radius } = sphereCapGeo;
        const topOffH = GroundLabelUtil.OFF_H + GeoUtil.TERRAIN_DISPLACEMENT_SCALE;
        const d = direction.clone().normalize();
        const oc = origin.clone().sub(new Vector3(0, sphereCapGeo.center, 0));

        // ray parameters where the ray enters and leaves a sphere of the given height, undefined if it misses
        const toSpan = (offH: number): [number, number] | undefined => {
            const r = radius + offH;
            const b = oc.dot(d);
            const c = oc.lengthSq() - r * r;
            const discriminant = b * b - c;
            if (discriminant < 0) {
                return undefined;
            }
            const root = Math.sqrt(discriminant);
            return [-b - root, -b + root];
        };
        const top = toSpan(topOffH);
        if (!top || top[1] <= 0) {
            return undefined;
        }
        const sea = toSpan(seaOffH);
        const tA = Math.max(0, top[0]);
        // the ray ends at sea level, or where it leaves the relief again when passing over the horizon
        const tB = sea && sea[0] > 0 ? sea[0] : top[1];

        const p = new Vector3();
        // height of the ray over the surface at t (negative below it), with the position
        const sample = (t: number) => {
            p.copy(oc).addScaledVector(d, t);
            const length = p.length();
            const degLatS = Math.asin(Math.max(-1, Math.min(1, p.y / length))) * GeoUtil.RAD_TO_GRAD;
            const rawLat = (degLatS - 90) * 180 / sphereCapGeo.degS + 90;
            const lat = Math.min(90, Math.max(-90, rawLat));
            const degLon = Math.atan2(p.x, p.z) * GeoUtil.RAD_TO_GRAD + 90;
            const lon = ((degLon + 360) % 360 + 360) % 360 - 180;
            // the part of the sphere beyond the cap is not drawn, the ray passes it
            const above = rawLat < -90 - 1e-6 ? Number.POSITIVE_INFINITY : length - radius - GroundLabelUtil.toOffH(lon, lat, rasterData);
            return { above, lon, lat };
        };

        let tPrev = tA;
        for (let i = 1; i <= GroundLabelUtil.MARCH_STEPS; i++) {
            const t = tA + (tB - tA) * i / GroundLabelUtil.MARCH_STEPS;
            if (sample(t).above <= 0) {
                let lo = tPrev;
                let hi = t;
                for (let j = 0; j < 16; j++) {
                    const mid = (lo + hi) / 2;
                    if (sample(mid).above > 0) {
                        lo = mid;
                    } else {
                        hi = mid;
                    }
                }
                const { lon, lat } = sample(hi);
                return { lon, lat };
            }
            tPrev = t;
        }
        // passing over the horizon without touching the ground
        return sea && sea[0] > 0 ? GeoUtil.intersectSphereCap(origin, direction, degS, seaOffH) : undefined;
    }

    /**
     * i.e. "48.21°N 16.37°E"
     */
    static formatCoordinates(lon: number, lat: number): string {
        const latText = `${Math.abs(lat).toFixed(2)}°${lat >= 0 ? 'N' : 'S'}`;
        const lonText = `${Math.abs(lon).toFixed(2)}°${lon >= 0 ? 'E' : 'W'}`;
        return `${latText} ${lonText}`;
    }

    /**
     * a new label at the given position, its text the name of the feature there (see LabelPickUtil), or else the coordinates until edited
     */
    static create(lon: number, lat: number, text?: string): IGroundLabel {
        return {
            id: ObjectUtil.createId(),
            text: text ?? GroundLabelUtil.formatCoordinates(lon, lat),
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

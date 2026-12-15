import { useEffect, useState } from "react";
import { AssetUtil } from "./AssetUtil";
import { FlightUtil } from "./FlightUtil";
import { GeoUtil } from "./GeoUtil";

/**
 * the wind fetched by "npm run fetch:wind" (see scripts/fetch-wind.js), public/wind/index.json
 */
export interface IWindIndex {
    source: string;
    /**
     * pressure level in hPa
     */
    level: number;
    /**
     * size of each image: lon -180..180 (exclusive) from the left, lat 90..-90 (inclusive) from the top
     */
    width: number;
    height: number;
    /**
     * red holds the eastward wind in m/s plus this, green the northward wind
     */
    offset: number;
    steps: IWindStep[];
}

export interface IWindStep {
    /**
     * ISO 8601, UTC
     */
    time: string;
    file: string;
}

/**
 * the two steps around an instant and how far between them it is
 */
export interface IWindSpan {
    a: IWindStep;
    b: IWindStep;
    /**
     * 0 at a, 1 at b
     */
    mix: number;
}

const INDEX_PATH = 'wind/index.json';

let indexPromise: Promise<IWindIndex | undefined> | undefined;

/**
 * wind particles moving over the ground, from the wind at one pressure level, where it was fetched locally (it is not part of the live version)
 *
 * @author deprojected
 * @since 15.12.2026
 */
export class WindUtil {

    /**
     * the longest gap between two steps the wind is interpolated across, and how far beyond the first and last step it is still shown (held), in milliseconds
     */
    static readonly MAX_GAP_MS = 6 * 3600000;

    /**
     * elevation in meters of the highest raster value (1), taken as the highest peak
     */
    static readonly TERRAIN_TOP_M = 8849;

    /**
     * the height of the shell the particles move on, at the altitude of the level in the standard atmosphere
     * on the terrain's scale (see GeoUtil.toTerrainHeight), so it keeps above the mountains as the relief grows: at full relief 250 hPa lies about 0.0182 above sea level, the highest peak about 0.0155
     * never lower than on the scale of the flight routes (see FlightUtil.ROUTE_OFF_H, KmlComponent), which holds while the relief is low
     */
    static toOffH(level: number, reliefHeight = 1): number {
        const altitude = WindUtil.toAltitude(level);
        const onTerrain = altitude / WindUtil.TERRAIN_TOP_M * (GeoUtil.toTerrainHeight(1, reliefHeight) - GeoUtil.toTerrainHeight(GeoUtil.TERRAIN_SEA_LEVEL_VALUE, reliefHeight));
        const onRoutes = FlightUtil.ROUTE_OFF_H + altitude * 0.000001;
        return Math.max(onTerrain, onRoutes);
    }

    /**
     * altitude in meters of a pressure level (hPa) in the standard atmosphere (troposphere, valid up to ~226 hPa, a little above that)
     */
    static toAltitude(level: number): number {
        return 44330.8 * (1 - Math.pow(level / 1013.25, 0.190263));
    }

    /**
     * the steps around the instant, undefined if there are none close enough (see MAX_GAP_MS)
     * before the first and after the last step that step is held, so is the earlier one across a gap that is too long
     */
    static toSpan(index: IWindIndex | undefined, instant: number): IWindSpan | undefined {
        const steps = index?.steps ?? [];
        if (steps.length === 0) {
            return undefined;
        }
        const times = steps.map(s => Date.parse(s.time));
        const after = times.findIndex(t => t > instant);
        if (after === 0) {
            return times[0] - instant <= WindUtil.MAX_GAP_MS ? { a: steps[0], b: steps[0], mix: 0 } : undefined;
        }
        const before = after < 0 ? steps.length - 1 : after - 1;
        if (after < 0 || times[after] - times[before] > WindUtil.MAX_GAP_MS) {
            return instant - times[before] <= WindUtil.MAX_GAP_MS ? { a: steps[before], b: steps[before], mix: 0 } : undefined;
        }
        return { a: steps[before], b: steps[after], mix: (instant - times[before]) / (times[after] - times[before]) };
    }

    /**
     * how far an instant is from time a to time b, 0..1 (clamped), 0 where they are the same
     */
    static toMix(instant: number, timeA: number, timeB: number): number {
        return timeB > timeA ? Math.max(0, Math.min(1, (instant - timeA) / (timeB - timeA))) : 0;
    }

    /**
     * random numbers 0..1 from a seed (mulberry32), the same seed gives the same numbers, so a still of the wind is the same each time its instant is shown
     */
    static createRandom(seed: number): () => number {
        let state = Math.floor(seed) >>> 0;
        return () => {
            state = (state + 0x6d2b79f5) >>> 0;
            let t = state;
            t = Math.imul(t ^ (t >>> 15), t | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    /**
     * the color of the particles: dark on a bright base (washed out towards a light color, i.e. the atlas style), white on a dark one or on the color image
     */
    static toTrailColor(wash: number, washColor: number): number {
        const luma = (0.2126 * ((washColor >> 16) & 0xff) + 0.7152 * ((washColor >> 8) & 0xff) + 0.0722 * (washColor & 0xff)) / 255;
        return wash * luma > 0.5 ? 0x1a2247 : 0xffffff;
    }

    /**
     * the index, loaded once, undefined if there is none (no wind fetched)
     */
    static loadIndex(): Promise<IWindIndex | undefined> {
        indexPromise ??= fetch(AssetUtil.url(INDEX_PATH))
            .then(response => response.ok ? response.json() : undefined)
            .then(index => Array.isArray(index?.steps) && index.steps.length > 0 ? index as IWindIndex : undefined)
            .catch(() => undefined);
        return indexPromise;
    }

    static toUrl(step: IWindStep): string {
        return AssetUtil.url(`wind/${step.file}`);
    }

}

/**
 * the wind index once loaded, undefined while loading or if there is none
 */
export const useWindIndex = (): IWindIndex | undefined => {
    const [index, setIndex] = useState<IWindIndex>();
    useEffect(() => {
        let cancelled = false;
        WindUtil.loadIndex().then(i => !cancelled && setIndex(i));
        return () => {
            cancelled = true;
        };
    }, []);
    return index;
};

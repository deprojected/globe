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
    /**
     * blue holds the composite reflectivity in dBZ times this (see StormComponent), missing in an index from before the reflectivity was fetched
     */
    refcScale?: number;
    steps: IWindStep[];
}

export interface IWindStep {
    /**
     * ISO 8601, UTC
     */
    time: string;
    file: string;
    /**
     * the image holds the reflectivity (blue), images fetched before have blue 0
     */
    refc?: boolean;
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

/**
 * a run of steps without a gap longer than WindUtil.MAX_GAP_MS, i.e. what one call of the fetch script brought
 */
export interface IWindRange {
    /**
     * the time of the first step, identifies the range in the panel
     */
    key: string;
    /**
     * first and last step, epoch milliseconds
     */
    start: number;
    end: number;
    /**
     * the number of steps
     */
    steps: number;
}

/**
 * how the particles of a range look and move
 */
export interface IWindStyle {
    /**
     * 0..1
     */
    opacity: number;
    /**
     * how far the particles move per step, 1 as by default (see WindComponent), larger gives longer trails
     */
    advance: number;
    /**
     * the number of particles, a multiple of WindUtil.PARTICLE_ROW
     */
    particles: number;
    /**
     * the color of the particles (0xrrggbb), dark or white by the base where not set (see WindUtil.toTrailColor)
     */
    color?: number;
}

/**
 * the styles of the ranges, by the time of a step inside the range (the first step when stored)
 * a range that grows by a later fetch keeps its style as long as the step stored for it is still inside
 */
export type TWindStyles = Record<string, Partial<IWindStyle>>;

const INDEX_PATH = 'wind/index.json';
const STORAGE_KEY = 'globe.wind.v1';

const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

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
     * the particles are kept in a texture this many wide (one texel each), their number grows by whole rows
     */
    static readonly PARTICLE_ROW = 256;
    static readonly PARTICLES_MIN = 4096;
    static readonly PARTICLES_MAX = 131072;
    static readonly ADVANCE_MIN = 0.1;
    static readonly ADVANCE_MAX = 4;

    /**
     * degrees per second a particle moves per m/s of wind in a still (see WindComponent), a jet of 50 m/s crosses 12.5° per second
     */
    static readonly PARTICLE_SPEED = 0.25;

    /**
     * simulated seconds per second of video at which the particles of a still move as fast as the wind (about 7.7 hours per second)
     */
    static readonly REAL_RATE = WindUtil.PARTICLE_SPEED * 111195;

    /**
     * how far the flow in a video goes from the speed of a still towards the real speed, on a log scale: 0 as a still, 1 the real speed, 0.5 halfway
     */
    static readonly TIME_EXPONENT = 0.5;

    /**
     * the slowest the particles' time runs, also where the instant stands still (the trails fade in 8 bit, see WindComponent)
     */
    static readonly TIME_SCALE_MIN = 0.05;

    /**
     * how fast the particles' own time runs in a video (motion, fading and life alike, so the trails look as in a still), by the simulated seconds per second of video
     * halfway on a log scale between the still's speed and the real speed of the wind: faster than the wind, slower than a still, never faster than a still
     * i.e. a flight of 10 hours in 30 seconds (1200 simulated seconds per second) flows at about a fifth of the still's speed, about 5 times the wind's
     */
    static toTimeScale(rate: number): number {
        const scale = Math.pow(Math.max(0, rate) / WindUtil.REAL_RATE, WindUtil.TIME_EXPONENT);
        return Number.isFinite(scale) ? Math.max(WindUtil.TIME_SCALE_MIN, Math.min(1, scale)) : 1;
    }

    static readonly DEFAULT_STYLE: IWindStyle = { opacity: 1, advance: 1, particles: 49152 };

    /**
     * the runs of steps, see IWindRange
     */
    static toRanges(index: IWindIndex | undefined): IWindRange[] {
        const ranges: IWindRange[] = [];
        for (const step of index?.steps ?? []) {
            const time = Date.parse(step.time);
            const last = ranges[ranges.length - 1];
            if (last && time - last.end <= WindUtil.MAX_GAP_MS) {
                last.end = time;
                last.steps++;
            } else {
                ranges.push({ key: step.time, start: time, end: time, steps: 1 });
            }
        }
        return ranges;
    }

    /**
     * the range shown at an instant (see toSpan, which holds the ends of a range for MAX_GAP_MS), undefined if none is
     */
    static toRangeAt(ranges: IWindRange[], instant: number): IWindRange | undefined {
        return ranges.find(r => instant >= r.start - WindUtil.MAX_GAP_MS && instant <= r.end + WindUtil.MAX_GAP_MS);
    }

    /**
     * the key the style of a range is stored with: its own, or of a stored one that lies inside it (the range grew by a later fetch)
     */
    static toStyleKey(range: IWindRange, styles: TWindStyles): string {
        return Object.keys(styles).find(key => {
            const time = Date.parse(key);
            return time >= range.start && time <= range.end;
        }) ?? range.key;
    }

    /**
     * the style of a range, defaults where not set
     */
    static toStyle(range: IWindRange | undefined, styles: TWindStyles): IWindStyle {
        return { ...WindUtil.DEFAULT_STYLE, ...(range ? styles[WindUtil.toStyleKey(range, styles)] : undefined) };
    }

    /**
     * a style with each value in its bounds, the particles rounded to whole rows
     */
    static toSanitizedStyle(value: any): Partial<IWindStyle> {
        const style: Partial<IWindStyle> = {};
        if (isFiniteNumber(value?.opacity)) {
            style.opacity = Math.max(0, Math.min(1, value.opacity));
        }
        if (isFiniteNumber(value?.advance)) {
            style.advance = Math.max(WindUtil.ADVANCE_MIN, Math.min(WindUtil.ADVANCE_MAX, value.advance));
        }
        if (Number.isInteger(value?.color) && value.color >= 0 && value.color <= 0xffffff) {
            style.color = value.color;
        }
        if (isFiniteNumber(value?.particles)) {
            const rows = Math.round(value.particles / WindUtil.PARTICLE_ROW);
            style.particles = Math.max(WindUtil.PARTICLES_MIN, Math.min(WindUtil.PARTICLES_MAX, rows * WindUtil.PARTICLE_ROW));
        }
        return style;
    }

    static loadStyles(): TWindStyles {
        try {
            const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}');
            const styles: TWindStyles = {};
            if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
                Object.entries(stored).filter(([key]) => Number.isFinite(Date.parse(key))).forEach(([key, value]) => styles[key] = WindUtil.toSanitizedStyle(value));
            }
            return styles;
        } catch {
            return {};
        }
    }

    /**
     * false if the styles could not be stored
     */
    static saveStyles(styles: TWindStyles): boolean {
        try {
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify(styles));
            return true;
        } catch (error) {
            console.warn('failed to store wind styles', error);
            return false;
        }
    }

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
        return WindUtil.toOffHAt(WindUtil.toAltitude(level), reliefHeight);
    }

    /**
     * the height of a shell at an altitude in meters, as toOffH
     */
    static toOffHAt(altitude: number, reliefHeight = 1): number {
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
     * how much fainter the lightest particles are drawn than the darkest (see toOpacityWeight)
     */
    static readonly LIGHT_DAMPING = 0.5;

    /**
     * the share of the opacity a particle color is drawn with: light trails on a dark base look much heavier than dark ones on a bright base
     * (light spreads into the dark around it, and the trails' overlaps add up towards a glare), so they are drawn fainter by their brightness, white at half, the dark default near full
     */
    static toOpacityWeight(color: number): number {
        return 1 - WindUtil.LIGHT_DAMPING * WindUtil.toLuma(color);
    }

    /**
     * brightness of a color (0xrrggbb), 0..1
     */
    static toLuma(color: number): number {
        return (0.2126 * ((color >> 16) & 0xff) + 0.7152 * ((color >> 8) & 0xff) + 0.0722 * (color & 0xff)) / 255;
    }

    /**
     * the particles on a bright base, a deep navy, darker than the atlas style's names (0x1a2247), so the thin trails hold up against the light ground
     */
    static readonly DARK_TRAIL_COLOR = 0x0a0f2e;

    /**
     * the color of the particles: dark on a bright base (washed out towards a light color, i.e. the atlas style), white on a dark one or on the color image
     */
    static toTrailColor(wash: number, washColor: number): number {
        return wash * WindUtil.toLuma(washColor) > 0.5 ? WindUtil.DARK_TRAIL_COLOR : 0xffffff;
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

    /**
     * the credit for the wind and the storms (see IFrameInfo.credit), while either is shown at the instant, undefined otherwise
     */
    static toCredit(index: IWindIndex | undefined, instant: number, wind: boolean, storms: boolean): string | undefined {
        const shown = wind || (storms && WindUtil.hasStorms(index));
        return shown && WindUtil.toSpan(index, instant) ? WindUtil.CREDIT : undefined;
    }

    static readonly CREDIT = 'WIND NOAA GFS';

    /**
     * whether any step holds the reflectivity, the storms can be shown
     */
    static hasStorms(index: IWindIndex | undefined): boolean {
        return !!index?.refcScale && index.steps.some(step => step.refc);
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

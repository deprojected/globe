import { useEffect, useState } from "react";
import { IWindLevelLook } from "../components/types/ISymbology";
import { AssetUtil } from "./AssetUtil";
import { FlightUtil } from "./FlightUtil";
import { ElevationUtil } from "./ElevationUtil";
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
    /**
     * the folder of the index and its images, set when loaded: "wind" for the main level, "wind/<level>" for further ones (see WindUtil.loadLevels)
     */
    dir?: string;
}

/**
 * images by time in a folder of public, the wind's levels and the clouds (see CloudUtil)
 */
export interface IStepIndex {
    steps: IWindStep[];
    /**
     * the folder of the index and its images, "wind" where not set
     */
    dir?: string;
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
 * how the particles of a level look and move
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

const MAIN_DIR = 'wind';
/**
 * the further levels fetched (a list of levels in hPa), written by the fetch script
 */
const LEVELS_PATH = `${MAIN_DIR}/levels.json`;
/**
 * the ranges shown one by one, before the wind was shown by its levels alone (see WindUtil.loadLegacyShown)
 */
const RANGES_KEY = 'globe.windRanges.v1';
/**
 * the level fetched first by default, the main level (see isMain), shown unless a style hides it
 */
const MAIN_LEVEL = '250';

const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

let indexPromise: Promise<IWindIndex | undefined> | undefined;
let levelsPromise: Promise<IWindIndex[]> | undefined;

const loadIndexAt = (dir: string): Promise<IWindIndex | undefined> => fetch(AssetUtil.url(`${dir}/index.json`))
    .then(response => response.ok ? response.json() : undefined)
    .then(index => Array.isArray(index?.steps) && index.steps.length > 0 ? { ...index, dir } as IWindIndex : undefined)
    .catch(() => undefined);

/**
 * wind particles moving over the ground, from the wind at one pressure level, where it was fetched (locally, or the last 14 days on the live version, see .github/workflows/deploy.yml)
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
    static readonly ADVANCE_MAX = 10;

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
    static readonly TIME_EXPONENT = 0.75;

    /**
     * the slowest the particles' time runs, also where the instant stands still (the trails fade in 8 bit, see WindComponent)
     */
    static readonly TIME_SCALE_MIN = 0.05;

    /**
     * how fast the particles' own time runs in a video (motion, fading and life alike, so the trails look as in a still), by the simulated seconds per second of video
     * three quarters of the way on a log scale from the still's speed to the real speed of the wind (see TIME_EXPONENT): a little faster than the wind, so it keeps close to the clouds and storms, which move at its real speed (see MOVE_PARS), slower than a still, never faster than a still
     * i.e. a flight of 10 hours in 30 seconds (1200 simulated seconds per second) flows at about a tenth of the still's speed, about 2.2 times the wind's
     */
    static toTimeScale(rate: number): number {
        const scale = Math.pow(Math.max(0, rate) / WindUtil.REAL_RATE, WindUtil.TIME_EXPONENT);
        return Number.isFinite(scale) ? Math.max(WindUtil.TIME_SCALE_MIN, Math.min(1, scale)) : 1;
    }

    /**
     * the main level, i.e. the jets at 250 hPa: white, a little faint
     */
    static readonly DEFAULT_STYLE: IWindStyle = { opacity: 0.75, advance: 1, particles: 49152, color: 0xffffff };
    /**
     * further levels, i.e. the low wind at 850 hPa below the jets: grey, faint and with fewer particles, so the jets stay in front
     */
    static readonly FURTHER_STYLE: IWindStyle = { opacity: 0.25, advance: 1, particles: 32768, color: 0x878787 };

    /**
     * the wind (m/s) at which particles are fully opaque, slower ones fainter: near the ground, at the altitude of 850 hPa, and at the altitude of 250 hPa (the jets), in between by the altitude
     */
    static readonly SPEED_FULL_LOW = 17;
    static readonly SPEED_FULL_HIGH = 50;

    static toSpeedFull(level: number): number {
        const share = Math.max(0, Math.min(1, (WindUtil.toAltitude(level) - WindUtil.toAltitude(850)) / (WindUtil.toAltitude(250) - WindUtil.toAltitude(850))));
        return WindUtil.SPEED_FULL_LOW + share * (WindUtil.SPEED_FULL_HIGH - WindUtil.SPEED_FULL_LOW);
    }

    /**
     * the altitude of the top of the storms (see StormComponent), just above the highest peak and below the wind at cruising levels, levels below it are drawn before the storms
     */
    static readonly STORM_ALTITUDE = 9000;

    /**
     * whether an index is the main level's (public/wind), which holds the storms
     */
    static isMain(index: IWindIndex): boolean {
        return (index.dir ?? MAIN_DIR) === MAIN_DIR;
    }

    /**
     * the defaults of a level: the main level shown, further levels not
     */
    static toDefaultLook(index: IWindIndex): IWindLevelLook {
        return WindUtil.isMain(index) ? { ...WindUtil.DEFAULT_STYLE, shown: true } : { ...WindUtil.FURTHER_STYLE, shown: false };
    }

    /**
     * how a level looks in a style (see ISymbology.wind), the level's defaults where not set
     */
    static toLevelLook(wind: Record<string, Partial<IWindLevelLook>>, index: IWindIndex): IWindLevelLook {
        return { ...WindUtil.toDefaultLook(index), ...wind[String(index.level)] };
    }

    /**
     * a level's name, i.e. "250 hPa · 10.4 km"
     */
    static toLevelLabel(level: number): string {
        return `${level} hPa · ${(WindUtil.toAltitude(level) / 1000).toFixed(1)} km`;
    }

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
     * the ranges of every level together, as one level with all their steps (the levels are usually fetched for the same times), these are shown or not in the layers panel
     */
    static toAllRanges(levels: IWindIndex[]): IWindRange[] {
        const times = [...new Set(levels.flatMap(index => index.steps.map(step => step.time)))].sort((a, b) => Date.parse(a) - Date.parse(b));
        return WindUtil.toRanges({ source: '', level: 0, width: 0, height: 0, offset: 0, steps: times.map(time => ({ time, file: '' })) });
    }

    /**
     * whether the wind is shown at an instant: fetched for a range around the instant (see toRangeAt), its levels shown as their looks say
     */
    static isShownAt(ranges: IWindRange[], instant: number): boolean {
        return !!WindUtil.toRangeAt(ranges, instant);
    }

    /**
     * the looks of the levels with every level hidden: those a style sets and the main level, which is shown by default
     * for what was stored while the wind had a switch of its own and was off
     */
    static toHidden(wind: Record<string, Partial<IWindLevelLook>>): Record<string, Partial<IWindLevelLook>> {
        const hidden: Record<string, Partial<IWindLevelLook>> = {};
        [...new Set([MAIN_LEVEL, ...Object.keys(wind)])].forEach(level => hidden[level] = { ...wind[level], shown: false });
        return hidden;
    }

    /**
     * the looks of the levels without what only repeats the default visibility (the main level shown, the others not), to compare two of them:
     * a level hidden and shown again looks as before
     */
    static toComparable(wind: Record<string, Partial<IWindLevelLook>>): Record<string, Partial<IWindLevelLook>> {
        return Object.fromEntries(Object.entries(wind).flatMap(([level, { shown, ...look }]) => {
            const comparable = shown === undefined || shown === (level === MAIN_LEVEL) ? look : { ...look, shown };
            return Object.keys(comparable).length > 0 ? [[level, comparable]] : [];
        }));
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

    /**
     * the looks of the levels as stored in a style, those with a key that is no level left out
     */
    static toSanitizedWind(stored: unknown): Record<string, Partial<IWindLevelLook>> {
        const wind: Record<string, Partial<IWindLevelLook>> = {};
        if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
            Object.entries(stored).filter(([level]) => Number.isFinite(Number(level)) && Number(level) > 0).forEach(([level, value]: [string, any]) => {
                wind[level] = { ...WindUtil.toSanitizedStyle(value), ...(typeof value?.shown === 'boolean' ? { shown: value.shown } : {}) };
            });
        }
        return wind;
    }

    /**
     * whether any range of the wind was shown one by one, as stored before the wind had one switch, undefined if nothing was stored so
     */
    static loadLegacyShown(): boolean | undefined {
        try {
            const text = window.localStorage.getItem(RANGES_KEY);
            if (text === null) {
                return undefined;
            }
            const stored = JSON.parse(text);
            return Array.isArray(stored) && stored.length > 0;
        } catch {
            return false;
        }
    }

    /**
     * forget the ranges shown one by one, once they have been taken over
     */
    static removeLegacyShown(): void {
        try {
            window.localStorage.removeItem(RANGES_KEY);
        } catch {
            // storage unavailable, nothing to remove
        }
    }

    /**
     * meters above sea level of the highest elevation value (1) on the scale of the elevation image (see ElevationUtil): about 6380 m, not the highest peak
     * a pixel of the image averages about 7 km, so the drawn mountains are lower than the real ones; shells at their real altitude on this scale keep the heights of weather and terrain true to each other
     */
    static readonly TERRAIN_TOP_M = (1 - GeoUtil.TERRAIN_SEA_LEVEL_VALUE) * ElevationUtil.METERS_PER_VALUE;

    /**
     * the height of the shell the particles move on, at the altitude of the level in the standard atmosphere
     * on the terrain's scale (see GeoUtil.toTerrainHeight), so it keeps above the mountains as the relief grows: at full relief 250 hPa lies about 0.0252 above sea level, the highest terrain about 0.0155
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
        const onRoutes = FlightUtil.ROUTE_OFF_H + altitude * FlightUtil.ROUTE_H_PER_M;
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
    static toSpan(index: IStepIndex | undefined, instant: number): IWindSpan | undefined {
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
        indexPromise ??= loadIndexAt(MAIN_DIR);
        return indexPromise;
    }

    /**
     * the indexes of every level fetched, loaded once: the main level first (public/wind), then the further ones (public/wind/<level>, listed in levels.json) from the highest down
     */
    static loadLevels(): Promise<IWindIndex[]> {
        levelsPromise ??= Promise.all([
            WindUtil.loadIndex(),
            fetch(AssetUtil.url(LEVELS_PATH))
                .then(response => response.ok ? response.json() : [])
                .then(levels => Array.isArray(levels) ? levels.filter(level => Number.isFinite(level) && level > 0) as number[] : [])
                .catch(() => [] as number[])
                .then(levels => Promise.all([...new Set(levels)].sort((a, b) => a - b).map(level => loadIndexAt(`${MAIN_DIR}/${level}`)))),
        ]).then(([main, further]) => [main, ...further].filter((index): index is IWindIndex => !!index));
        return levelsPromise;
    }

    /**
     * the credit for the wind and the storms (see IFrameInfo.credit), while either is shown at the instant, undefined otherwise
     * @param shownLevels the levels of the wind shown (none while the range of the instant is not)
     * @param storms whether the storms are shown, they come with the main level
     */
    static toCredit(shownLevels: IWindIndex[], main: IWindIndex | undefined, instant: number, storms: boolean): string | undefined {
        const wind = shownLevels.some(index => WindUtil.toSpan(index, instant));
        const stormy = storms && WindUtil.hasStorms(main) && !!WindUtil.toSpan(main, instant);
        return wind || stormy ? WindUtil.CREDIT : undefined;
    }

    static readonly CREDIT = 'WIND NOAA GFS';
    /**
     * the credit for other data from GFS, i.e. the clouds without the wind (see CloudUtil)
     */
    static readonly GFS_CREDIT = 'NOAA GFS';

    /**
     * whether any step holds the reflectivity, the storms can be shown
     */
    static hasStorms(index: IWindIndex | undefined): boolean {
        return !!index?.refcScale && index.steps.some(step => step.refc);
    }

    static toUrl(index: IStepIndex, step: IWindStep): string {
        return AssetUtil.url(`${index.dir ?? MAIN_DIR}/${step.file}`);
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

/**
 * the indexes of every level fetched once loaded (see WindUtil.loadLevels), empty while loading or if there are none
 */
export const useWindLevels = (): IWindIndex[] => {
    const [levels, setLevels] = useState<IWindIndex[]>([]);
    useEffect(() => {
        let cancelled = false;
        WindUtil.loadLevels().then(l => !cancelled && setLevels(l));
        return () => {
            cancelled = true;
        };
    }, []);
    return levels;
};

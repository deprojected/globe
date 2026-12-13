import { withLabelSymbol } from "./LabelSymbolUtil";
import { withRouteSymbol } from "./RouteSymbolUtil";
import { Body, GeoVector, NextGlobalSolarEclipse, NextLunarEclipse, RotateVector, Rotation_EQJ_EQD, SearchGlobalSolarEclipse, SearchLunarEclipse, SiderealTime } from 'astronomy-engine';
import { IEclipseItem } from '../components/types/IEclipseItem';
import { ITrack } from '../components/types/IFlightTrack';
import { FlightUtil } from './FlightUtil';
import { TLonLat } from './GreatCircleUtil';
import { ObjectUtil } from './ObjectUtil';

/**
 * a solar or lunar eclipse at its peak
 */
export interface IEclipse {
    body: 'solar' | 'lunar';
    /**
     * penumbral (lunar only), partial, annular (solar only) or total
     */
    kind: string;
    /**
     * time of the greatest eclipse in epoch milliseconds
     */
    peak: number;
    /**
     * where the eclipse is greatest (solar eclipses that are annular or total), degrees
     */
    lat?: number;
    lon?: number;
}

const STORAGE_KEY = 'globe.eclipses.v1';
const DAY_MS = 24 * 3600000;
/**
 * step of the track of a lunar eclipse
 */
const LUNAR_TRACK_STEP_MS = 2 * 60000;

const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/**
 * validate a stored eclipse, undefined if it is not usable
 */
const sanitizeItem = (value: any): IEclipseItem | undefined => {
    if (!value || (value.body !== 'solar' && value.body !== 'lunar') || typeof value.kind !== 'string' || !isFiniteNumber(value.peak)) {
        return undefined;
    }
    const label = value.label ?? {};
    return {
        id: typeof value.id === 'string' ? value.id : ObjectUtil.createId(),
        body: value.body,
        kind: value.kind,
        peak: value.peak,
        visible: typeof value.visible === 'boolean' ? value.visible : true,
        label: {
            visible: typeof label.visible === 'boolean' ? label.visible : FlightUtil.DEFAULT_LABEL.visible,
            position: isFiniteNumber(label.position) ? Math.max(0, Math.min(100, label.position)) : FlightUtil.DEFAULT_LABEL.position,
            length: isFiniteNumber(label.length) ? Math.max(0, label.length) : FlightUtil.DEFAULT_LABEL.length,
            ...withLabelSymbol(label.labelSymbol),
        },
        ...(isFiniteNumber(value.color) ? { color: Math.max(0, Math.min(0xffffff, Math.round(value.color))) } : {}),
        ...withRouteSymbol(value.routeSymbol),
    };
};

/**
 * eclipses from astronomy-engine, which computes the positions of the sun and the moon to within about an arcminute
 * and the eclipses added in the layers panel
 *
 * @author deprojected
 * @since 09.12.2026
 */
export class EclipseUtil {

    /**
     * every solar eclipse in a dimmed sun, every lunar eclipse in the grey of the moon's track
     */
    static readonly SOLAR_COLOR = 0xffb060;
    static readonly LUNAR_COLOR = 0xc8c8c8;

    /**
     * the color an eclipse is drawn in: its own, else that of its body
     */
    static colorOf(eclipse: Pick<IEclipse, 'body'> & { color?: number }): number {
        return eclipse.color ?? (eclipse.body === 'solar' ? EclipseUtil.SOLAR_COLOR : EclipseUtil.LUNAR_COLOR);
    }

    /**
     * the first eclipses after the given time, solar and lunar merged in order of their peak
     */
    static search(from: number, count: number): IEclipse[] {

        const solar: IEclipse[] = [];
        let solarInfo = SearchGlobalSolarEclipse(new Date(from));
        const lunar: IEclipse[] = [];
        let lunarInfo = SearchLunarEclipse(new Date(from));
        // count of each, then the earliest are taken, there are never more than a few of one kind in a row
        for (let i = 0; i < count; i++) {
            solar.push({
                body: 'solar',
                kind: solarInfo.kind,
                peak: solarInfo.peak.date.getTime(),
                lat: solarInfo.latitude,
                lon: solarInfo.longitude,
            });
            solarInfo = NextGlobalSolarEclipse(solarInfo.peak);
            lunar.push({
                body: 'lunar',
                kind: lunarInfo.kind,
                peak: lunarInfo.peak.date.getTime(),
            });
            lunarInfo = NextLunarEclipse(lunarInfo.peak);
        }
        return [...solar, ...lunar].sort((a, b) => a.peak - b.peak).slice(0, count);

    }

    /**
     * the eclipses that can be added in the layers panel peaking between from and to, in order of their peak
     * solar eclipses only where they have a path (total or annular), lunar eclipses of every kind
     */
    static list(from: number, to: number): IEclipse[] {
        const eclipses: IEclipse[] = [];
        for (let info = SearchGlobalSolarEclipse(new Date(from)); info.peak.date.getTime() < to; info = NextGlobalSolarEclipse(info.peak)) {
            if (info.kind !== 'partial') {
                eclipses.push({ body: 'solar', kind: info.kind, peak: info.peak.date.getTime(), lat: info.latitude, lon: info.longitude });
            }
        }
        for (let info = SearchLunarEclipse(new Date(from)); info.peak.date.getTime() < to; info = NextLunarEclipse(info.peak)) {
            eclipses.push({ body: 'lunar', kind: info.kind, peak: info.peak.date.getTime() });
        }
        return eclipses.sort((a, b) => a.peak - b.peak);
    }

    /**
     * i.e. "total solar"
     */
    static toLabel(eclipse: Pick<IEclipse, 'body' | 'kind'>): string {
        return `${eclipse.kind} ${eclipse.body}`;
    }

    /**
     * i.e. "total solar eclipse 2026-08-12", the text of the label and the name on rendered frames
     */
    static toTitle(eclipse: Pick<IEclipse, 'body' | 'kind' | 'peak'>): string {
        return `${EclipseUtil.toLabel(eclipse)} eclipse ${new Date(eclipse.peak).toISOString().substring(0, 10)}`;
    }

    /**
     * the start and the end of a lunar eclipse (when the moon enters and leaves the earth's half shadow)
     */
    static toLunarSpan(peak: number): { start: number, end: number } {
        const info = SearchLunarEclipse(new Date(peak - DAY_MS));
        const halfMs = info.sd_penum * 60000;
        return { start: peak - halfMs, end: peak + halfMs };
    }

    /**
     * where the moon stands overhead from the start to the end of a lunar eclipse, the eclipse is seen around this place (on the night side, where the moon is up)
     */
    static toLunarTrack(item: Pick<IEclipseItem, 'id' | 'body' | 'kind' | 'peak'>): ITrack {
        const { start, end } = EclipseUtil.toLunarSpan(item.peak);
        const coordinates: [number, number, number][] = [];
        const times: number[] = [];
        const steps = Math.max(1, Math.ceil((end - start) / LUNAR_TRACK_STEP_MS));
        for (let i = 0; i <= steps; i++) {
            const instant = start + (end - start) * i / steps;
            const [lon, lat] = EclipseUtil.toSublunarPoint(instant);
            coordinates.push([lon, lat, 0]);
            times.push(instant);
        }
        return { id: item.id, name: EclipseUtil.toTitle(item), coordinates, times, start, end };
    }

    /**
     * the place where the moon stands overhead, geocentric latitude, degrees
     */
    static toSublunarPoint(instant: number): TLonLat {
        const date = new Date(instant);
        const v = RotateVector(Rotation_EQJ_EQD(date), GeoVector(Body.Moon, date, true));
        let lon = Math.atan2(v.y, v.x) * 180 / Math.PI - SiderealTime(date) * 15;
        lon = ((lon % 360) + 540) % 360 - 180;
        return [lon, Math.atan2(v.z, Math.hypot(v.x, v.y)) * 180 / Math.PI];
    }

    /**
     * a new eclipse for the layers panel
     */
    static createItem(eclipse: IEclipse): IEclipseItem {
        return {
            id: ObjectUtil.createId(),
            body: eclipse.body,
            kind: eclipse.kind,
            peak: eclipse.peak,
            visible: true,
            label: { ...FlightUtil.DEFAULT_LABEL, visible: eclipse.body === 'solar' },
            // yellow like the first flight and great circle, eclipses stored without a color keep that of their body
            color: FlightUtil.COLORS[0],
        };
    }

    static load(): IEclipseItem[] {
        try {
            const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '[]');
            return Array.isArray(stored) ? stored.map(sanitizeItem).filter((item): item is IEclipseItem => item !== undefined) : [];
        } catch {
            return [];
        }
    }

    /**
     * false if the eclipses could not be stored
     */
    static save(items: IEclipseItem[]): boolean {
        try {
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
            return true;
        } catch (error) {
            console.warn('failed to store eclipses', error);
            return false;
        }
    }

}

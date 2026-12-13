import { LabelSymbolUtil } from "./LabelSymbolUtil";
import { withRouteSymbol } from "./RouteSymbolUtil";
import { IFlightLabel, IFlightTrack } from "../components/types/IFlightTrack";
import { NotificationUtil } from "./NotificationUtil";

const STORAGE_KEY = 'globe.flights.v1';

const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/**
 * validate stored label settings, invalid fields are dropped (and fall back to the defaults)
 */
const sanitizeLabel = (value: any): Partial<IFlightLabel> | undefined => {
    if (!value || typeof value !== 'object') {
        return undefined;
    }
    const label: Partial<IFlightLabel> = {};
    if (typeof value.visible === 'boolean') {
        label.visible = value.visible;
    }
    if (isFiniteNumber(value.position)) {
        label.position = Math.max(0, Math.min(100, value.position));
    }
    if (isFiniteNumber(value.length)) {
        label.length = Math.max(0, value.length);
    }
    const labelSymbol = LabelSymbolUtil.sanitizeOverride(value.labelSymbol);
    if (labelSymbol) {
        label.labelSymbol = labelSymbol;
    }
    return label;
};

/**
 * validate a stored flight, undefined if it is not usable
 * start and end are derived from the times again, so they can not disagree with the track
 */
const sanitizeFlight = (value: any): IFlightTrack | undefined => {
    if (!value || typeof value.id !== 'string' || typeof value.name !== 'string' || !Array.isArray(value.coordinates) || !Array.isArray(value.times)) {
        return undefined;
    }
    const { coordinates, times } = value;
    if (coordinates.length !== times.length || times.length < 2) {
        return undefined;
    }
    const validCoordinates = coordinates.every((c: unknown) => Array.isArray(c) && c.length === 3 && c.every(isFiniteNumber));
    const validTimes = times.every((t: unknown, i: number) => isFiniteNumber(t) && (i === 0 || t >= times[i - 1]));
    if (!validCoordinates || !validTimes) {
        return undefined;
    }
    return {
        id: value.id,
        fileName: typeof value.fileName === 'string' ? value.fileName : value.name,
        name: value.name,
        route: typeof value.route === 'string' ? value.route : undefined,
        coordinates,
        times,
        start: times[0],
        end: times[times.length - 1],
        color: isFiniteNumber(value.color) ? value.color : 0xffffff,
        visible: typeof value.visible === 'boolean' ? value.visible : true,
        label: sanitizeLabel(value.label),
        ...withRouteSymbol(value.routeSymbol),
    };
};

/**
 * persistence of uploaded flights in local storage
 *
 * @author deprojected
 * @since 05.12.2026
 */
export class FlightStorageUtil {

    /**
     * stored flights, invalid entries are dropped
     */
    static load(): IFlightTrack[] {
        try {
            const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '[]');
            if (!Array.isArray(stored)) {
                return [];
            }
            const flights = stored.map(sanitizeFlight).filter((f): f is IFlightTrack => f !== undefined);
            if (flights.length < stored.length) {
                NotificationUtil.warning(`${stored.length - flights.length} saved flights could not be restored and were dropped`);
            }
            return flights;
        } catch (error) {
            NotificationUtil.warning('saved flights could not be restored', error);
            return [];
        }
    }

    /**
     * @returns false if the flights could not be stored (i.e. the storage quota is exceeded)
     */
    static save(flights: IFlightTrack[]): boolean {
        try {
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify(flights));
            return true;
        } catch (error) {
            console.warn('failed to store flights', error);
            return false;
        }
    }

}

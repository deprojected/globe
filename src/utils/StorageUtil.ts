/**
 * all settings and data of the app in local storage start with this prefix (i.e. globe.flights.v1)
 */
const PREFIX = 'globe.';

/**
 * access to everything the app keeps in local storage as a whole
 *
 * @author deprojected
 * @since 05.12.2026
 */
export class StorageUtil {

    /**
     * remove all stored settings and data of the app (layers, keyframes, flights, geojson layers, dismissed hints), other sites' data is untouched
     * @returns the number of removed entries
     */
    static clearAll(): number {
        try {
            const keys: string[] = [];
            for (let i = 0; i < window.localStorage.length; i++) {
                const key = window.localStorage.key(i);
                if (key?.startsWith(PREFIX)) {
                    keys.push(key);
                }
            }
            keys.forEach(key => window.localStorage.removeItem(key));
            return keys.length;
        } catch {
            return 0;
        }
    }

}

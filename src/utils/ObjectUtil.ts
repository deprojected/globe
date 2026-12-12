/**
 * utility type to centralize logic used in multiple places
 *
 * @author deprojected
 * @since 09.01.2022
 */
export class ObjectUtil {

    /**
     * create a unique 6-digit id
     * @returns
     */
    /**
     * a new object with the given keys of an object only
     */
    static pick<T extends object, K extends keyof T>(value: T, keys: readonly K[]): Pick<T, K> {
        const picked = {} as Pick<T, K>;
        keys.forEach(key => picked[key] = value[key]);
        return picked;
    }

    static createId(): string {
        return Math.round(Math.random() * 10000000000).toString(16).substring(0, 8);
    }

}
import { useEffect, useState } from "react";

/**
 * a list of content kept in local storage: loaded once, saved on every change
 * @param load reads the stored list (sanitized)
 * @param save writes the list, false if it could not be stored (i.e. storage full), shown as a hint in the content tab
 * @returns the list, its setter and whether the list is stored
 *
 * @author deprojected
 * @since 24.12.2026
 */
export const useStoredList = <T>(load: () => T[], save: (items: T[]) => boolean) => {
    const [items, setItems] = useState<T[]>(load);
    const [stored, setStored] = useState<boolean>(true);
    useEffect(() => {
        setStored(save(items));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [items]);
    return [items, setItems, stored] as const;
};

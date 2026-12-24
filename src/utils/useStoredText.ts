import { useEffect, useState } from "react";
import { UiStorageUtil } from "./UiStorageUtil";

/**
 * a text kept in local storage under the given key, written on every change
 *
 * @author deprojected
 * @since 24.12.2026
 */
export const useStoredText = (key: string) => {
    const [text, setText] = useState<string>(() => UiStorageUtil.loadText(key));
    useEffect(() => UiStorageUtil.storeText(key, text), [key, text]);
    return [text, setText] as const;
};

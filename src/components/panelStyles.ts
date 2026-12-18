import { KeyboardEvent } from "react";

/**
 * styles shared by the panel and the cards outside it (loading, notifications, scene error), so they look alike and change together
 * the panel's tabs are built from PaneUi
 *
 * @author deprojected
 * @since 09.12.2026
 */

/**
 * highlight color: checkboxes, sliders, active buttons, hints
 */
export const ACCENT = '#e6c84a';
/**
 * color of warnings inside a panel, i.e. full browser storage
 */
export const WARNING_COLOR = '#e6744a';

/**
 * blur a field on enter, so its value is applied (the fields apply on blur)
 */
export const blurOnEnter = (e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (e.key === 'Enter') {
        e.currentTarget.blur();
    }
};

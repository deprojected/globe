import { KeyboardEvent } from "react";

/**
 * styles shared by the panel and the boxes outside it (loading, notifications, scene error, the help's key caps), so they look alike and change together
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
 * a small button of the boxes outside the panel (i.e. "reload" of the scene error)
 */
export const BUTTON_STYLE: React.CSSProperties = {
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    border: '1px solid rgba(255, 255, 255, 0.2)',
    borderRadius: '2px',
    color: '#e6e6e6',
    fontFamily: 'inherit',
    fontSize: '11px',
    padding: '1px 6px',
    colorScheme: 'dark',
    height: '20px',
    boxSizing: 'border-box',
    cursor: 'pointer',
};

/**
 * the ✕ of a notification, one fixed size whatever the glyph
 */
export const ICON_BUTTON_STYLE: React.CSSProperties = {
    ...BUTTON_STYLE,
    width: '22px',
    padding: 0,
    flexShrink: 0,
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
};

/**
 * blur a field on enter, so its value is applied (the fields apply on blur)
 */
export const blurOnEnter = (e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (e.key === 'Enter') {
        e.currentTarget.blur();
    }
};

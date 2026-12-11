import { FONT_FAMILY } from "../utils/FontUtil";

/**
 * styles shared by the view, keyframes and layers panels, the toolbar and the dialogs (help, welcome, loading, notifications, scene error), so they look alike and change together
 * a panel spreads these and adds only what is its own (i.e. its position or the width of its row titles)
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
 * height of every input, dropdown, color swatch and button
 */
export const CONTROL_HEIGHT = '20px';
/**
 * width of number fields and of the buttons that line up with them
 */
export const FIELD_WIDTH = '72px';
/**
 * width of the ↻ and ✕ buttons and of the color swatches
 */
export const ICON_WIDTH = '22px';
/**
 * width of the "add …" buttons, so they line up across panels
 */
export const ADD_BUTTON_WIDTH = '152px';

/**
 * the frame of an open panel, without its position
 */
export const PANEL_STYLE: React.CSSProperties = {
    position: 'absolute',
    width: '360px',
    overflowY: 'auto',
    padding: '8px 10px',
    backgroundColor: 'rgba(30, 30, 28, 0.85)',
    border: '1px solid rgba(255, 255, 255, 0.15)',
    borderRadius: '4px',
    color: '#e6e6e6',
    fontFamily: FONT_FAMILY,
    fontSize: '11px',
    lineHeight: '17px',
    boxSizing: 'border-box',
};

/**
 * container of a collapsed panel (only its open button), the same frame as the toolbar, so all corners look alike
 * flex layout, so the line height of the open panels does not change the height
 */
export const COLLAPSED_PANEL_STYLE: React.CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    gap: '4px',
    width: 'auto',
    minWidth: 0,
    padding: '4px',
};

/**
 * one line of a panel, every line at least this high, so line spacing is uniform
 */
export const ROW_STYLE: React.CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    minHeight: '22px',
};

/**
 * a group of lines below a separator
 */
export const SECTION_STYLE: React.CSSProperties = {
    borderTop: '1px solid rgba(255, 255, 255, 0.15)',
    marginTop: '6px',
    paddingTop: '6px',
};

/**
 * a separated entry in a list, i.e. one flight or one layer
 */
export const ITEM_STYLE: React.CSSProperties = {
    borderTop: '1px solid rgba(255, 255, 255, 0.15)',
    marginTop: '4px',
    paddingTop: '4px',
};

export const INPUT_STYLE: React.CSSProperties = {
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    border: '1px solid rgba(255, 255, 255, 0.2)',
    borderRadius: '2px',
    color: '#e6e6e6',
    fontFamily: 'inherit',
    fontSize: '11px',
    padding: '1px 4px',
    colorScheme: 'dark',
    height: CONTROL_HEIGHT,
    boxSizing: 'border-box',
};

/**
 * an input or dropdown that takes the rest of its line
 */
export const GROW_INPUT_STYLE: React.CSSProperties = {
    ...INPUT_STYLE,
    flexGrow: 1,
    minWidth: 0,
};

export const NUMBER_INPUT_STYLE: React.CSSProperties = {
    ...INPUT_STYLE,
    width: FIELD_WIDTH,
    // next to a slider (which takes the row's full width) the field would otherwise shrink
    flexShrink: 0,
};

export const BUTTON_STYLE: React.CSSProperties = {
    ...INPUT_STYLE,
    padding: '1px 6px',
    cursor: 'pointer',
};

/**
 * a button as wide as the number fields
 */
export const FIELD_BUTTON_STYLE: React.CSSProperties = {
    ...BUTTON_STYLE,
    width: FIELD_WIDTH,
    padding: '0 4px',
    flexShrink: 0,
    whiteSpace: 'nowrap',
};

/**
 * "add key from view", "add label" and the like
 */
export const ADD_BUTTON_STYLE: React.CSSProperties = {
    ...FIELD_BUTTON_STYLE,
    width: ADD_BUTTON_WIDTH,
};

/**
 * the ↻ and ✕ buttons, one fixed size whatever the glyph
 */
export const ICON_BUTTON_STYLE: React.CSSProperties = {
    ...BUTTON_STYLE,
    width: ICON_WIDTH,
    padding: 0,
    flexShrink: 0,
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
};

export const COLOR_INPUT_STYLE: React.CSSProperties = {
    width: ICON_WIDTH,
    height: CONTROL_HEIGHT,
    padding: 0,
    boxSizing: 'border-box',
    border: '1px solid rgba(255, 255, 255, 0.3)',
    borderRadius: '2px',
    backgroundColor: 'transparent',
    cursor: 'pointer',
    flexShrink: 0,
};

export const CHECKBOX_STYLE: React.CSSProperties = {
    accentColor: ACCENT,
    margin: 0,
    cursor: 'pointer',
};

/**
 * the title at the start of a line, its width depends on the panel
 */
export const toRowTitleStyle = (width: string): React.CSSProperties => ({
    opacity: 0.6,
    width,
    flexShrink: 0,
});

/**
 * mui sliders
 */
export const SLIDER_SX = {
    color: ACCENT,
    padding: '8px 0',
    '& .MuiSlider-thumb': { width: 10, height: 10 },
};

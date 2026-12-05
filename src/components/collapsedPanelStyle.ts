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

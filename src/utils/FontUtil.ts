/**
 * the monospace font of panels, help and the information drawn onto exported frames, the first one available is used
 * - Consolas: Windows
 * - ui-monospace: the system monospace font in Safari (SF Mono on macOS and iOS)
 * - Menlo: macOS and iOS in other browsers
 * - DejaVu Sans Mono: most Linux systems
 * - monospace: anything else, i.e. Android (Droid Sans Mono / Roboto Mono)
 * Courier New is left out on purpose, iOS has it and would pick it before the generic monospace font
 *
 * @author deprojected
 * @since 05.12.2026
 */
export const FONT_FAMILY = 'Consolas, ui-monospace, Menlo, "DejaVu Sans Mono", monospace';

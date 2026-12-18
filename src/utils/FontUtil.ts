import { useEffect, useState } from "react";

/**
 * the monospace font of panels, help and dialogs, the first one available is used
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

/**
 * the proportional font of the panel's frame: tabs, titles and buttons (the values stay in FONT_FAMILY), the first one available is used
 * Inter where it is installed, else the font of the system (Segoe UI on Windows, San Francisco on macOS and iOS, Roboto on Android), nothing is loaded
 */
export const UI_FONT_FAMILY = 'Inter, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

/**
 * the technical font of everything drawn over or into the scene: the instruments, title and time of the frame info (see FrameInfoUtil), the moon's phase and the labels on the map
 * B612 Mono was made for cockpit displays (Airbus, SIL Open Font License), it is bundled with the app (@fontsource/b612-mono, imported in index.tsx), so no font service is contacted
 * the system monospace fonts stand in until it is loaded
 * its glyphs cover latin text, digits, ° and the dashes, but no arrows
 */
export const HUD_FONT_FAMILY = `"B612 Mono", ${FONT_FAMILY}`;

/**
 * the serif of the names on the ground, like on a printed globe
 * Georgia comes with Windows and macOS, Times New Roman with Windows, the generic serif stands in elsewhere (all available to canvas drawing at once, nothing to load)
 */
export const SERIF_FONT_FAMILY = 'Georgia, "Times New Roman", serif';

/**
 * the fonts a text symbol can take (the labels, the names on the ground): the serif or the font of the frame info
 */
export type TTextFont = 'serif' | 'hud';

export const TEXT_FONTS: { value: TTextFont, label: string }[] = [
    { value: 'serif', label: 'serif (Georgia)' },
    { value: 'hud', label: 'hud (B612 Mono)' },
];

export const isTextFont = (value: unknown): value is TTextFont => value === 'serif' || value === 'hud';

export const toFontFamily = (font: TTextFont): string => font === 'hud' ? HUD_FONT_FAMILY : SERIF_FONT_FAMILY;

/**
 * the styles a text symbol can take, both fonts have all four (B612 Mono bundled in each, see index.tsx)
 */
export type TFontStyle = 'plain' | 'italic' | 'bold' | 'boldItalic';

export const FONT_STYLES: { value: TFontStyle, label: string }[] = [
    { value: 'plain', label: 'plain' },
    { value: 'italic', label: 'italic' },
    { value: 'bold', label: 'bold' },
    { value: 'boldItalic', label: 'bold italic' },
];

export const isFontStyle = (value: unknown): value is TFontStyle => FONT_STYLES.some(style => style.value === value);

/**
 * the style the names on the ground start with: lines in italics (like waters on a printed globe), points and polygons plain
 */
export const toDefaultNameStyle = (kind: 'point' | 'line' | 'polygon'): TFontStyle => kind === 'line' ? 'italic' : 'plain';

export const isItalic = (style: TFontStyle): boolean => style === 'italic' || style === 'boldItalic';
export const isBold = (style: TFontStyle): boolean => style === 'bold' || style === 'boldItalic';

/**
 * the style and weight leading a css (and canvas) font, i.e. "italic bold ", empty for plain
 */
export const toFontPrefix = (style: TFontStyle): string => `${isItalic(style) ? 'italic ' : ''}${isBold(style) ? 'bold ' : ''}`;

let hudFontPromise: Promise<void> | undefined;
let hudFontLoaded = false;

/**
 * load the regular and the bold weight of the hud font and their italics (the names of lines on the ground, the styles of label text), resolves once all are available to canvas drawing (also if loading failed, the fallback fonts are used then)
 * canvas text does not wait for a font like dom text does, so everything drawing it into a canvas must be redrawn once this resolves (see useHudFont)
 */
export const loadHudFont = (): Promise<void> => {
    if (!hudFontPromise) {
        hudFontPromise = typeof document === 'undefined' || !document.fonts
            ? Promise.resolve()
            : Promise.all([
                document.fonts.load(`16px ${HUD_FONT_FAMILY}`),
                document.fonts.load(`bold 16px ${HUD_FONT_FAMILY}`),
                document.fonts.load(`italic 16px ${HUD_FONT_FAMILY}`),
                document.fonts.load(`italic bold 16px ${HUD_FONT_FAMILY}`),
            ]).then(() => undefined).catch(error => console.warn('the hud font could not be loaded, falling back to the system monospace font', error));
        hudFontPromise.then(() => {
            hudFontLoaded = true;
        });
    }
    return hudFontPromise;
};

/**
 * whether the hud font is loaded, for use as a dependency of canvas drawing: false at first, true once the font is available (see loadHudFont)
 */
export const useHudFont = (): boolean => {
    const [loaded, setLoaded] = useState<boolean>(hudFontLoaded);
    useEffect(() => {
        if (loaded) {
            return;
        }
        let active = true;
        loadHudFont().then(() => {
            if (active) {
                setLoaded(true);
            }
        });
        return () => {
            active = false;
        };
    }, [loaded]);
    return loaded;
};

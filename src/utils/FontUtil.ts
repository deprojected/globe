import { useEffect, useState } from "react";
import { SceneWorkUtil } from "./SceneWorkUtil";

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
 * the typeface of old maps and books, for the style vintage: the types bishop John Fell brought to Oxford in the 1670s, as they were printed, uneven edges included
 * IM Fell English by Igino Marini (SIL Open Font License), bundled with the app (@fontsource/im-fell-english, imported in index.tsx) and downloaded once it is used (see loadTextFont)
 * it has a roman and an italic, the browser thickens them for bold, what it has no glyph for is written in the serif
 */
export const FELL_FONT_FAMILY = `"IM Fell English", ${SERIF_FONT_FAMILY}`;

/**
 * the fonts a text symbol can take (the labels, the names on the ground, the texts printed there): the serif, the old typeface or the font of the frame info
 */
export type TTextFont = 'serif' | 'fell' | 'hud';

export const TEXT_FONTS: { value: TTextFont, label: string }[] = [
    { value: 'serif', label: 'serif (Georgia)' },
    { value: 'fell', label: 'old print (IM Fell)' },
    { value: 'hud', label: 'hud (B612 Mono)' },
];

export const isTextFont = (value: unknown): value is TTextFont => TEXT_FONTS.some(font => font.value === value);

const FONT_FAMILIES: Record<TTextFont, string> = { serif: SERIF_FONT_FAMILY, fell: FELL_FONT_FAMILY, hud: HUD_FONT_FAMILY };

export const toFontFamily = (font: TTextFont): string => FONT_FAMILIES[font];

/**
 * the styles a text symbol can take, B612 Mono is bundled in all four (see index.tsx), so are the plain and the italic IM Fell English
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

/**
 * the styles to load of the fonts that are not on the system
 */
const LOADED_STYLES: Partial<Record<TTextFont, string[]>> = {
    hud: ['', 'bold ', 'italic ', 'italic bold '],
    fell: ['', 'italic '],
};
const fontPromises: Partial<Record<TTextFont, Promise<void>>> = {};
const loadedFonts = new Set<TTextFont>(['serif']);
/**
 * the time for what waited for a font to be drawn in it, before a rendered frame may be taken
 */
const REDRAW_MS = 100;

export const isTextFontLoaded = (font: TTextFont): boolean => loadedFonts.has(font);

/**
 * load a font in all its styles, once, resolves when they are available to canvas drawing (also if loading failed, the fallback fonts are used then)
 * canvas text does not wait for a font like dom text does, so everything drawing it into a canvas must be redrawn once this resolves (see useTextFonts)
 */
export const loadTextFont = (font: TTextFont): Promise<void> => {
    const styles = LOADED_STYLES[font];
    fontPromises[font] ??= !styles || typeof document === 'undefined' || !document.fonts
        ? Promise.resolve().then(() => {
            loadedFonts.add(font);
        })
        : (() => {
            const done = SceneWorkUtil.begin();
            return Promise.all(styles.map(style => document.fonts.load(`${style}16px ${toFontFamily(font)}`)))
                .then(() => undefined)
                .catch(error => console.warn(`the font ${font} could not be loaded, falling back to a system font`, error))
                .then(() => {
                    loadedFonts.add(font);
                    setTimeout(done, REDRAW_MS);
                });
        })();
    return fontPromises[font];
};

export const loadHudFont = (): Promise<void> => loadTextFont('hud');

/**
 * whether all of the fonts are loaded, for use as a dependency of canvas drawing: false at first, true once they are available (see loadTextFont), which is only started for the fonts given
 */
export const useTextFonts = (fonts: TTextFont[]): boolean => {
    const missing = [...new Set(fonts)].filter(font => !isTextFontLoaded(font)).sort().join(',');
    const [, setLoads] = useState<number>(0);
    useEffect(() => {
        if (!missing) {
            return;
        }
        let active = true;
        Promise.all((missing.split(',') as TTextFont[]).map(loadTextFont)).then(() => {
            if (active) {
                setLoads(loads => loads + 1);
            }
        });
        return () => {
            active = false;
        };
    }, [missing]);
    return !missing;
};

export const useHudFont = (): boolean => useTextFonts(['hud']);

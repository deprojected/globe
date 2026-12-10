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
 * the technical font of everything drawn over or into the scene: the instruments, title and time of the frame info (see FrameInfoUtil), the moon's phase and the labels on the map
 * B612 Mono was made for cockpit displays (Airbus, SIL Open Font License), it is bundled with the app (@fontsource/b612-mono, imported in index.tsx), so no font service is contacted
 * the system monospace fonts stand in until it is loaded
 * its glyphs cover latin text, digits, ° and the dashes, but no arrows
 */
export const HUD_FONT_FAMILY = `"B612 Mono", ${FONT_FAMILY}`;

let hudFontPromise: Promise<void> | undefined;
let hudFontLoaded = false;

/**
 * load the regular and the bold weight of the hud font, resolves once both are available to canvas drawing (also if loading failed, the fallback fonts are used then)
 * canvas text does not wait for a font like dom text does, so everything drawing it into a canvas must be redrawn once this resolves (see useHudFont)
 */
export const loadHudFont = (): Promise<void> => {
    if (!hudFontPromise) {
        hudFontPromise = typeof document === 'undefined' || !document.fonts
            ? Promise.resolve()
            : Promise.all([
                document.fonts.load(`16px ${HUD_FONT_FAMILY}`),
                document.fonts.load(`bold 16px ${HUD_FONT_FAMILY}`),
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

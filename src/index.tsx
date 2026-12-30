import { createRoot } from 'react-dom/client'
import App from './App'
import { NotificationUtil } from './utils/NotificationUtil'
import { loadHudFont } from './utils/FontUtil'
// the technical font of the frame info, the moon's phase and the labels on the map, bundled with the app (see HUD_FONT_FAMILY)
import '@fontsource/b612-mono/400.css'
import '@fontsource/b612-mono/700.css'
import '@fontsource/b612-mono/400-italic.css'
import '@fontsource/b612-mono/700-italic.css'
// the old typeface of the style vintage, bundled too, only downloaded once something is written in it (see FELL_FONT_FAMILY)
import '@fontsource/im-fell-english/400.css'
import '@fontsource/im-fell-english/400-italic.css'

// start loading the font right away, canvas text does not wait for it
loadHudFont();

/**
 * browser messages that are harmless and not worth showing
 */
const IGNORED_ERRORS = ['ResizeObserver loop'];

// errors not handled anywhere else are shown too, instead of silently breaking a feature
window.addEventListener('error', e => {
    const message = e.error ? NotificationUtil.toMessage(e.error) : e.message;
    if (message && !IGNORED_ERRORS.some(ignored => message.includes(ignored))) {
        NotificationUtil.error(`unexpected error: ${message}`);
    }
});
window.addEventListener('unhandledrejection', e => {
    NotificationUtil.error(`unexpected error: ${NotificationUtil.toMessage(e.reason)}`);
});

createRoot(document.getElementById('root')!).render(
    <App />
)

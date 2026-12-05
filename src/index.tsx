import { createRoot } from 'react-dom/client'
import App from './App'
import { NotificationUtil } from './utils/NotificationUtil'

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

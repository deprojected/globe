import { useEffect, useState } from "react";
import { INotification, NotificationUtil, TNotificationLevel } from "../utils/NotificationUtil";
import { FONT_FAMILY } from "../utils/FontUtil";

const LEVEL_COLORS: Record<TNotificationLevel, string> = {
    info: '#e6e6e6',
    warning: '#e6c84a',
    error: '#e6744a',
};

const stackStyle: React.CSSProperties = {
    position: 'absolute',
    bottom: '12px',
    left: '50%',
    transform: 'translateX(-50%)',
    width: 'min(420px, calc(100% - 24px))',
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
    pointerEvents: 'none',
    zIndex: 25,
};
const itemStyle: React.CSSProperties = {
    display: 'flex',
    alignItems: 'flex-start',
    gap: '8px',
    padding: '6px 8px 6px 10px',
    backgroundColor: 'rgba(30, 30, 28, 0.94)',
    border: '1px solid rgba(255, 255, 255, 0.15)',
    borderRadius: '4px',
    color: '#e6e6e6',
    fontFamily: FONT_FAMILY,
    fontSize: '11px',
    lineHeight: '17px',
    boxSizing: 'border-box',
    pointerEvents: 'auto',
};
const buttonStyle: React.CSSProperties = {
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    border: '1px solid rgba(255, 255, 255, 0.2)',
    borderRadius: '2px',
    color: '#e6e6e6',
    fontFamily: 'inherit',
    fontSize: '11px',
    padding: '0 6px',
    cursor: 'pointer',
    flexShrink: 0,
};

/**
 * stack of messages raised through the NotificationUtil, bottom center
 * rendered as dom (outside the webgl canvas), so it does not appear in captured frames
 *
 * @author deprojected
 * @since 05.12.2026
 */
function NotificationComponent() {

    const [notifications, setNotifications] = useState<INotification[]>([]);
    useEffect(() => NotificationUtil.subscribe(setNotifications), []);

    if (notifications.length === 0) {
        return null;
    }

    return (
        <div style={stackStyle} role="log" aria-live="polite">
            {notifications.map(notification => (
                <div
                    key={notification.id}
                    role={notification.level === 'error' ? 'alert' : undefined}
                    style={{ ...itemStyle, borderLeft: `3px solid ${LEVEL_COLORS[notification.level]}` }}
                >
                    <span style={{ flexGrow: 1, wordBreak: 'break-word' }}>
                        <span style={{ color: LEVEL_COLORS[notification.level] }}>{notification.level}</span>
                        {' '}{notification.message}
                        {notification.count > 1 ? <span style={{ opacity: 0.6 }}> (×{notification.count})</span> : null}
                    </span>
                    <button style={buttonStyle} onClick={() => NotificationUtil.dismiss(notification.id)} title="close">✕</button>
                </div>
            ))}
        </div>
    );

}

export default NotificationComponent;

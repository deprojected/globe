import { Box, IconButton, useMediaQuery } from "@mui/material";
import { useEffect, useState } from "react";
import { INotification, NotificationUtil, TNotificationLevel } from "../utils/NotificationUtil";
import { FLOAT_CARD_SX, PANEL_BORDER, PANEL_TEXT, PANEL_TEXT_DIM, PHONE_QUERY } from "../utils/ThemeUtil";
import { ACCENT, WARNING_COLOR } from "./panelStyles";

const LEVEL_COLORS: Record<TNotificationLevel, string> = {
    info: PANEL_TEXT,
    warning: ACCENT,
    error: WARNING_COLOR,
};

/**
 * stack of messages raised through the NotificationUtil, bottom center (on a phone at the top, above the sheet)
 * rendered as dom (outside the webgl canvas), so it does not appear in captured frames
 *
 * @author deprojected
 * @since 05.12.2026
 */
function NotificationComponent() {

    const [notifications, setNotifications] = useState<INotification[]>([]);
    const phone = useMediaQuery(PHONE_QUERY);
    useEffect(() => NotificationUtil.subscribe(setNotifications), []);

    if (notifications.length === 0) {
        return null;
    }

    return (
        <Box
            role="log"
            aria-live="polite"
            sx={{
                position: 'absolute',
                ...(phone ? { top: '14px', left: '14px', right: '76px' } : { bottom: '16px', left: '50%', transform: 'translateX(-50%)', width: 'min(460px, calc(100% - 24px))' }),
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
                pointerEvents: 'none',
                zIndex: 25,
            }}
        >
            {notifications.map(notification => (
                <Box
                    key={notification.id}
                    role={notification.level === 'error' ? 'alert' : undefined}
                    sx={{
                        ...FLOAT_CARD_SX,
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        p: '6px 6px 6px 16px',
                        borderColor: notification.level === 'info' ? PANEL_BORDER : LEVEL_COLORS[notification.level],
                        pointerEvents: 'auto',
                    }}
                >
                    <Box component="span" sx={{ flex: 1, minWidth: 0, py: '6px', wordBreak: 'break-word' }}>
                        {notification.level !== 'info' ? <Box component="span" sx={{ fontWeight: 600, color: LEVEL_COLORS[notification.level] }}>{notification.level} </Box> : null}
                        {notification.message}
                        {notification.count > 1 ? <Box component="span" sx={{ color: PANEL_TEXT_DIM }}> (×{notification.count})</Box> : null}
                    </Box>
                    <IconButton aria-label="close" title="close" onClick={() => NotificationUtil.dismiss(notification.id)}>✕</IconButton>
                </Box>
            ))}
        </Box>
    );

}

export default NotificationComponent;

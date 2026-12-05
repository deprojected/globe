export type TNotificationLevel = 'info' | 'warning' | 'error';

export interface INotification {
    id: number;
    level: TNotificationLevel;
    message: string;
    /**
     * how often the same message was raised while it was shown
     */
    count: number;
}

type TNotificationListener = (notifications: INotification[]) => void;

/**
 * time until a notification hides by itself, errors stay until closed
 */
const AUTO_HIDE_MS: Record<TNotificationLevel, number | undefined> = {
    info: 4000,
    warning: 10000,
    error: undefined,
};

/**
 * at most this many notifications are shown, older ones are dropped
 */
const MAX_NOTIFICATIONS = 5;

/**
 * messages shown to the user (outside of the panels), i.e. failed imports, full storage or a lost graphics context
 * everything is also written to the console
 *
 * @author deprojected
 * @since 05.12.2026
 */
export class NotificationUtil {

    private static notifications: INotification[] = [];
    private static readonly listeners = new Set<TNotificationListener>();
    private static readonly timeouts = new Map<number, number>();
    private static nextId = 1;

    static info(message: string): void {
        console.info(message);
        NotificationUtil.add('info', message);
    }

    static warning(message: string, detail?: unknown): void {
        console.warn(message, ...(detail !== undefined ? [detail] : []));
        NotificationUtil.add('warning', message);
    }

    static error(message: string, detail?: unknown): void {
        console.error(message, ...(detail !== undefined ? [detail] : []));
        NotificationUtil.add('error', message);
    }

    static dismiss(id: number): void {
        window.clearTimeout(NotificationUtil.timeouts.get(id));
        NotificationUtil.timeouts.delete(id);
        NotificationUtil.set(NotificationUtil.notifications.filter(n => n.id !== id));
    }

    /**
     * listen to changes, returns a function removing the listener
     */
    static subscribe(listener: TNotificationListener): () => void {
        NotificationUtil.listeners.add(listener);
        listener(NotificationUtil.notifications);
        return () => {
            NotificationUtil.listeners.delete(listener);
        };
    }

    /**
     * the message of an error, or the value as text
     */
    static toMessage(error: unknown): string {
        if (error instanceof Error) {
            return error.message;
        }
        return String(error);
    }

    private static add(level: TNotificationLevel, message: string): void {

        // the same message again counts up instead of stacking (i.e. one failure per rendered frame)
        const existing = NotificationUtil.notifications.find(n => n.level === level && n.message === message);
        const id = existing?.id ?? NotificationUtil.nextId++;
        const notification: INotification = { id, level, message, count: (existing?.count ?? 0) + 1 };
        const others = NotificationUtil.notifications.filter(n => n.id !== id);
        const next = [...others, notification];
        next.slice(0, Math.max(0, next.length - MAX_NOTIFICATIONS)).forEach(n => {
            window.clearTimeout(NotificationUtil.timeouts.get(n.id));
            NotificationUtil.timeouts.delete(n.id);
        });
        NotificationUtil.set(next.slice(-MAX_NOTIFICATIONS));

        const autoHide = AUTO_HIDE_MS[level];
        if (autoHide !== undefined) {
            window.clearTimeout(NotificationUtil.timeouts.get(id));
            NotificationUtil.timeouts.set(id, window.setTimeout(() => NotificationUtil.dismiss(id), autoHide));
        }

    }

    private static set(notifications: INotification[]): void {
        NotificationUtil.notifications = notifications;
        NotificationUtil.listeners.forEach(listener => listener(notifications));
    }

}

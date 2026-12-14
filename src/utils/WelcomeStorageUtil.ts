const STORAGE_KEY = 'globe.welcome.v1';

/**
 * whether the welcome was dismissed in this browser, kept in local storage
 *
 * @author deprojected
 * @since 14.12.2026
 */
export class WelcomeStorageUtil {

    /**
     * true if the welcome was dismissed before (in this browser)
     */
    static isDismissed(): boolean {
        try {
            return window.localStorage.getItem(STORAGE_KEY) === 'dismissed';
        } catch {
            return false;
        }
    }

    static storeDismissed(): void {
        try {
            window.localStorage.setItem(STORAGE_KEY, 'dismissed');
        } catch {
            // storage unavailable (i.e. private mode), the welcome shows again on the next visit
        }
    }

}

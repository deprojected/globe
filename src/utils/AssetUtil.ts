/**
 * urls of the files in public/, prefixed with the base path the app is served from
 * locally the app runs at /, on GitHub Pages at /globe/ (see vite.config.mts), so absolute paths like /images/... would miss the files there
 *
 * @author deprojected
 * @since 05.12.2026
 */
export class AssetUtil {

    /**
     * the url of a file in public/, i.e. url('images/sun.png') => /globe/images/sun.png on GitHub Pages
     */
    static url(path: string): string {
        return `${import.meta.env.BASE_URL}${path.replace(/^\/+/, '')}`;
    }

}

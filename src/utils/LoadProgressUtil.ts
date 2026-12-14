/**
 * progress of a single tracked item, a download or a processing step
 */
export interface ILoadItem {
    id: string;
    /**
     * bytes received so far (0 for processing steps)
     */
    loaded: number;
    /**
     * expected bytes, undefined while unknown (no content-length, or a compressed response)
     */
    total?: number;
    done: boolean;
    error?: string;
}

export interface ILoadProgress {
    items: ILoadItem[];
    loaded: number;
    /**
     * known expected bytes, items of unknown size count with their received bytes
     */
    total: number;
    /**
     * true once every item is done (also when some failed)
     */
    complete: boolean;
    errors: string[];
}

type TLoadListener = (progress: ILoadProgress) => void;

/**
 * tracks the initial downloads (textures, rasters, json) and processing steps, so the user interface can show their progress
 * downloads go through fetch and a stream reader, which reports received bytes (image and xhr loaders do not)
 *
 * @author deprojected
 * @since 05.12.2026
 */
export class LoadProgressUtil {

    private static readonly items = new Map<string, ILoadItem>();
    private static readonly listeners = new Set<TLoadListener>();

    static getProgress(): ILoadProgress {
        const items = Array.from(LoadProgressUtil.items.values());
        const loaded = items.reduce((sum, item) => sum + item.loaded, 0);
        const total = items.reduce((sum, item) => sum + Math.max(item.total ?? item.loaded, item.loaded), 0);
        return {
            items,
            loaded,
            total,
            complete: items.length > 0 && items.every(item => item.done),
            errors: items.filter(item => item.error).map(item => item.error!),
        };
    }

    /**
     * listen to progress changes, returns a function removing the listener
     */
    static subscribe(listener: TLoadListener): () => void {
        LoadProgressUtil.listeners.add(listener);
        listener(LoadProgressUtil.getProgress());
        return () => {
            LoadProgressUtil.listeners.delete(listener);
        };
    }

    /**
     * start tracking a step that is not a download, i.e. building the globe from loaded images
     */
    static begin(id: string): void {
        LoadProgressUtil.set({ id, loaded: 0, total: 0, done: false });
    }

    static end(id: string, error?: string): void {
        const item = LoadProgressUtil.items.get(id);
        if (item) {
            LoadProgressUtil.set({ ...item, done: true, error });
        }
    }

    /**
     * download the given url as a blob, reporting received bytes
     */
    static async fetchBlob(url: string): Promise<Blob> {

        const existing = LoadProgressUtil.items.get(url);
        LoadProgressUtil.set({ id: url, loaded: 0, total: existing?.total, done: false });

        try {

            const response = await fetch(url);
            if (!response.ok) {
                throw new Error(`${response.status} ${response.statusText}`.trim());
            }

            // with content-encoding the length is that of the compressed body, while the reader returns decompressed bytes
            const length = Number(response.headers.get('content-length'));
            const total = length > 0 && !response.headers.get('content-encoding') ? length : undefined;
            const type = response.headers.get('content-type') ?? '';

            if (!response.body) {
                const blob = await response.blob();
                LoadProgressUtil.set({ id: url, loaded: blob.size, total: blob.size, done: true });
                return blob;
            }

            const reader = response.body.getReader();
            const chunks: Uint8Array<ArrayBuffer>[] = [];
            let loaded = 0;
            for (; ;) {
                const { done, value } = await reader.read();
                if (done) {
                    break;
                }
                chunks.push(value);
                loaded += value.length;
                LoadProgressUtil.set({ id: url, loaded, total, done: false });
            }

            LoadProgressUtil.set({ id: url, loaded, total: loaded, done: true });
            return new Blob(chunks, { type });

        } catch (e) {
            const message = `failed to load ${url}: ${e instanceof Error ? e.message : e}`;
            LoadProgressUtil.set({ id: url, loaded: 0, total: 0, done: true, error: message });
            throw new Error(message, { cause: e });
        }

    }

    /**
     * download the given url and pass a temporary object url to the given consumer, the object url is revoked once the consumer has finished
     * lets image based loaders (TextureLoader, Image) report progress
     */
    static async withObjectUrl<T>(url: string, consume: (objectUrl: string) => Promise<T>): Promise<T> {
        const objectUrl = URL.createObjectURL(await LoadProgressUtil.fetchBlob(url));
        try {
            return await consume(objectUrl);
        } finally {
            URL.revokeObjectURL(objectUrl);
        }
    }

    private static set(item: ILoadItem): void {
        LoadProgressUtil.items.set(item.id, item);
        const progress = LoadProgressUtil.getProgress();
        LoadProgressUtil.listeners.forEach(listener => listener(progress));
    }

}

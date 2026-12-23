/**
 * a decoded terrain tile: meters above sea level, row by row from the top, TILE_SIZE x TILE_SIZE
 */
export type TTileMeters = Float32Array;

/**
 * loads and decodes the tile at a url (the browser does it in the app, a stand-in in the tests)
 */
export type TTileLoader = (url: string) => Promise<TTileMeters>;

/**
 * where a place lies in the tiles of a zoom level: the tile and the position within it in pixels (0..TILE_SIZE)
 */
export interface ITilePosition {
    z: number;
    x: number;
    y: number;
    px: number;
    py: number;
}

const TILE_SIZE = 256;
/**
 * the web mercator tiles end here, closer to the poles there are none
 */
const MAX_LAT = 85.05112878;
/**
 * the terrain tiles on AWS Open Data (made by Mapzen, now Tilezen), terrarium encoding, no account needed, any site may load them (CORS *)
 * https://registry.opendata.aws/terrain-tiles/
 */
const URL_TEMPLATE = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
/**
 * zoom 12: a pixel is about 38 m at the equator (25 m in Vienna), the tiles hold their sources at about that resolution (10 to 30 m in most of the land), a tile about 100 KB
 */
const ZOOM = 12;
/**
 * zoom 10, the last zoom whose tiles hold the depth of the sea (from ETOPO1, about 1.8 km), from zoom 11 on the sea is 0 m
 */
const SEA_ZOOM = 10;
/**
 * tiles kept, about 256 KB each decoded
 */
const MAX_TILES = 64;
/**
 * a tile that failed (offline, not there) is asked for again after this long
 */
const RETRY_MS = 60000;

/**
 * a tile in the cache: loading, loaded, or failed at a time
 */
interface ICacheEntry {
    pending?: Promise<TTileMeters | undefined>;
    meters?: TTileMeters;
    failedAt?: number;
}

/**
 * the tiles asked for, the most recently used last, the oldest dropped beyond MAX_TILES
 */
export class TerrainTileCache {

    private readonly entries = new Map<string, ICacheEntry>();

    constructor(private readonly loader: TTileLoader, private readonly maxTiles = MAX_TILES, private readonly now: () => number = Date.now) {
    }

    /**
     * the tile if it is loaded, without loading it
     */
    peek(position: ITilePosition): TTileMeters | undefined {
        const key = TerrainTileUtil.toKey(position);
        const entry = this.entries.get(key);
        if (entry?.meters) {
            // used again, kept longest
            this.entries.delete(key);
            this.entries.set(key, entry);
        }
        return entry?.meters;
    }

    /**
     * the tile, loaded once (whoever asks while it loads shares that load)
     * @returns undefined if it failed, then or within RETRY_MS before
     */
    load(position: ITilePosition): Promise<TTileMeters | undefined> {
        const key = TerrainTileUtil.toKey(position);
        const entry = this.entries.get(key);
        if (entry?.meters) {
            return Promise.resolve(this.peek(position));
        }
        if (entry?.pending) {
            return entry.pending;
        }
        if (entry?.failedAt !== undefined && this.now() - entry.failedAt < RETRY_MS) {
            return Promise.resolve(undefined);
        }
        const pending = this.loader(TerrainTileUtil.toUrl(position)).then(meters => {
            this.entries.set(key, { meters });
            this.trim();
            return meters;
        }, error => {
            console.warn(`terrain tile ${key} not loaded`, error);
            this.entries.set(key, { failedAt: this.now() });
            return undefined;
        });
        this.entries.set(key, { pending });
        return pending;
    }

    get size(): number {
        return this.entries.size;
    }

    private trim(): void {
        for (const [key, entry] of this.entries) {
            if (this.entries.size <= this.maxTiles) {
                return;
            }
            // a tile still loading stays, it is used once there
            if (!entry.pending) {
                this.entries.delete(key);
            }
        }
    }

}

/**
 * decodes the image of a tile in the browser to meters, the rgb kept as it is (the tiles have no color profile, nothing is converted)
 */
const loadInBrowser: TTileLoader = async (url: string) => {
    const response = await fetch(url);
    if (!response.ok) {
        throw new Error(`${response.status} ${response.statusText}`.trim());
    }
    const bitmap = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    try {
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const context = canvas.getContext('2d', { willReadFrequently: true })!;
        context.drawImage(bitmap, 0, 0);
        return TerrainTileUtil.decodeTerrarium(context.getImageData(0, 0, bitmap.width, bitmap.height).data);
    } finally {
        bitmap.close();
    }
};

/**
 * detailed elevation for the readout: the terrain tiles on AWS Open Data, fetched one at a time for the place under the pointer (see ReadoutComponent)
 * the elevation image of the app (see ElevationUtil) averages about 7 km per pixel, the tiles hold about 25 to 40 m; they come from SRTM, GMTED, ETOPO1 (bathymetry) and national models (i.e. Austria's 10 m)
 * a request tells AWS which tile is looked at (nothing else), the readout falls back to the app's image where a tile can not be had (offline, beyond 85°)
 *
 * @author deprojected
 * @since 23.12.2026
 */
export class TerrainTileUtil {

    static readonly ZOOM = ZOOM;
    static readonly SEA_ZOOM = SEA_ZOOM;
    static readonly TILE_SIZE = TILE_SIZE;

    /**
     * the tiles of the app, decoded in the browser
     */
    static readonly cache = new TerrainTileCache(loadInBrowser);

    /**
     * where a place lies in the tiles of a zoom level (web mercator), undefined beyond the tiles' latitudes
     */
    static toPosition(lon: number, lat: number, z = ZOOM): ITilePosition | undefined {
        if (!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lat) > MAX_LAT) {
            return undefined;
        }
        const n = 2 ** z;
        const wrapped = ((lon + 180) % 360 + 360) % 360;
        const fx = wrapped / 360 * n;
        const rad = lat * Math.PI / 180;
        const fy = (1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2 * n;
        const x = Math.min(Math.floor(fx), n - 1);
        const y = Math.min(Math.max(Math.floor(fy), 0), n - 1);
        return { z, x, y, px: (fx - x) * TILE_SIZE, py: (fy - y) * TILE_SIZE };
    }

    static toKey(position: ITilePosition): string {
        return `${position.z}/${position.x}/${position.y}`;
    }

    static toUrl(position: ITilePosition): string {
        return URL_TEMPLATE.replace('{z}', `${position.z}`).replace('{x}', `${position.x}`).replace('{y}', `${position.y}`);
    }

    /**
     * meters of the pixels of a terrarium tile: red * 256 + green + blue / 256 - 32768
     * @param rgba the pixels as a canvas gives them, 4 bytes each
     */
    static decodeTerrarium(rgba: ArrayLike<number>): TTileMeters {
        const meters = new Float32Array(rgba.length / 4);
        for (let i = 0; i < meters.length; i++) {
            meters[i] = rgba[i * 4] * 256 + rgba[i * 4 + 1] + rgba[i * 4 + 2] / 256 - 32768;
        }
        return meters;
    }

    /**
     * true if the pixels a sample interpolates between are all exactly 0 m: the sea in a tile beyond SEA_ZOOM (land is never exactly 0, its values have fractions of 1/256 m)
     */
    static isSea(meters: TTileMeters, px: number, py: number, size = TILE_SIZE): boolean {
        const x = Math.min(Math.max(px - 0.5, 0), size - 1);
        const y = Math.min(Math.max(py - 0.5, 0), size - 1);
        const x0 = Math.floor(x);
        const y0 = Math.floor(y);
        const x1 = Math.min(x0 + 1, size - 1);
        const y1 = Math.min(y0 + 1, size - 1);
        return meters[y0 * size + x0] === 0 && meters[y0 * size + x1] === 0 && meters[y1 * size + x0] === 0 && meters[y1 * size + x1] === 0;
    }

    /**
     * meters at a position within a tile, interpolated between the pixels' centers, the edges of the tile held (less than a pixel off there)
     */
    static sample(meters: TTileMeters, px: number, py: number, size = TILE_SIZE): number {
        const x = Math.min(Math.max(px - 0.5, 0), size - 1);
        const y = Math.min(Math.max(py - 0.5, 0), size - 1);
        const x0 = Math.floor(x);
        const y0 = Math.floor(y);
        const x1 = Math.min(x0 + 1, size - 1);
        const y1 = Math.min(y0 + 1, size - 1);
        const fx = x - x0;
        const fy = y - y0;
        const at = (col: number, row: number) => meters[row * size + col];
        const top = at(x0, y0) + (at(x1, y0) - at(x0, y0)) * fx;
        const bottom = at(x0, y1) + (at(x1, y1) - at(x0, y1)) * fx;
        return top + (bottom - top) * fy;
    }

    /**
     * the detailed elevation at a place if its tiles are loaded, undefined otherwise (see loadElevation)
     * on land from the tile at ZOOM, at sea (0 m there) the depth from the tile at SEA_ZOOM
     */
    static peekElevation(lon: number, lat: number, cache = TerrainTileUtil.cache): number | undefined {
        const position = TerrainTileUtil.toPosition(lon, lat);
        const meters = position ? cache.peek(position) : undefined;
        if (!position || !meters) {
            return undefined;
        }
        if (!TerrainTileUtil.isSea(meters, position.px, position.py)) {
            return TerrainTileUtil.sample(meters, position.px, position.py);
        }
        const seaPosition = TerrainTileUtil.toPosition(lon, lat, SEA_ZOOM)!;
        const seaMeters = cache.peek(seaPosition);
        return seaMeters ? TerrainTileUtil.sample(seaMeters, seaPosition.px, seaPosition.py) : undefined;
    }

    /**
     * load the tiles for the detailed elevation at a place: the tile at ZOOM, and at sea the one at SEA_ZOOM too
     * @returns the elevation, undefined where a tile can not be had
     */
    static async loadElevation(lon: number, lat: number, cache = TerrainTileUtil.cache): Promise<number | undefined> {
        const position = TerrainTileUtil.toPosition(lon, lat);
        const meters = position ? await cache.load(position) : undefined;
        if (!position || !meters) {
            return undefined;
        }
        if (TerrainTileUtil.isSea(meters, position.px, position.py)) {
            await cache.load(TerrainTileUtil.toPosition(lon, lat, SEA_ZOOM)!);
        }
        return TerrainTileUtil.peekElevation(lon, lat, cache);
    }

}

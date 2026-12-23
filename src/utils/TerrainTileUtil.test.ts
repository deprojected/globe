import { ITilePosition, TerrainTileCache, TerrainTileUtil, TTileMeters } from './TerrainTileUtil';

/**
 * the rgba of a terrarium pixel for meters (the inverse of decodeTerrarium)
 */
const encode = (meters: number): number[] => {
    const value = meters + 32768;
    const red = Math.floor(value / 256);
    const green = Math.floor(value - red * 256);
    const blue = Math.round((value - red * 256 - green) * 256);
    return [red, green, blue, 255];
};

describe('TerrainTileUtil.toPosition', () => {

    it('finds the tile of a place and its pixel in it', () => {
        // Vienna, Stephansplatz: the tile fetched by hand, 171.8 m at this pixel
        const position = TerrainTileUtil.toPosition(16.3731, 48.2085)!;
        expect([position.z, position.x, position.y]).toEqual([12, 2234, 1420]);
        expect(position.px).toBeCloseTo(74.1, 1);
        expect(position.py).toBeCloseTo(70.7, 1);
    });

    it('starts at the antimeridian and the north edge, wraps the longitude', () => {
        expect(TerrainTileUtil.toPosition(-180, 0, 1)).toMatchObject({ x: 0, y: 1, px: 0, py: 0 });
        expect(TerrainTileUtil.toPosition(180, 0, 1)).toMatchObject({ x: 0 });
        expect(TerrainTileUtil.toPosition(190, 10)!.x).toBe(TerrainTileUtil.toPosition(-170, 10)!.x);
    });

    it('has no tile beyond the latitudes of web mercator', () => {
        expect(TerrainTileUtil.toPosition(0, 85)).toBeDefined();
        expect(TerrainTileUtil.toPosition(0, 86)).toBeUndefined();
        expect(TerrainTileUtil.toPosition(0, -89)).toBeUndefined();
        expect(TerrainTileUtil.toPosition(Number.NaN, 0)).toBeUndefined();
    });

    it('makes the url of the tile', () => {
        expect(TerrainTileUtil.toUrl({ z: 12, x: 2234, y: 1420, px: 0, py: 0 })).toBe('https://s3.amazonaws.com/elevation-tiles-prod/terrarium/12/2234/1420.png');
    });

});

describe('TerrainTileUtil.decodeTerrarium', () => {

    it('decodes heights, depths and fractions of a meter', () => {
        const meters = TerrainTileUtil.decodeTerrarium([...encode(171.8125), ...encode(-5400.5), ...encode(0), ...encode(8848)]);
        expect(Array.from(meters)).toEqual([171.8125, -5400.5, 0, 8848]);
    });

});

describe('TerrainTileUtil.sample', () => {

    // 2 x 2 pixels: 100 200 / 300 400
    const meters = new Float32Array([100, 200, 300, 400]);

    it('takes a pixel at its center and interpolates between centers', () => {
        expect(TerrainTileUtil.sample(meters, 0.5, 0.5, 2)).toBe(100);
        expect(TerrainTileUtil.sample(meters, 1.5, 1.5, 2)).toBe(400);
        expect(TerrainTileUtil.sample(meters, 1, 1, 2)).toBe(250);
    });

    it('holds the edges of the tile', () => {
        expect(TerrainTileUtil.sample(meters, 0, 0, 2)).toBe(100);
        expect(TerrainTileUtil.sample(meters, 2, 2, 2)).toBe(400);
    });

});

describe('TerrainTileCache', () => {

    const at = (x: number): ITilePosition => ({ z: 12, x, y: 0, px: 128, py: 128 });
    const tile = (value: number): TTileMeters => new Float32Array(256 * 256).fill(value);

    it('loads a tile once, also for who asks while it loads', async () => {
        const urls: string[] = [];
        const cache = new TerrainTileCache(async url => {
            urls.push(url);
            return tile(170);
        });
        expect(cache.peek(at(1))).toBeUndefined();
        const [a, b] = await Promise.all([cache.load(at(1)), cache.load(at(1))]);
        expect(a).toBe(b);
        expect(urls).toHaveLength(1);
        expect(cache.peek(at(1))![0]).toBe(170);
    });

    it('drops the tile used longest ago beyond its size', async () => {
        const cache = new TerrainTileCache(async url => tile(Number(url.split('/').at(-2))), 2);
        await cache.load(at(1));
        await cache.load(at(2));
        cache.peek(at(1));
        await cache.load(at(3));
        expect(cache.size).toBe(2);
        expect(cache.peek(at(2))).toBeUndefined();
        expect(cache.peek(at(1))).toBeDefined();
        expect(cache.peek(at(3))).toBeDefined();
    });

    it('asks again for a tile that failed only after a while', async () => {
        let time = 0;
        let calls = 0;
        const cache = new TerrainTileCache(async () => {
            calls++;
            throw new Error('offline');
        }, 8, () => time);
        const warn = console.warn;
        console.warn = () => undefined;
        try {
            expect(await cache.load(at(1))).toBeUndefined();
            expect(await cache.load(at(1))).toBeUndefined();
            expect(calls).toBe(1);
            time = 61000;
            await cache.load(at(1));
            expect(calls).toBe(2);
        } finally {
            console.warn = warn;
        }
    });

});

describe('TerrainTileUtil.peekElevation', () => {

    it('gives the elevation where the tile is loaded', async () => {
        const cache = new TerrainTileCache(async () => tile171());
        const position = TerrainTileUtil.toPosition(16.3731, 48.2085)!;
        expect(TerrainTileUtil.peekElevation(16.3731, 48.2085, cache)).toBeUndefined();
        await cache.load(position);
        expect(TerrainTileUtil.peekElevation(16.3731, 48.2085, cache)).toBeCloseTo(171.8, 3);
    });

});

const tile171 = (): TTileMeters => new Float32Array(256 * 256).fill(171.8);

describe('TerrainTileUtil at sea', () => {

    // the Hatteras abyssal plain: 0 m in the tiles beyond zoom 10, the depth at zoom 10
    const LON = -70;
    const LAT = 31;

    it('tells the sea of a tile from land next to it', () => {
        // 3 x 3 pixels, the sea at 0 m but for land at the bottom right corner
        const meters = new Float32Array([0, 0, 0, 0, 0, 0, 0, 0, 0.0039]);
        expect(TerrainTileUtil.isSea(meters, 0.5, 0.5, 3)).toBe(true);
        expect(TerrainTileUtil.isSea(meters, 2, 2, 3)).toBe(false);
    });

    it('takes the depth from the tile at zoom 10 where the detailed tile has the sea at 0 m', async () => {
        const urls: string[] = [];
        const cache = new TerrainTileCache(async url => {
            urls.push(url);
            return new Float32Array(256 * 256).fill(url.includes(`/${TerrainTileUtil.SEA_ZOOM}/`) ? -5403.6 : 0);
        });
        expect(await TerrainTileUtil.loadElevation(LON, LAT, cache)).toBeCloseTo(-5403.6, 3);
        expect(TerrainTileUtil.peekElevation(LON, LAT, cache)).toBeCloseTo(-5403.6, 3);
        expect(urls.map(url => url.split('/terrarium/')[1].split('/')[0])).toEqual(['12', '10']);
    });

    it('needs no tile at zoom 10 on land', async () => {
        const urls: string[] = [];
        const cache = new TerrainTileCache(async url => {
            urls.push(url);
            return tile171();
        });
        expect(await TerrainTileUtil.loadElevation(16.3731, 48.2085, cache)).toBeCloseTo(171.8, 3);
        expect(urls).toHaveLength(1);
    });

    it('has no detailed depth until the tile at zoom 10 is loaded', async () => {
        const cache = new TerrainTileCache(async () => new Float32Array(256 * 256));
        await cache.load(TerrainTileUtil.toPosition(LON, LAT)!);
        expect(TerrainTileUtil.peekElevation(LON, LAT, cache)).toBeUndefined();
    });

});

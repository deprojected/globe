import { PngUtil } from './PngUtil';

/**
 * zlib compression with the web streams api (available in node and browsers, the project has no node types)
 */
const deflate = async (data: Uint8Array): Promise<Uint8Array> => {
    const stream = new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream('deflate'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
};

/**
 * read a file of the project, node:fs is imported untyped, since the project has no node types
 */
const readProjectFile = async (path: string): Promise<ArrayBuffer> => {
    const fs: { readFileSync: (path: string) => Uint8Array<ArrayBuffer> } = await import(/* @vite-ignore */ ['node', 'fs'].join(':'));
    const file = fs.readFileSync(path);
    return file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
};

/**
 * encode a grayscale png, row y uses filter y % 5, so every filter type is decoded
 */
const encodeGray = async (width: number, height: number, bitDepth: 8 | 16, samples: number[]): Promise<ArrayBuffer> => {
    const bpp = bitDepth / 8;
    const stride = width * bpp;
    const raw = new Uint8Array(height * stride);
    samples.forEach((s, i) => {
        if (bpp === 2) {
            raw[i * 2] = s >> 8;
            raw[i * 2 + 1] = s & 0xff;
        } else {
            raw[i] = s;
        }
    });
    const filtered = new Uint8Array(height * (stride + 1));
    for (let y = 0; y < height; y++) {
        const filter = y % 5;
        filtered[y * (stride + 1)] = filter;
        for (let i = 0; i < stride; i++) {
            const a = i >= bpp ? raw[y * stride + i - bpp] : 0;
            const b = y > 0 ? raw[(y - 1) * stride + i] : 0;
            const c = i >= bpp && y > 0 ? raw[(y - 1) * stride + i - bpp] : 0;
            const predictor = [0, a, b, (a + b) >> 1, PngUtil.paeth(a, b, c)][filter];
            filtered[y * (stride + 1) + 1 + i] = (raw[y * stride + i] - predictor) & 0xff;
        }
    }
    const chunk = (type: string, data: Uint8Array) => {
        const out = new Uint8Array(12 + data.length);
        new DataView(out.buffer).setUint32(0, data.length);
        out.set([...type].map(ch => ch.charCodeAt(0)), 4);
        out.set(data, 8);
        return out; // crc left at 0, the decoder does not check it
    };
    const ihdr = new Uint8Array(13);
    new DataView(ihdr.buffer).setUint32(0, width);
    new DataView(ihdr.buffer).setUint32(4, height);
    ihdr.set([bitDepth, 0, 0, 0, 0], 8);
    const compressed = await deflate(filtered);
    // split the image data over two chunks, as large files do
    const half = Math.floor(compressed.length / 2);
    const parts = [
        new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        chunk('IHDR', ihdr),
        chunk('IDAT', compressed.subarray(0, half)),
        chunk('IDAT', compressed.subarray(half)),
        chunk('IEND', new Uint8Array(0)),
    ];
    const png = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
    parts.reduce((offset, p) => (png.set(p, offset), offset + p.length), 0);
    return png.buffer;
};

describe('PngUtil.decodeGray', () => {

    it('decodes 16 bit samples with every filter type', async () => {
        const width = 7, height = 10;
        const samples = Array.from({ length: width * height }, (_, i) => (i * 7919 + (i % 3) * 40000) % 65536);
        const image = await PngUtil.decodeGray(await encodeGray(width, height, 16, samples));
        expect(image.width).toBe(width);
        expect(image.height).toBe(height);
        expect(Array.from(image.data)).toEqual(samples);
    });

    it('decodes 8 bit samples scaled to 16 bit', async () => {
        const samples = Array.from({ length: 5 * 5 }, (_, i) => (i * 37) % 256);
        const image = await PngUtil.decodeGray(await encodeGray(5, 5, 8, samples));
        expect(Array.from(image.data)).toEqual(samples.map(s => s * 257));
    });

    it('rejects a file that is not a png', async () => {
        await expect(PngUtil.decodeGray(new Uint8Array(32).buffer)).rejects.toThrow('not a png');
    });

    it('decodes the globe elevation image, highest near the himalaya', async () => {
        const image = await PngUtil.decodeGray(await readProjectFile('public/images/elev_merge.png'));
        expect(image.width).toBe(5400);
        expect(image.height).toBe(2700);
        let max = 0, maxAt = 0;
        image.data.forEach((v, i) => { if (v > max) { max = v; maxAt = i; } });
        const lon = (maxAt % image.width + 0.5) / image.width * 360 - 180;
        const lat = 90 - (Math.floor(maxAt / image.width) + 0.5) / image.height * 180;
        expect(lon).toBeGreaterThan(70);
        expect(lon).toBeLessThan(100);
        expect(lat).toBeGreaterThan(25);
        expect(lat).toBeLessThan(40);
    }, 30000);

});

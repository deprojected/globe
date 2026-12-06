/**
 * a decoded grayscale image, samples scaled to 0..65535 (8 bit samples are scaled by 257)
 */
export interface IGrayImage {
    width: number;
    height: number;
    /**
     * row by row, top row first
     */
    data: Uint16Array;
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/**
 * minimal png decoder for non interlaced grayscale images (8 or 16 bit)
 * browsers decode images to 8 bit per channel, this keeps the full precision of 16 bit elevation images
 *
 * @author deprojected
 * @since 06.12.2026
 */
export class PngUtil {

    static async decodeGray(buffer: ArrayBuffer): Promise<IGrayImage> {

        const bytes = new Uint8Array(buffer);
        const view = new DataView(buffer);
        if (!PNG_SIGNATURE.every((b, i) => bytes[i] === b)) {
            throw new Error('not a png image');
        }

        let width = 0;
        let height = 0;
        let bitDepth = 0;
        const idat: Uint8Array[] = [];

        // chunks: length, type, data, crc (the crc is not checked, a corrupt stream fails in inflate or unfilter)
        let offset = 8;
        while (offset + 8 <= bytes.length) {
            const length = view.getUint32(offset);
            const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
            const data = bytes.subarray(offset + 8, offset + 8 + length);
            if (type === 'IHDR') {
                width = view.getUint32(offset + 8);
                height = view.getUint32(offset + 12);
                bitDepth = data[8];
                const colorType = data[9];
                const interlace = data[12];
                if (colorType !== 0 || (bitDepth !== 8 && bitDepth !== 16) || interlace !== 0) {
                    throw new Error(`unsupported png (color type ${colorType}, bit depth ${bitDepth}, interlace ${interlace}), only non interlaced 8 or 16 bit grayscale`);
                }
            } else if (type === 'IDAT') {
                idat.push(data);
            } else if (type === 'IEND') {
                break;
            }
            offset += 12 + length;
        }
        if (!width || !height || idat.length === 0) {
            throw new Error('png without header or image data');
        }

        // idat holds one zlib stream, which is the 'deflate' format of DecompressionStream
        const stream = new Blob(idat as BlobPart[]).stream().pipeThrough(new DecompressionStream('deflate'));
        const raw = new Uint8Array(await new Response(stream).arrayBuffer());

        const bpp = bitDepth / 8; // bytes per pixel, one channel
        const stride = width * bpp;
        if (raw.length < height * (stride + 1)) {
            throw new Error('png image data is shorter than the image');
        }

        // undo the per row filters in place, the filter byte at the start of each row is skipped
        const unfiltered = new Uint8Array(height * stride);
        for (let y = 0; y < height; y++) {
            const filter = raw[y * (stride + 1)];
            const src = y * (stride + 1) + 1;
            const dst = y * stride;
            const prev = dst - stride; // previous row, invalid for y = 0
            for (let i = 0; i < stride; i++) {
                const a = i >= bpp ? unfiltered[dst + i - bpp] : 0;
                const b = y > 0 ? unfiltered[prev + i] : 0;
                const c = i >= bpp && y > 0 ? unfiltered[prev + i - bpp] : 0;
                let predictor: number;
                switch (filter) {
                    case 0: predictor = 0; break;
                    case 1: predictor = a; break;
                    case 2: predictor = b; break;
                    case 3: predictor = (a + b) >> 1; break;
                    case 4: predictor = PngUtil.paeth(a, b, c); break;
                    default: throw new Error(`unknown png filter ${filter} in row ${y}`);
                }
                unfiltered[dst + i] = (raw[src + i] + predictor) & 0xff;
            }
        }

        const data = new Uint16Array(width * height);
        if (bpp === 2) {
            for (let i = 0; i < data.length; i++) {
                data[i] = (unfiltered[i * 2] << 8) | unfiltered[i * 2 + 1]; // big endian
            }
        } else {
            for (let i = 0; i < data.length; i++) {
                data[i] = unfiltered[i] * 257;
            }
        }

        return { width, height, data };

    }

    static paeth(a: number, b: number, c: number): number {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
    }

}

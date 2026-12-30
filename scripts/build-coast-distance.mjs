/**
 * measures how far every place is from the coast, for the waterlines (see WaterlineUtil), from the water mask of the globe (the alpha of public/images/map_specular.png)
 * writes public/images/coast_distance.png, run again after the water mask changes
 *
 * usage: node scripts/build-coast-distance.mjs
 *
 * @author deprojected
 * @since 30.12.2026
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { crc32, deflateSync, inflateSync } from 'node:zlib';

const IMAGES = new URL('../public/images/', import.meta.url);

/** the distances of the samples 0 and 255, negative on land, as WaterlineUtil reads them */
const FROM_KM = -40;
const TO_KM = 340;
/** smaller islands get no lines, else every atoll has its rings; smaller waters have none either */
const MIN_LAND_KM2 = 400;
const MIN_WATER_KM2 = 2000;
/** rounds the lines, sigma of the gaussian */
const BLUR_KM = 9;

const EARTH_KM = 6371;

/** the alpha of an 8 bit gray + alpha png, not interlaced */
const readAlpha = bytes => {
    const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20);
    if (bytes[24] !== 8 || bytes[25] !== 4 || bytes[28] !== 0) {
        throw new Error('not an 8 bit gray + alpha png');
    }
    const parts = [];
    for (let offset = 8; offset < bytes.length;) {
        const length = bytes.readUInt32BE(offset);
        if (bytes.toString('latin1', offset + 4, offset + 8) === 'IDAT') {
            parts.push(bytes.subarray(offset + 8, offset + 8 + length));
        }
        offset += 12 + length;
    }
    const raw = inflateSync(Buffer.concat(parts));
    const stride = width * 2;
    let previous = new Uint8Array(stride);
    const alpha = new Uint8Array(width * height);
    for (let y = 0; y < height; y++) {
        const filter = raw[y * (stride + 1)];
        const row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
        for (let i = 0; i < stride; i++) {
            const a = i >= 2 ? row[i - 2] : 0, b = previous[i], c = i >= 2 ? previous[i - 2] : 0;
            let predictor = 0;
            if (filter === 1) predictor = a;
            else if (filter === 2) predictor = b;
            else if (filter === 3) predictor = (a + b) >> 1;
            else if (filter === 4) {
                const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
                predictor = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
            }
            row[i] = (row[i] + predictor) & 0xff;
        }
        for (let x = 0; x < width; x++) {
            alpha[y * width + x] = row[x * 2 + 1];
        }
        previous = row;
    }
    return { width, height, alpha };
};

const { width, height, alpha } = readAlpha(readFileSync(new URL('map_specular.png', IMAGES)));
const latOf = y => (90 - (y + 0.5) * 180 / height) * Math.PI / 180;
const cosLat = Float64Array.from({ length: height }, (_, y) => Math.cos(latOf(y)));
const sinLat = Float64Array.from({ length: height }, (_, y) => Math.sin(latOf(y)));
const pixelKm = Math.PI * EARTH_KM / height;

// the ice of antarctica is about 0.27 in the mask, it is land
const water = alpha.map(a => a >= 128 ? 1 : 0);

/** turns the areas of one kind that are smaller than given into the other */
const withoutSmall = (kind, minKm2) => {
    const seen = new Uint8Array(water.length);
    for (let start = 0; start < water.length; start++) {
        if (seen[start] || water[start] !== kind) {
            continue;
        }
        seen[start] = 1;
        const area = [start];
        let km2 = 0;
        for (let i = 0; i < area.length; i++) {
            const x = area[i] % width, y = (area[i] - x) / width;
            km2 += pixelKm * pixelKm * cosLat[y];
            for (let dy = -1; dy <= 1; dy++) {
                for (let dx = -1; dx <= 1; dx++) {
                    const p = (y + dy) * width + (x + dx + width) % width;
                    if (y + dy >= 0 && y + dy < height && !seen[p] && water[p] === kind) {
                        seen[p] = 1;
                        area.push(p);
                    }
                }
            }
        }
        if (km2 < minKm2) {
            area.forEach(p => { water[p] = 1 - kind; });
        }
    }
};
withoutSmall(0, MIN_LAND_KM2);
withoutSmall(1, MIN_WATER_KM2);

/** the distance of every pixel of a kind to the nearest one of the other kind: each takes over the nearest one its neighbours know, in sweeps down and up */
const cosDLon = Float64Array.from({ length: width }, (_, dx) => Math.cos(dx * 2 * Math.PI / width));
const measure = (kind, out, sign) => {
    const nearest = new Int32Array(water.length).fill(-1);
    // the cosine of the angle to it, larger is closer
    const closeness = new Float64Array(water.length).fill(-2);
    for (let p = 0; p < water.length; p++) {
        if (water[p] !== kind) {
            nearest[p] = p;
            closeness[p] = 1;
        }
    }
    const take = (p, x, y, q) => {
        const seed = nearest[q];
        if (seed < 0 || seed === nearest[p]) {
            return;
        }
        const sx = seed % width, sy = (seed - sx) / width;
        const c = sinLat[y] * sinLat[sy] + cosLat[y] * cosLat[sy] * cosDLon[Math.abs(x - sx)];
        if (c > closeness[p]) {
            closeness[p] = c;
            nearest[p] = seed;
        }
    };
    for (let pass = 0; pass < 2; pass++) {
        for (const down of [true, false]) {
            for (let i = 0; i < height; i++) {
                const y = down ? i : height - 1 - i;
                const row = y * width, other = down ? row - width : row + width;
                if (i > 0) {
                    for (let x = 0; x < width; x++) {
                        if (water[row + x] === kind) {
                            take(row + x, x, y, other + x);
                            take(row + x, x, y, other + (x + 1) % width);
                            take(row + x, x, y, other + (x + width - 1) % width);
                        }
                    }
                }
                for (let x = 0; x < width; x++) {
                    if (water[row + x] === kind) take(row + x, x, y, row + (x + width - 1) % width);
                }
                for (let x = width - 1; x >= 0; x--) {
                    if (water[row + x] === kind) take(row + x, x, y, row + (x + 1) % width);
                }
            }
        }
    }
    for (let p = 0; p < water.length; p++) {
        if (water[p] === kind) {
            // the coast is halfway between the two pixels
            out[p] = sign * (Math.acos(Math.min(1, closeness[p])) * EARTH_KM - pixelKm / 2);
        }
    }
};
const km = new Float32Array(water.length);
measure(1, km, 1);
measure(0, km, -1);
for (let p = 0; p < km.length; p++) {
    km[p] = Math.min(TO_KM + 60, Math.max(FROM_KM - 60, km[p]));
}

const kernelOf = sigma => {
    const radius = Math.ceil(sigma * 2.5);
    const weights = Array.from({ length: radius * 2 + 1 }, (_, i) => Math.exp(-((i - radius) ** 2) / (2 * sigma * sigma)));
    const sum = weights.reduce((a, b) => a + b, 0);
    return weights.map(w => w / sum);
};
// softened, at half the size: every other pixel would do for lines this far apart
const w2 = width / 2, h2 = height / 2;
const rows = new Float32Array(w2 * height);
for (let y = 0; y < height; y++) {
    const kernel = kernelOf(Math.min(BLUR_KM / pixelKm / cosLat[y], 60));
    const radius = (kernel.length - 1) / 2;
    for (let x = 0; x < w2; x++) {
        let sum = 0;
        for (let k = 0; k < kernel.length; k++) {
            const at = x * 2 + k - radius + width;
            sum += kernel[k] * (km[y * width + at % width] + km[y * width + (at + 1) % width]) / 2;
        }
        rows[y * w2 + x] = sum;
    }
}
const kernel = kernelOf(BLUR_KM / pixelKm);
const radius = (kernel.length - 1) / 2;
const clampRow = y => Math.min(Math.max(y, 0), height - 1) * w2;
const raw = Buffer.alloc(h2 * (w2 + 1));
let before = new Uint8Array(w2);
for (let y = 0; y < h2; y++) {
    const line = new Uint8Array(w2);
    for (let x = 0; x < w2; x++) {
        let sum = 0;
        for (let k = 0; k < kernel.length; k++) {
            sum += kernel[k] * (rows[clampRow(y * 2 + k - radius) + x] + rows[clampRow(y * 2 + 1 + k - radius) + x]) / 2;
        }
        line[x] = Math.round(Math.min(Math.max((sum - FROM_KM) / (TO_KM - FROM_KM), 0), 1) * 255);
    }
    // the filter "up"
    raw[y * (w2 + 1)] = 2;
    line.forEach((v, x) => { raw[y * (w2 + 1) + 1 + x] = (v - before[x]) & 0xff; });
    before = line;
}

const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
};
const header = Buffer.alloc(13);
header.writeUInt32BE(w2, 0);
header.writeUInt32BE(h2, 4);
header[8] = 8;
const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0)),
]);
writeFileSync(new URL('coast_distance.png', IMAGES), png);
console.log(`coast_distance.png: ${w2} x ${h2}, ${Math.round(png.length / 1024)} KB`);

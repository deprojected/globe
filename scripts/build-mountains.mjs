/**
 * finds the places of the mountain signs (see MountainUtil) in the 16 bit elevation image the relief and the tints are made of (public/images/elev_merge.png)
 * a mountain is where the ground rises steeply around, not where it is high: tibet's plateau has few, its rims many
 * writes public/images/mountains.json: [lon, lat, meters from the lowest to the highest ground within RADIUS_KM], the highest first, each on the highest ground around, run again after the elevation image changes
 *
 * usage: node scripts/build-mountains.mjs (node 22.18 or newer, which reads the typescript of PngUtil)
 *
 * @author deprojected
 * @since 30.12.2026
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { PngUtil } from '../src/utils/PngUtil.ts';

const IMAGES = new URL('../public/images/', import.meta.url);

// the scale of ElevationUtil
const SEA_LEVEL_SAMPLE = 36340.2;
const SAMPLES_PER_METER = 4.5493;

const KM_PER_DEG = 6371 * Math.PI / 180;
/** how far around a place the ground is compared */
const RADIUS_KM = 45;
/** lower ones are left out, they are hardly hills on a globe */
const MIN_RELIEF_M = 450;
/** no two places are closer, that is about what the smallest signs need */
const SPACING_KM = 75;
/** no mountains on the ice of antarctica, its steep edges would be taken for some */
const MIN_LAT = -60;

const toRad = deg => deg * Math.PI / 180;
const { width, height, data } = await PngUtil.decodeGray(new Uint8Array(readFileSync(new URL('elev_merge.png', IMAGES))).buffer);
const pixelKm = 180 / height * KM_PER_DEG;
const latOf = y => 90 - (y + 0.5) * 180 / height;
const lonOf = x => (x + 0.5) * 360 / width - 180;

// the seafloor counts as sea level, so cliffs below the water are none
const elevations = Float32Array.from(data, sample => Math.max(0, (sample - SEA_LEVEL_SAMPLE) / SAMPLES_PER_METER));

const found = [];
const STEP = 3;
const radiusY = Math.round(RADIUS_KM / pixelKm);
for (let y = 0; latOf(y) > MIN_LAT && y < height; y += STEP) {
    const cos = Math.max(0.05, Math.cos(toRad(latOf(y))));
    const radiusX = Math.min(Math.round(RADIUS_KM / pixelKm / cos), 60);
    // the same steps on the ground at any latitude
    const stepX = Math.max(1, Math.round(STEP / cos));
    for (let x = 0; x < width; x += stepX) {
        if (elevations[y * width + x] <= 0) {
            continue;
        }
        let low = Infinity, high = -Infinity, highX = x, highY = y;
        for (let j = -radiusY; j <= radiusY; j++) {
            const row = Math.min(Math.max(y + j, 0), height - 1);
            const half = Math.round(radiusX * Math.sqrt(1 - (j / (radiusY + 0.5)) ** 2));
            for (let i = -half; i <= half; i++) {
                const column = (x + i + width) % width;
                const value = elevations[row * width + column];
                low = Math.min(low, value);
                if (value > high) {
                    [high, highX, highY] = [value, column, row];
                }
            }
        }
        if (high - low >= MIN_RELIEF_M) {
            found.push([lonOf(highX), latOf(highY), Math.round(high - low)]);
        }
    }
}
found.sort((a, b) => b[2] - a[2]);

const kept = [];
const cells = new Map();
const cellOf = (lon, lat) => [Math.floor(lat), Math.floor((lon + 180) * Math.max(0.05, Math.cos(toRad(Math.floor(lat)))))];
for (const place of found) {
    const [lon, lat] = place;
    let free = true;
    for (let row = Math.floor(lat) - 1; free && row <= Math.floor(lat) + 1; row++) {
        // a cell is about 111 km wide, so the neighbours are enough
        const cos = Math.max(0.05, Math.cos(toRad(row)));
        const column = Math.floor((lon + 180) * cos);
        for (let c = column - 1; free && c <= column + 1; c++) {
            free = !(cells.get(`${row} ${c}`) ?? []).some(([lon2, lat2]) => Math.hypot((lon2 - lon) * Math.cos(toRad(lat)), lat2 - lat) * KM_PER_DEG < SPACING_KM);
        }
    }
    if (free) {
        kept.push(place);
        const key = cellOf(lon, lat).join(' ');
        cells.has(key) ? cells.get(key).push(place) : cells.set(key, [place]);
    }
}

const text = JSON.stringify(kept.map(([lon, lat, relief]) => [Math.round(lon * 100) / 100, Math.round(lat * 100) / 100, relief]));
writeFileSync(new URL('mountains.json', IMAGES), text);
console.log(`${kept.length} mountains, ${kept[0][2]} to ${kept.at(-1)[2]} m, ${Math.round(text.length / 1024)} KB`);

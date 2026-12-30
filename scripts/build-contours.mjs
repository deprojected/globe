/**
 * traces the contours and the depth lines of the built-in layers from the 16 bit elevation image the relief and the tints are made of (public/images/elev_merge.png)
 * at the bounds of the tints (HypsometricUtil.CLASSES), so a line runs where the color changes
 * writes public/images/contours.json and public/images/depths.json, run again after the elevation image or the bounds change
 *
 * usage: node scripts/build-contours.mjs (node 22.18 or newer, which reads the typescript of PngUtil)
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

const FILES = [
    { file: 'contours.json', levels: [200, 500, 1000, 2000, 3000, 5000] },
    { file: 'depths.json', levels: [-200, -2000, -4000, -6000] },
];

const KM_PER_DEG = 6371 * Math.PI / 180;
/** softens the steps of the pixels (about 7.4 km wide), sigma of the gaussian in km */
const BLUR_KM = 6;
/** shorter lines are left out: single hills and holes, which are specks on a globe */
const MIN_LENGTH_KM = Number(process.env.MIN_KM ?? 300);
/** how far a simplified line may be from the traced one */
const TOLERANCE_KM = Number(process.env.TOL_KM ?? 3);

/** the numbers on the lines: one in every section of this length, where the line is straightest over about the length of a number, none where it winds more than this share of its way */
const LABEL_EVERY_KM = 2000;
const LABEL_WINDOW_KM = 240;
const LABEL_MIN_STRAIGHT = 0.85;

const toRad = deg => deg * Math.PI / 180;
const { width, height, data } = await PngUtil.decodeGray(new Uint8Array(readFileSync(new URL('elev_merge.png', IMAGES))).buffer);
const latOf = y => 90 - (y + 0.5) * 180 / height;

const kernelOf = sigma => {
    const radius = Math.ceil(sigma * 2.5);
    const weights = Array.from({ length: radius * 2 + 1 }, (_, i) => Math.exp(-((i - radius) ** 2) / (2 * sigma * sigma)));
    const sum = weights.reduce((a, b) => a + b, 0);
    return weights.map(w => w / sum);
};

/**
 * the elevations in meters, softened by the same distance on the ground everywhere: over more columns towards the poles
 */
const blur = () => {
    const pixelKm = 180 / height * KM_PER_DEG;
    const rows = new Float32Array(width * height);
    for (let y = 0; y < height; y++) {
        const kernel = kernelOf(Math.min(BLUR_KM / pixelKm / Math.cos(toRad(latOf(y))), 60));
        const radius = (kernel.length - 1) / 2;
        for (let x = 0; x < width; x++) {
            let sum = 0;
            for (let k = 0; k < kernel.length; k++) {
                sum += kernel[k] * data[y * width + (x + k - radius + width) % width];
            }
            rows[y * width + x] = (sum - SEA_LEVEL_SAMPLE) / SAMPLES_PER_METER;
        }
    }
    const kernel = kernelOf(BLUR_KM / pixelKm);
    const radius = (kernel.length - 1) / 2;
    const out = new Float32Array(width * height);
    for (let y = 0; y < height; y++) {
        for (let k = 0; k < kernel.length; k++) {
            const row = Math.min(Math.max(y + k - radius, 0), height - 1) * width;
            for (let x = 0; x < width; x++) {
                out[y * width + x] += kernel[k] * rows[row + x];
            }
        }
    }
    return out;
};

const elevations = blur();
// the centers of the pixels, with a column on the antimeridian at either end, halfway between its neighbours, so the lines end there on both sides at the same latitude
const columns = width + 2;
const lonOf = c => c === 0 ? -180 : c === columns - 1 ? 180 : (c - 0.5) * 360 / width - 180;
const valueAt = (c, y) => c === 0 || c === columns - 1
    ? (elevations[y * width] + elevations[y * width + width - 1]) / 2
    : elevations[y * width + c - 1];

/**
 * marching squares: the lines of a level, as lists of places, closed ones end where they start
 */
const trace = level => {
    // the crossings of the level with the edges of the grid, by edge (even: to the next column, odd: to the next row), each joined to one or two others
    const links = new Map();
    const link = (a, b) => {
        links.has(a) ? links.get(a).push(b) : links.set(a, [b]);
        links.has(b) ? links.get(b).push(a) : links.set(b, [a]);
    };
    for (let y = 0; y < height - 1; y++) {
        for (let c = 0; c < columns - 1; c++) {
            const nw = valueAt(c, y), ne = valueAt(c + 1, y), sw = valueAt(c, y + 1), se = valueAt(c + 1, y + 1);
            const code = (nw >= level ? 8 : 0) | (ne >= level ? 4 : 0) | (se >= level ? 2 : 0) | (sw >= level ? 1 : 0);
            if (code === 0 || code === 15) {
                continue;
            }
            const cell = y * columns + c;
            const n = cell * 2, s = (cell + columns) * 2, w = cell * 2 + 1, e = (cell + 1) * 2 + 1;
            const high = (nw + ne + sw + se) / 4 >= level;
            switch (code) {
                case 1: case 14: link(w, s); break;
                case 2: case 13: link(s, e); break;
                case 3: case 12: link(w, e); break;
                case 4: case 11: link(n, e); break;
                case 6: case 9: link(n, s); break;
                case 7: case 8: link(n, w); break;
                // a saddle, its middle tells which corners belong together
                case 5: high ? (link(n, w), link(s, e)) : (link(n, e), link(w, s)); break;
                case 10: high ? (link(n, e), link(w, s)) : (link(n, w), link(s, e)); break;
            }
        }
    }
    const placeOf = edge => {
        const cell = edge >> 1, c = cell % columns, y = (cell - c) / columns;
        const from = valueAt(c, y);
        if (edge % 2 === 0) {
            const t = (level - from) / (valueAt(c + 1, y) - from);
            return [lonOf(c) + t * (lonOf(c + 1) - lonOf(c)), latOf(y)];
        }
        const t = (level - from) / (valueAt(c, y + 1) - from);
        return [lonOf(c), latOf(y) + t * (latOf(y + 1) - latOf(y))];
    };
    const seen = new Set();
    const lines = [];
    const follow = start => {
        const line = [start];
        seen.add(start);
        let next = links.get(start).find(e => !seen.has(e));
        while (next !== undefined) {
            line.push(next);
            seen.add(next);
            next = links.get(next).find(e => !seen.has(e));
        }
        if (line.length > 2 && links.get(start).length === 2 && links.get(line.at(-1)).includes(start)) {
            line.push(start);
        }
        lines.push(line.map(placeOf));
    };
    // the open ones first, from their ends
    for (const [edge, others] of links) {
        if (others.length === 1 && !seen.has(edge)) {
            follow(edge);
        }
    }
    for (const edge of links.keys()) {
        if (!seen.has(edge)) {
            follow(edge);
        }
    }
    return lines;
};

const distance = (a, b) => Math.hypot((b[0] - a[0]) * Math.cos(toRad((a[1] + b[1]) / 2)), b[1] - a[1]) * KM_PER_DEG;
const lengthOf = line => line.reduce((sum, p, i) => i ? sum + distance(line[i - 1], p) : 0, 0);

/**
 * without the lines that are too short, those cut at the antimeridian are measured with what continues them on the other side
 */
const withoutShort = lines => {
    const groups = lines.map((_, i) => i);
    const find = i => groups[i] === i ? i : (groups[i] = find(groups[i]));
    const atCut = new Map();
    lines.forEach((line, i) => [line[0], line.at(-1)].forEach(([lon, lat]) => {
        if (Math.abs(lon) === 180) {
            const key = lat.toFixed(6);
            atCut.has(key) ? (groups[find(i)] = find(atCut.get(key))) : atCut.set(key, i);
        }
    }));
    const lengths = new Map();
    lines.forEach((line, i) => lengths.set(find(i), (lengths.get(find(i)) ?? 0) + lengthOf(line)));
    return lines.filter((_, i) => lengths.get(find(i)) >= MIN_LENGTH_KM);
};

/**
 * douglas-peucker, measured on the ground
 */
const simplify = line => {
    const keep = new Uint8Array(line.length);
    keep[0] = keep[line.length - 1] = 1;
    const parts = [];
    const closed = line[0][0] === line.at(-1)[0] && line[0][1] === line.at(-1)[1];
    if (closed) {
        // from the place farthest from the start, a loop has no chord to measure from
        let far = 0;
        line.forEach((p, i) => { if (distance(line[0], p) > distance(line[0], line[far])) far = i; });
        keep[far] = 1;
        parts.push([0, far], [far, line.length - 1]);
    } else {
        parts.push([0, line.length - 1]);
    }
    while (parts.length) {
        const [from, to] = parts.pop();
        const [lon0, lat0] = line[from];
        let worst = 0, index = -1;
        for (let i = from + 1; i < to; i++) {
            const cos = Math.cos(toRad(line[i][1]));
            const bx = (line[to][0] - lon0) * cos, by = line[to][1] - lat0;
            const px = (line[i][0] - lon0) * cos, py = line[i][1] - lat0;
            const t = Math.min(Math.max((px * bx + py * by) / (bx * bx + by * by || 1), 0), 1);
            const d = Math.hypot(px - t * bx, py - t * by) * KM_PER_DEG;
            if (d > worst) {
                worst = d;
                index = i;
            }
        }
        if (worst > TOLERANCE_KM) {
            keep[index] = 1;
            parts.push([from, index], [index, to]);
        }
    }
    return line.filter((_, i) => keep[i]);
};

/**
 * the places of the numbers on a line, in the middle of its straightest stretches, away from its ends
 */
const toLabelPlaces = line => {
    const along = [0];
    for (let i = 1; i < line.length; i++) {
        along.push(along[i - 1] + distance(line[i - 1], line[i]));
    }
    const total = along.at(-1);
    let index = 1;
    const at = s => {
        while (index < line.length - 1 && along[index] < s) index++;
        while (index > 1 && along[index - 1] > s) index--;
        const t = Math.min(Math.max((s - along[index - 1]) / (along[index] - along[index - 1] || 1), 0), 1);
        return line[index - 1].map((v, k) => v + t * (line[index][k] - v));
    };
    const sections = Math.max(1, Math.round(total / LABEL_EVERY_KM));
    const places = [];
    for (let section = 0; section < sections; section++) {
        let best = { straight: LABEL_MIN_STRAIGHT };
        // the outer fifths stay free, so the numbers of two sections do not meet
        for (let s = total * (section + 0.2) / sections; s <= total * (section + 0.8) / sections; s += 20) {
            if (s >= LABEL_WINDOW_KM / 2 && s <= total - LABEL_WINDOW_KM / 2) {
                const straight = distance(at(s - LABEL_WINDOW_KM / 2), at(s + LABEL_WINDOW_KM / 2)) / LABEL_WINDOW_KM;
                if (straight > best.straight) {
                    best = { straight, place: at(s) };
                }
            }
        }
        if (best.place) {
            places.push(best.place);
        }
    }
    return places;
};

const round = value => Math.round(value * 100) / 100;

for (const { file, levels } of FILES) {
    const features = levels.flatMap(level => {
        const lines = withoutShort(trace(level)).map(line => ({ length: lengthOf(line), places: simplify(line) })).sort((a, b) => b.length - a.length);
        console.log(`${level} m: ${lines.length} lines, ${lines.reduce((sum, l) => sum + l.places.length, 0)} places`);
        // a depth is named without its sign, as on a chart
        return lines.map(({ places }) => ({
            type: 'Feature',
            properties: { name: `${Math.abs(level)}`, elevation: level },
            geometry: { type: 'LineString', coordinates: places.map(p => p.map(round)) },
            // not part of geojson, see IGeoJsonLayerFeature.labelAt
            labelAt: toLabelPlaces(places).map(p => p.map(round)),
        }));
    });
    const text = JSON.stringify({ type: 'FeatureCollection', features });
    writeFileSync(new URL(file, IMAGES), text);
    console.log(`${file}: ${features.length} lines, ${features.reduce((sum, f) => sum + f.labelAt.length, 0)} numbers, ${Math.round(text.length / 1024)} KB`);
}

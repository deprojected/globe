/**
 * cuts the ships and sea creatures out of scans of old maps, as ink without paper, draws waves around them, and puts them into one image: public/images/creatures.webp (see CreatureUtil, which lists them in the same order)
 * the maps are of 1539 to about 1590, their scans on wikimedia commons are marked as public domain, downloaded by the script (about 220 MB, kept in the temp folder)
 * needs sharp, which the app does not: npm install --no-save sharp, then node scripts/cut-creatures.mjs
 *
 * @author deprojected
 * @since 30.12.2026
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const SCANS = join(tmpdir(), 'globe-creatures');
const OUTPUT = fileURLToPath(new URL('../public/images/creatures.webp', import.meta.url));

/** the files on wikimedia commons, dotted: the sea is filled with dots, which are left out where they are not part of a drawing */
const CARTA_MARINA = { file: 'CartaMarina.png' };
const ISLANDIA = { file: 'Island 1590 Theatrum Orbis Terrarum Ortelius.jpg', dotted: true };
const MUENSTER = { file: 'Meerwunder und seltsame Thier, wie die in den mitnächtigen Ländern gefunden werden.jpg' };

/** columns, rows and size of the cells of the image, as in CreatureUtil, and the side of the square a drawing has the area of, the rest of its cell is for the waves */
const COLUMNS = 4;
const ROWS = 4;
const CELL_WIDTH = 800;
const CELL_HEIGHT = 620;
const SIDE = 430;
const MAX_WIDTH = 640;
const MAX_HEIGHT = 540;
/** paper within an outline, 255 is ink, 0 what is outside: so the image also says what a drawing covers */
const PAPER = 64;

/** crop: left, top, width, height in pixels of the scan, outlines and holes: x,y in percent of the crop, faint: printed so lightly that its lines need more ink, atPole: its waves are circles */
const DRAWINGS = [
    { name: 'danzig', source: CARTA_MARINA, crop: [3053, 8644, 736, 824], outlines: ['7,37 14,39 19,35 20,29 25,32 22,37 34,34 40,33 40,31 34,28 34,25 40,24 40,18 43,15 38,11 44,3 48,5 67,6 50,11 48,14 57,14 57,25 53,29 51,32 71,29 73,40 78,38 85,39 95,47 80,45 76,49 89,49 88,58 77,64 78,67 67,76 66,86 58,92 40,94 20,91 10,88 9,74 6,65 5,60 16,61 17,46 8,42'] },
    { name: 'hamburg', source: CARTA_MARINA, crop: [383, 2097, 515, 625], outlines: ['11,30 20,34 22,29 27,30 25,37 31,43 34,38 33,22 21,17 21,14 40,16 39,13 34,11 40,1 43,8 50,10 45,14 45,17 60,22 71,27 67,40 63,50 70,42 76,28 82,25 80,34 81,47 80,52 74,58 76,64 71,76 62,82 50,86 35,84 10,82 7,72 8,62 10,52 17,53 20,40 12,33'] },
    { name: 'lubeck', source: CARTA_MARINA, crop: [2001, 2391, 677, 625], outlines: ['6,32 12,31 9,24 14,28 26,33 28,30 26,22 40,20 49,17 52,12 47,8 52,0 57,1 58,10 54,16 62,13 83,10 74,17 64,21 58,32 62,42 65,55 68,45 74,40 74,34 64,37 75,28 75,17 79,16 79,26 88,19 90,22 81,30 88,32 100,34 100,38 88,38 88,53 93,55 93,60 89,65 91,76 88,86 80,86 78,83 70,89 62,92 45,88 33,81 28,66 17,53 9,48 8,38', '14,30 20,33 37,54 33,58 16,38'] },
    { name: 'longserpent', source: CARTA_MARINA, crop: [4708, 2465, 956, 868], outlines: ['3,13 10,12 12,9 24,6 29,0 33,5 44,2 37,9 38,14 42,12 45,6 47,7 48,14 55,20 60,32 59,45 53,51 58,60 55,72 53,83 58,90 64,86 71,80 79,83 85,90 92,85 100,84 100,87 93,90 86,96 79,91 72,86 65,92 56,97 47,94 42,82 44,72 46,63 40,62 32,72 20,76 11,71 5,58 7,46 13,42 9,36 8,25 3,22'], holes: ['15,55 20,49 28,51 36,57 30,62 24,67 17,64'] },
    { name: 'seahorse', source: ISLANDIA, crop: [1554, 4455, 1399, 907], outlines: ['35.2,2 40.7,3 48.5,10 48.5,17 45.4,18 46.3,30 46.3,37 41.7,38 40.7,42 45.4,49 49,42 53.7,39 60.2,37 63,29 70.4,23 85.2,26 85.2,18 89.8,10 99,7 95.4,22 95.4,32 91.7,43 88.9,34 85.2,33 75.9,36 72.2,39 81.5,42 88,51 88.9,68 81.5,85 72,89.5 65,89 59,84 55,86 50,91 44,90 41.5,95.5 38,92 33,85.5 28,82 24,84 24,90 18.5,97 16,92 14,88 11,90 8.5,86 6.5,91 5,89 2,84 2,74 5,66 8,61 12,57 8.5,56 13,50 16.7,35 18.5,22 25.9,9'], holes: ['63.9,65 66.7,60 71.3,59 75.9,63 75.9,69 72.2,73 66.7,72'] },
    { name: 'spouter', source: ISLANDIA, crop: [2513, 5388, 1787, 958], outlines: ['0,58 10,49 20,41 23,35 28,22 36,15 43,15 50,20 55,34 62,36 70,49 80,44 88,37 96,30 100,35 99,45 98,55 93,64 90,60 91,53 86,53 83,59 85,64 80,75 74,80 70,85 65,89 55,89 45,87 36,93 24,92 23,82 29,76 20,77 8,71 8,66 1,64'], holes: ['31,37 32,30 37,23 43,22 49,31 42,32 38,30 34,37'] },
    { name: 'ray', source: ISLANDIA, crop: [4429, 5310, 1192, 829], outlines: ['5,42 12,36 14,28 13,16 19,21 23,25 19,29 21,37 27,36 27,15 32,7 37,0 45,2 55,11 65,19 76,24 87,32 97,47 100,60 95,73 85,79 74,83 71,78 71,68 76,64 71,61 68,72 62,81 55,92 45,93 35,92 24,85 25,70 20,59 12,61 7,65 4,61 9,54 11,50 5,48'], holes: ['78,64 80,60 88,58 90,65 84,71 78,71'] },
    { name: 'hogfish', source: MUENSTER, crop: [1502, 2121, 949, 501], outlines: ['1,34 10,42 18,32 15,27 28,27 32,20 37,7 50,9 60,15 61,6 65,2 71,9 74,24 76,15 80,25 84,17 82,31 97,33 99,42 93,50 98,60 90,67 78,65 74,71 88,89 79,86 76,99 71,91 66,97 65,87 59,87 63,79 45,79 39,74 42,89 36,91 33,99 31,91 24,91 28,80 26,71 14,69 8,79 4,91 0,80 4,62 8,55'] },
    { name: 'boar', source: CARTA_MARINA, crop: [5665, 956, 883, 552], outlines: ['3,73 15,71 30,68 16,68 6,63 5,54 14,48 21,51 12,56 14,62 22,65 28,60 31,53 27,48 34,50 40,38 50,22 60,12 72,10 82,13 90,22 93,18 96,28 95,36 88,42 80,42 76,47 82,49 85,60 78,64 80,70 72,72 66,64 58,67 48,74 50,86 40,86 38,79 20,80 8,79 3,86 3,98 0,88 0,75'] },
    { name: 'crab', source: CARTA_MARINA, crop: [824, 5775, 662, 699], outlines: ['37.5,4 42,4 46,8 49,14 50,12 51.5,12 54,11 58,8 62,8 66,10 60,10 56,12 53.5,18 52.5,27 55,32 57.5,40 60,40 64,36 67,34 66,30 69,28 67,22 70,17 76,11.5 80,18 79,25 76,29 72,30 68,37 60,43 60,45 67,44 69,41.5 74,41 76,38 80,35 86,34 85.5,40 82,44 76,44.5 74,46.5 67,47.5 61.5,47.5 61,50.5 68,50 75,48.5 86,49 85,53 78,55 70,54.5 61.5,54 61.5,56.5 70,56.5 76,59 84,61 82,64 76,64 70,62 61.5,60 61,62 66,64 70,67.5 78,69 76,71.5 71,71 65,68 60,65.5 58,72 57,80 54,84 50,88 44,90 36,91 28,90 24,87.5 18,86.5 18,85 23,85 20,80 17.5,76 20,73 23,69 28,72 33,71 35,74 33,80 36,81.5 40,80 40,72 41,68 38,62 36.5,61.5 31,64 27,67 20,66 20,64.5 25,63 32,60.5 36,60 36,58.5 28,60 23,62 17,62 15,58 18,56 25,56.5 36,56 36.5,53.5 27,54 20,54.5 15,53.5 13.5,50 20,49 28,49.5 36,50.5 37.5,47 31,48 24,46.5 15,45.5 11,41 10.5,37.5 16,36 21,38 24,41.5 31,43.5 37,45 39.5,43 34,41 27,37 25.5,32 22,30 18,26 17,20 12,22 6.5,17 9,15 14,15.5 10,11.5 5,10 6,8.5 11,9.5 17,16 19,13.5 24,12 23,14.5 29,12 37,14 36.5,16.5 33,16.5 33.5,20 31,22 31,28 34,31 33.5,36 40,41 42.5,34 46,30 48.5,27 49,20 46,13 42,6 37.5,6'], atPole: true },
    { name: 'hornedfish', source: CARTA_MARINA, crop: [6504, 589, 890, 750], outlines: ['5,52 6.5,47 13,46 19,50 20,49 16,46.5 13.5,41 11,36.5 13,35.5 16.5,39 18.5,44 21,48 20.3,43 20.7,36 19.7,31.5 17.7,28.5 21,28 23.2,34 23.7,42 24,45 25.7,39 26.2,32.5 24.5,28 28,28.5 28.8,35 28,42 27,47 30,44.5 33.2,37 34.2,30 32.2,23.5 34.5,24 37,31 36,38 33.8,43 34,46 39,37.5 42.7,31 43.2,26 41,21 43.7,21 46,26 45.8,31 44.5,36 48,31.5 46,27 46,22.5 50,22 55,22.5 54.5,30 51.7,37 56,34.5 62,29.5 70,25 76,21 77.5,19 75.5,18 78,14 80,7 80,0 83,0 85,6 85.2,9 82.5,15 84,16.5 86,14 90,13.5 94.5,15 95.5,18.7 90,20.5 86,23 80.5,27.5 78.5,35.5 74,36.5 70,40.5 65,48.5 59.5,56 62,54 64,51.5 65,54 66.5,58 64.5,60 64.5,64.5 60,66.5 56,62.5 50.5,63.5 53.5,66 55,73 50,69.7 43,68 39.5,68 43,71 48.3,76.5 49,80 46.3,85.5 45.3,81 41,76.5 37.3,71.5 37.5,75 40.5,81 40.5,87 38,89 37.3,83 34,78 34,72.5 33.2,80 30.3,85 26,87.3 23.3,86 24,84 15,81.5 18.7,71 18,68.5 12,66.5 5,64 5,62 12,63 18,64.5 18,62 12,60 4,55.5 5,53.7 12,54 18,56.7 20,54 19,52.3 12,50 7,52'] },
    { name: 'cow', source: ISLANDIA, crop: [5336, 4559, 751, 492], outlines: ['22,15 28,15 29,8 33,1 32,12 36,13 37,5 42,0 41,15 41,30 50,47 66,52 70,62 80,66 90,61 100,69 100,72 90,65 80,71 70,69 70,82 75,94 66,93 60,81 65,92 58,91 50,80 38,77 28,69 19,69 15,81 10,83 12,68 19,60 10,56 8,60 5,73 3,69 4,55 10,47 22,47 27,37 20,36 18,29'] },
    { name: 'seal', source: ISLANDIA, crop: [7797, 4300, 881, 751], outlines: ['11,21 18,19 20,18 30,22 35,31 46,37 59,51 73,71 90,77 83,84 82,91 74,89 66,79 60,87 53,85 47,73 38,71 37,80 30,77 25,66 23,55 21,45 22,39 14,34 16,28'] },
    { name: 'beak', source: ISLANDIA, crop: [5517, 5673, 1425, 673], outlines: ['3,78 10,55 22,37 35,26 47,24 50,18 60,29 63,28 68,13 76,5 90,2 96,10 85,12 76,18 72,32 78,38 82,52 92,68 96,80 94,90 90,81 86,80 87,92 78,96 60,95 40,89 28,83 24,71 12,73'], faint: true },
    { name: 'sword', source: ISLANDIA, crop: [6035, 104, 1295, 466], outlines: ['0,70 15,57 30,46 35,31 39,20 44,6 54,2 70,5 83,24 93,62 85,67 78,64 76,71 66,75 58,81 48,89 35,89 19,79 28,76 26,71'], holes: ['57,13 66,11 74,21 80,40 74,33 64,20'] },
    { name: 'whale', source: ISLANDIA, crop: [440, 5310, 1969, 751], outlines: ['1,47 4,36 12,21 25,13 40,10 55,12 68,25 78,25 84,37 97,34 95,45 90,46 97,68 88,63 80,63 60,71 55,81 47,77 35,76 32,81 22,80 22,70 30,62 15,58 5,53'], faint: true },
];

const load = async ({ file }) => {
    const path = join(SCANS, file);
    if (!existsSync(path)) {
        console.log(`downloading ${file}`);
        const response = await fetch(`https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file)}`, { headers: { 'User-Agent': 'image-download-script/1.0' } });
        if (!response.ok) {
            throw new Error(`${file} could not be downloaded: ${response.status}`);
        }
        mkdirSync(SCANS, { recursive: true });
        writeFileSync(path, Buffer.from(await response.arrayBuffer()));
    }
    return path;
};

const toGrey = image => image.removeAlpha().toColourspace('b-w').raw().toBuffer();

/** the brightest value within r pixels along the rows (step 1) or the columns (step w) */
const toBrightest = (values, w, h, r, step) => values.map((_, i) => {
    const at = step === 1 ? i % w : Math.floor(i / w);
    const end = step === 1 ? w : h;
    let max = 0;
    for (let d = Math.max(-r, -at); d <= Math.min(r, end - 1 - at); d++) {
        max = Math.max(max, values[i + d * step]);
    }
    return max;
});

/** leaves out small pieces of ink on their own, for a dotted sea those by the outline up to the size of a dot */
const dropDots = (ink, near, w, dotted) => {
    const seen = new Uint8Array(ink.length);
    for (let i = 0; i < ink.length; i++) {
        if (seen[i] || ink[i] < 0.12) {
            continue;
        }
        const piece = [i];
        seen[i] = 1;
        let byOutline = false;
        for (let k = 0; k < piece.length; k++) {
            const j = piece[k];
            byOutline ||= near[j] < 250;
            [j % w ? j - 1 : -1, j % w < w - 1 ? j + 1 : -1, j - w, j + w].forEach(q => {
                if (q >= 0 && q < ink.length && !seen[q] && ink[q] >= 0.12) {
                    seen[q] = 1;
                    piece.push(q);
                }
            });
        }
        if (piece.length < 12 || dotted && byOutline && piece.length < ink.length / 2600) {
            piece.forEach(j => ink[j] = 0);
        }
    }
};

const cut = async ({ source, crop: [left, top, width, height], outlines, holes = [], faint, atPole }) => {
    const scale = Math.min(1, 900 / Math.max(width, height));
    const w = Math.round(width * scale);
    const h = Math.round(height * scale);
    const scan = sharp(await load(source), { limitInputPixels: false }).extract({ left, top, width, height }).resize(w, h, { fit: 'fill' }).toColourspace('srgb').removeAlpha();
    const { data, info } = await scan.raw().toBuffer({ resolveWithObject: true });
    // the brightest channel: the colors painted over the print stay light, ink is dark in all of them
    const values = new Uint8Array(w * h).map((_, i) => Math.max(...data.subarray(i * info.channels, (i + 1) * info.channels)));
    const r = Math.round(Math.max(w, h) / 45);
    const paper = await toGrey(sharp(Buffer.from(toBrightest(toBrightest(values, w, h, r, 1), w, h, r, w)), { raw: { width: w, height: h, channels: 1 } }).blur(r));
    const toPolygon = color => points => `<polygon fill="${color}" points="${points.split(' ').map(point => point.split(',')).map(([x, y]) => `${x * w / 100},${y * h / 100}`).join(' ')}"/>`;
    const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%"/>${outlines.map(toPolygon('#fff')).join('')}${holes.map(toPolygon('#000')).join('')}</svg>`);
    const mask = await toGrey(sharp(svg));
    const ink = Float32Array.from(mask, (inside, i) => Math.max(0, Math.min(1, ((faint ? 0.87 : 0.8) - values[i] / Math.max(paper[i], 40)) / (faint ? 0.32 : 0.42))) * inside / 255);
    dropDots(ink, await toGrey(sharp(svg).removeAlpha().blur(Math.max(w, h) / 50)), w, source.dotted);
    const image = Buffer.from(ink.map((value, i) => mask[i] / 255 * PAPER + value * (255 - PAPER)));
    // all of about the same area, whatever their shape
    const trimmed = await sharp(image, { raw: { width: w, height: h, channels: 1 } }).trim({ background: '#000', threshold: 8 }).png().toBuffer({ resolveWithObject: true });
    const fit = Math.min(SIDE / Math.sqrt(trimmed.info.width * trimmed.info.height), MAX_WIDTH / trimmed.info.width, MAX_HEIGHT / trimmed.info.height);
    const [drawnWidth, drawnHeight] = [trimmed.info.width, trimmed.info.height].map(value => Math.round(value * fit));
    // a little above the middle, most of the waves are below
    const offset = { left: Math.round((CELL_WIDTH - drawnWidth) / 2), top: Math.round((CELL_HEIGHT - drawnHeight) * (atPole ? 0.5 : 0.38)) };
    const drawing = await sharp(trimmed.data).resize(drawnWidth, drawnHeight, { fit: 'fill' }).png().toBuffer();
    return toGrey(sharp({ create: { width: CELL_WIDTH, height: CELL_HEIGHT, channels: 3, background: '#000' } }).composite([{ input: drawing, ...offset }]));
};

/** a repeatable sequence of numbers 0..1, so the waves are the same each time (mulberry32, as in MountainUtil) */
const toRandom = seed => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** the waves around the foot of a drawing: broken lines along the water, close together by the drawing, fewer and shorter away from it, none over it */
const addWaves = async (cell, seed, atPole) => {
    const random = toRandom(seed);
    const isDrawn = (x, y) => cell[y * CELL_WIDTH + x] > PAPER / 2;
    const rows = Array.from({ length: CELL_HEIGHT }, (_, y) => y).filter(y => Array.from({ length: CELL_WIDTH }, (_, x) => x).some(x => isDrawn(x, y)));
    const [top, foot] = [rows[0], rows.at(-1)];
    const above = Math.min(130, (foot - top) * 0.36);
    const below = Math.min(95, CELL_HEIGHT - 12 - foot);
    // what is in the water: the lower part of the drawing
    const wet = Array.from({ length: CELL_WIDTH }, (_, x) => x).filter(x => rows.some(y => y > foot - above && isDrawn(x, y)));
    const [west, east] = [wet[0], wet.at(-1)];
    const paths = [];
    // a line of waves, small crests with a flat trough between them, toPoint: where a place along and across it is in the cell
    const addLine = (length, width, toPoint) => {
        const points = [];
        for (let at = 0; at < length;) {
            const step = 20 + 18 * random();
            const rise = 5 + 6 * random();
            for (let i = 0; i < 8; i++) {
                const t = i / 8;
                points.push(toPoint(at + step * t, rise * (t < 0.55 ? 0.35 * Math.sin(t / 0.55 * Math.PI) : -Math.sin((t - 0.55) / 0.45 * Math.PI) * 0.65)));
            }
            at += step;
        }
        paths.push(`<path d="M${points.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}" stroke-width="${width.toFixed(1)}"/>`);
    };
    if (atPole) {
        // the parallels are circles there
        for (let r = 110; r < CELL_HEIGHT / 2 - 12; r += 15 + 4 * random()) {
            const away = (r - 110) / (CELL_HEIGHT / 2 - 122);
            const start = random() * 2 * Math.PI;
            for (let along = 0; along < 2 * Math.PI * r - 60;) {
                const length = 50 + 110 * random();
                if (random() > 0.25 + 0.4 * away) {
                    addLine(Math.min(length, 2 * Math.PI * r - 20 - along), 3 + 1.2 * random(), (x, y) => {
                        const angle = start + (along + x) / r;
                        return [CELL_WIDTH / 2 + (r - y) * Math.sin(angle), CELL_HEIGHT / 2 - (r - y) * Math.cos(angle)];
                    });
                }
                along += length + 16 + 40 * random();
            }
        }
    }
    for (let y = foot - above; !atPole && y < foot + below; y += 14 + 4 * random()) {
        // 0 at the foot, 1 where the waves end
        const away = y < foot ? (foot - y) / above : (y - foot) / below;
        const reach = 40 + 150 * Math.sqrt(1 - away);
        const inset = y < foot ? 0 : (east - west) * 0.35 * away;
        let x = west + inset - Math.min(reach, west + inset - 8) * (0.5 + 0.5 * random());
        const end = east - inset + Math.min(reach, CELL_WIDTH - 8 - east + inset) * (0.5 + 0.5 * random());
        while (x < end - 40) {
            const aside = Math.max(0, west + inset - x, x - east + inset) / reach;
            const length = Math.min(end - x - 24, 45 + 140 * random() * (1 - 0.5 * aside));
            if (random() > 0.18 + 0.35 * aside + 0.25 * away) {
                const [left, line] = [x, y + 3 * random()];
                addLine(length, 3 + 1.4 * random() * (1 - 0.5 * aside), (dx, dy) => [left + dx, line + dy]);
            }
            x += length + 14 + 44 * random() * (0.4 + aside + away);
        }
    }
    const waves = await toGrey(sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${CELL_WIDTH}" height="${CELL_HEIGHT}"><rect width="100%" height="100%"/><g fill="none" stroke="#fff" stroke-linecap="round" stroke-linejoin="round">${paths.join('')}</g></svg>`)));
    return Buffer.from(cell.map((value, i) => value > PAPER / 2 ? value : Math.max(value, waves[i])));
};

const cells = [];
for (const [index, drawing] of DRAWINGS.entries()) {
    const input = await sharp(await addWaves(await cut(drawing), index + 1, drawing.atPole), { raw: { width: CELL_WIDTH, height: CELL_HEIGHT, channels: 1 } }).png().toBuffer();
    cells.push({ input, left: index % COLUMNS * CELL_WIDTH, top: Math.floor(index / COLUMNS) * CELL_HEIGHT });
}
const { size } = await sharp({ create: { width: COLUMNS * CELL_WIDTH, height: ROWS * CELL_HEIGHT, channels: 3, background: '#000' } }).composite(cells).webp({ quality: 55, effort: 6 }).toFile(OUTPUT);
console.log(`${DRAWINGS.length} drawings, ${Math.round(size / 1024)} KB`);

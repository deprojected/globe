'use strict';

/**
 * downloads the wind at one pressure level and the composite radar reflectivity (storms) from the NOAA GFS archive on AWS Open Data (no account needed, from 2021 on)
 * and stores them as small images in public/wind/, with an index the app reads (see WindUtil)
 *
 * usage:
 *   npm run fetch:weather -- 2025-01-15T00:00Z 2025-01-16T06:00Z         // all of it at once: the main level with the storms, every further level (500 and 850 hPa where none were fetched yet) and the clouds
 *   npm run fetch:wind -- 2025-01-15T00:00Z 2025-01-16T06:00Z            // every 3 hours from the first to the last instant (UTC)
 *   npm run fetch:wind -- 2025-01-15T00:00Z 2025-01-16T06:00Z --level 850 // a further pressure level in hPa (default 250, about 10.4 km, where airliners cruise; 850 is about 1.5 km)
 *   npm run fetch:wind -- ... --force                                    // download again, also where the image exists
 *
 * each 3 hours is the analysis (f000) of a 6 hourly GFS run or its 3 hour forecast (f003)
 * only the three fields needed (UGRD, VGRD at the level, REFC of the entire atmosphere) are downloaded, found by byte range in the run's .idx file, about 600 to 900 KB each
 * the fields are on a 0.25° grid, stored at 0.5° (720 x 361, every second point), lon -180..179.5 from the left, lat 90..-90 from the top
 * red holds the eastward wind, green the northward wind, both in m/s plus 128 (0..255, 1 m/s steps)
 * blue holds the reflectivity in dBZ times 4 (0..63.75 dBZ, 0.25 dBZ steps, below 0 is 0), the highest of the 0.25° points around each pixel, so small storm cells are kept
 * REFC is simulated by the model (not observed radar), images fetched before it was added have blue 0 (no storms) and are fetched again
 *
 * the main level (the first fetched, 250 hPa by default) goes to public/wind/ and holds the storms, further levels to public/wind/<level>/ without them (blue 0, REFC is not downloaded),
 * public/wind/levels.json lists the further levels for the app (see WindUtil.loadLevels)
 *
 * with --clouds the low, middle and high cloud cover (LCDC, MCDC, HCDC, in %) go to public/clouds/ instead, one image per step (see CloudUtil):
 *   npm run fetch:clouds -- 2026-12-17T00:00Z 2026-12-17T21:00Z
 * red holds the low, green the middle, blue the high cloud cover in % times 2.55 (0..255), the mean of the 3 x 3 points of the 0.25° grid around each pixel
 * both the analysis and the 3 hour forecast hold the cover at the instant, the forecast also its average over the 3 hours, which is not used (the wind is at the instant too)
 *
 * public/wind/ and public/clouds/ are not part of the repo (see .gitignore): the data is fetched for the instants at hand, the app shows the wind layer only where it finds the index
 *
 * with --window <days> (for the live site, see .github/workflows/deploy.yml) the range is the last days up to the step after now, no instants are given:
 *   node scripts/fetch-wind.js --all --window 14
 * a step whose run is not published yet (about 4 hours after its time) is taken from the run before (its 6 or 9 hour forecast) and fetched again once the run is there, a step neither run has is left out,
 * a step that fails is left out and the others are still fetched, and every step before the window is deleted with its image (and any image no index lists), so a local folder is never fetched this way
 * https://registry.opendata.aws/noaa-gfs-bdp-pds/
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const BUCKET_URL = 'https://noaa-gfs-bdp-pds.s3.amazonaws.com';
const MAIN_DIR = path.resolve(__dirname, '..', 'public', 'wind');
const MAIN_INDEX_FILE = path.join(MAIN_DIR, 'index.json');
const LEVELS_FILE = path.join(MAIN_DIR, 'levels.json');
const CLOUD_DIR = path.resolve(__dirname, '..', 'public', 'clouds');
const CLOUD_INDEX_FILE = path.join(CLOUD_DIR, 'index.json');
const CLOUD_SCALE = 2.55;
/**
 * the fields of the cloud cover by channel, as named in the .idx files
 */
const CLOUD_FIELDS = [['LCDC', 'low cloud layer'], ['MCDC', 'middle cloud layer'], ['HCDC', 'high cloud layer']];
const MAIN_LEVEL = 250;
/**
 * the further levels fetched with --all where none were fetched before: the clouds move with 850 and 500 hPa, the storms with 500 hPa (see CloudUtil, StormComponent)
 */
const FURTHER_LEVELS = [500, 850];
const STEP_HOURS = 3;
const OFFSET = 128;
const REFC_SCALE = 4;

// ---------- grib2 ----------

/**
 * a sign-magnitude integer of n octets, as GRIB2 stores signed values
 */
const readSigned = (buffer, offset, n) => {
    let value = 0;
    for (let i = 0; i < n; i++) {
        value = value * 256 + buffer[offset + i];
    }
    const sign = 2 ** (8 * n - 1);
    return value >= sign ? -(value - sign) : value;
};

class BitReader {
    constructor(buffer, offset) {
        this.buffer = buffer;
        this.bit = offset * 8;
    }
    read(bits) {
        let value = 0;
        for (let i = 0; i < bits; i++) {
            const byte = this.buffer[this.bit >> 3];
            value = value * 2 + ((byte >> (7 - (this.bit & 7))) & 1);
            this.bit++;
        }
        return value;
    }
    align() {
        this.bit = Math.ceil(this.bit / 8) * 8;
    }
}

/**
 * one GRIB2 message (a single field) as its grid and values, for regular lat/lon grids (template 3.0) packed simply (5.0) or with complex packing and spatial differencing (5.3) as GFS has them
 */
const decodeGrib2 = (buffer) => {
    if (buffer.toString('ascii', 0, 4) !== 'GRIB' || buffer[7] !== 2) {
        throw new Error('not a GRIB2 message');
    }
    let grid, packing, data;
    let o = 16;
    while (o < buffer.length - 4 && buffer.toString('ascii', o, o + 4) !== '7777') {
        const length = buffer.readUInt32BE(o);
        const section = buffer[o + 4];
        if (section === 3) {
            const template = buffer.readUInt16BE(o + 12);
            if (template !== 0) {
                throw new Error(`grid template ${template} not supported`);
            }
            grid = {
                ni: buffer.readUInt32BE(o + 30),
                nj: buffer.readUInt32BE(o + 34),
                la1: readSigned(buffer, o + 46, 4) / 1e6,
                lo1: readSigned(buffer, o + 50, 4) / 1e6,
                di: buffer.readUInt32BE(o + 63) / 1e6,
                dj: buffer.readUInt32BE(o + 67) / 1e6,
                scanning: buffer[o + 71],
            };
        } else if (section === 5) {
            packing = {
                count: buffer.readUInt32BE(o + 5),
                template: buffer.readUInt16BE(o + 9),
                reference: buffer.readFloatBE(o + 11),
                binaryScale: readSigned(buffer, o + 15, 2),
                decimalScale: readSigned(buffer, o + 17, 2),
                bits: buffer[o + 19],
            };
            if (packing.template === 3) {
                Object.assign(packing, {
                    missing: buffer[o + 22],
                    groups: buffer.readUInt32BE(o + 31),
                    widthReference: buffer[o + 35],
                    widthBits: buffer[o + 36],
                    lengthReference: buffer.readUInt32BE(o + 37),
                    lengthIncrement: buffer[o + 41],
                    lastLength: buffer.readUInt32BE(o + 42),
                    lengthBits: buffer[o + 46],
                    order: buffer[o + 47],
                    descriptorOctets: buffer[o + 48],
                });
            } else if (packing.template !== 0) {
                throw new Error(`packing template ${packing.template} not supported`);
            }
        } else if (section === 6) {
            if (buffer[o + 5] !== 255) {
                throw new Error('fields with a bitmap are not supported');
            }
        } else if (section === 7) {
            data = { offset: o + 5, end: o + length };
        }
        o += length;
    }
    if (!grid || !packing || !data) {
        throw new Error('incomplete GRIB2 message');
    }

    const n = packing.count;
    const ints = new Float64Array(n);
    if (packing.template === 0) {
        const reader = new BitReader(buffer, data.offset);
        for (let i = 0; i < n; i++) {
            ints[i] = packing.bits ? reader.read(packing.bits) : 0;
        }
    } else {
        if (packing.missing !== 0) {
            throw new Error('fields with missing values are not supported');
        }
        const nd = packing.descriptorOctets;
        let p = data.offset;
        const first = [];
        for (let k = 0; k < packing.order; k++) {
            first.push(readSigned(buffer, p, nd));
            p += nd;
        }
        const minimum = readSigned(buffer, p, nd);
        p += nd;
        const reader = new BitReader(buffer, p);
        const ng = packing.groups;
        const references = new Array(ng);
        for (let g = 0; g < ng; g++) references[g] = reader.read(packing.bits);
        reader.align();
        const widths = new Array(ng);
        for (let g = 0; g < ng; g++) widths[g] = reader.read(packing.widthBits) + packing.widthReference;
        reader.align();
        const lengths = new Array(ng);
        for (let g = 0; g < ng; g++) lengths[g] = reader.read(packing.lengthBits) * packing.lengthIncrement + packing.lengthReference;
        lengths[ng - 1] = packing.lastLength;
        reader.align();
        let i = 0;
        for (let g = 0; g < ng; g++) {
            for (let k = 0; k < lengths[g]; k++) {
                ints[i++] = references[g] + (widths[g] ? reader.read(widths[g]) : 0);
            }
        }
        if (i !== n) {
            throw new Error(`unpacked ${i} values, expected ${n}`);
        }
        // undo the spatial differencing
        if (packing.order === 1) {
            ints[0] = first[0];
            for (let j = 1; j < n; j++) ints[j] += minimum + ints[j - 1];
        } else if (packing.order === 2) {
            ints[0] = first[0];
            ints[1] = first[1];
            for (let j = 2; j < n; j++) ints[j] += minimum + 2 * ints[j - 1] - ints[j - 2];
        } else {
            throw new Error(`spatial differencing of order ${packing.order} not supported`);
        }
    }

    const binary = 2 ** packing.binaryScale;
    const decimal = 10 ** packing.decimalScale;
    const values = new Float32Array(n);
    for (let j = 0; j < n; j++) values[j] = (packing.reference + ints[j] * binary) / decimal;
    return { grid, values };
};

// ---------- png ----------

const pngChunk = (type, data) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(body));
    return Buffer.concat([length, body, crc]);
};

const encodePng = (width, height, rgb) => {
    const header = Buffer.alloc(13);
    header.writeUInt32BE(width, 0);
    header.writeUInt32BE(height, 4);
    header[8] = 8; // bit depth
    header[9] = 2; // rgb
    const raw = Buffer.alloc((width * 3 + 1) * height);
    for (let y = 0; y < height; y++) {
        raw[y * (width * 3 + 1)] = 0; // no filter
        rgb.copy(raw, y * (width * 3 + 1) + 1, y * width * 3, (y + 1) * width * 3);
    }
    return Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        pngChunk('IHDR', header),
        pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
        pngChunk('IEND', Buffer.alloc(0)),
    ]);
};

// ---------- gfs ----------

const pad = (v, n = 2) => String(v).padStart(n, '0');
const toStamp = (date) => `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}${pad(date.getUTCHours())}`;

/**
 * a download read whole (read(response), i.e. as text), tried again up to 3 times after a network error, a connection dropped while reading, or a server error (5xx),
 * waiting a little longer each time, so one dropped request does not end a long run
 */
const fetchOk = async (url, headers, read) => {
    for (let attempt = 1; ; attempt++) {
        try {
            const response = await fetch(url, { headers });
            if (!response.ok) {
                const error = new Error(`${response.status} ${response.statusText}: ${url}`);
                error.status = response.status;
                error.retry = response.status >= 500;
                throw error;
            }
            return await read(response);
        } catch (e) {
            // fetch and reading the body throw a TypeError when the connection fails ("fetch failed", "terminated")
            if ((e instanceof TypeError || e.retry) && attempt <= 3) {
                console.warn(`${e.message}: ${url}, trying again`);
            } else {
                throw e;
            }
        }
        await new Promise(resolve => setTimeout(resolve, 2000 * attempt));
    }
};

/**
 * the url of a run's file, runs before 22.03.2021 have no atmos folder
 */
const toRunUrl = (run, forecastHour) => {
    const day = toStamp(run).slice(0, 8);
    const hour = pad(run.getUTCHours());
    const folder = run.getTime() < Date.UTC(2021, 2, 22, 12) ? `gfs.${day}/${hour}` : `gfs.${day}/${hour}/atmos`;
    return `${BUCKET_URL}/${folder}/gfs.t${hour}z.pgrb2.0p25.f${pad(forecastHour, 3)}`;
};

/**
 * one field of the run's file, by its name and level as the .idx file has them (i.e. UGRD, "250 mb"), the value at the instant (a forecast may also hold an average over its hours, i.e. "0-3 hour ave fcst")
 */
const fetchField = async (url, index, name, level) => {
    const lines = index.trim().split('\n');
    const i = lines.findIndex(line => line.split(':')[3] === name && line.split(':')[4] === level && !line.split(':')[5].includes(' ave '));
    if (i < 0) {
        throw new Error(`${name} at ${level} not in ${url}.idx`);
    }
    const start = Number(lines[i].split(':')[1]);
    const end = i + 1 < lines.length ? Number(lines[i + 1].split(':')[1]) - 1 : undefined;
    const data = await fetchOk(url, { Range: `bytes=${start}-${end ?? ''}` }, response => response.arrayBuffer());
    return decodeGrib2(Buffer.from(data));
};

/**
 * the wind and the reflectivity of one instant (on the 3 hour steps) as the image described at the top, from its run or, ahead 6, from the run before
 */
const fetchStep = async (time, level, withRefc, ahead = 0) => {
    const forecastHour = time.getUTCHours() % 6 + ahead;
    const run = new Date(time.getTime() - forecastHour * 3600000);
    const url = toRunUrl(run, forecastHour);
    const index = await fetchOk(`${url}.idx`, undefined, response => response.text());
    const u = await fetchField(url, index, 'UGRD', `${level} mb`);
    const v = await fetchField(url, index, 'VGRD', `${level} mb`);
    const refc = withRefc ? await fetchField(url, index, 'REFC', 'entire atmosphere') : undefined;

    const { grid } = u;
    for (const field of [u, v, refc].filter(f => f)) {
        const g = field.grid;
        if (g.ni !== 1440 || g.nj !== 721 || g.la1 !== 90 || g.lo1 !== 0 || g.scanning !== 0) {
            throw new Error(`unexpected grid ${JSON.stringify(g)}`);
        }
    }
    const width = 720;
    const height = 361;
    const rgb = Buffer.alloc(width * height * 3);
    let max = 0;
    let maxRefc = 0;
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            // x 0 is lon -180, the grid starts at lon 0
            const i = (y * 2) * grid.ni + ((x * 2 + 720) % grid.ni);
            const o = (y * width + x) * 3;
            rgb[o] = Math.max(0, Math.min(255, Math.round(u.values[i] + OFFSET)));
            rgb[o + 1] = Math.max(0, Math.min(255, Math.round(v.values[i] + OFFSET)));
            max = Math.max(max, Math.hypot(u.values[i], v.values[i]));
            if (!refc) {
                continue;
            }
            // the highest reflectivity of the 3 x 3 points around (lon wraps, lat ends at the poles)
            let dbz = -Infinity;
            for (let dy = -1; dy <= 1; dy++) {
                const row = Math.max(0, Math.min(grid.nj - 1, y * 2 + dy));
                for (let dx = -1; dx <= 1; dx++) {
                    dbz = Math.max(dbz, refc.values[row * grid.ni + ((x * 2 + 720 + dx + grid.ni) % grid.ni)]);
                }
            }
            rgb[o + 2] = Math.max(0, Math.min(255, Math.round(dbz * REFC_SCALE)));
            maxRefc = Math.max(maxRefc, dbz);
        }
    }
    return { png: encodePng(width, height, rgb), max, maxRefc };
};

/**
 * the cloud cover of one instant (on the 3 hour steps) as the image described at the top, from its run or, ahead 6, from the run before
 */
const fetchCloudStep = async (time, ahead = 0) => {
    const forecastHour = time.getUTCHours() % 6 + ahead;
    const run = new Date(time.getTime() - forecastHour * 3600000);
    const url = toRunUrl(run, forecastHour);
    const index = await fetchOk(`${url}.idx`, undefined, response => response.text());
    const fields = [];
    for (const [name, level] of CLOUD_FIELDS) {
        fields.push(await fetchField(url, index, name, level));
    }
    for (const { grid: g } of fields) {
        if (g.ni !== 1440 || g.nj !== 721 || g.la1 !== 90 || g.lo1 !== 0 || g.scanning !== 0) {
            throw new Error(`unexpected grid ${JSON.stringify(g)}`);
        }
    }
    const { ni, nj } = fields[0].grid;
    const width = 720;
    const height = 361;
    const rgb = Buffer.alloc(width * height * 3);
    const means = [0, 0, 0];
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const o = (y * width + x) * 3;
            fields.forEach((field, c) => {
                // the mean of the 3 x 3 points around (lon wraps, lat ends at the poles), cloud edges stay soft rather than aliased
                let sum = 0;
                for (let dy = -1; dy <= 1; dy++) {
                    const row = Math.max(0, Math.min(nj - 1, y * 2 + dy));
                    for (let dx = -1; dx <= 1; dx++) {
                        // x 0 is lon -180, the grid starts at lon 0
                        sum += field.values[row * ni + ((x * 2 + 720 + dx + ni) % ni)];
                    }
                }
                const cover = Math.max(0, Math.min(100, sum / 9));
                rgb[o + c] = Math.round(cover * CLOUD_SCALE);
                means[c] += cover / (width * height);
            });
        }
    }
    return { png: encodePng(width, height, rgb), means };
};

// ---------- steps ----------

/**
 * one step from its run (ahead 0), with a window also from the run before (ahead 6) where its run is not published yet, undefined where neither is
 */
const fetchAvailable = async (fetchAt, time, window) => {
    for (const ahead of window ? [0, 6] : [0]) {
        try {
            return { ...(await fetchAt(time, ahead)), ahead };
        } catch (e) {
            if (!window || e.status !== 404) {
                throw e;
            }
        }
    }
    return undefined;
};

/**
 * the steps from the start of the window on, the images of the others deleted, and any image in dir that none of the steps lists
 */
const pruneSteps = (dir, steps, from) => {
    const kept = steps.filter(s => Date.parse(s.time) >= from);
    const files = new Set(kept.map(s => s.file));
    for (const file of fs.readdirSync(dir)) {
        if (/^gfs-\d{10}\.png$/.test(file) && !files.has(file)) {
            fs.unlinkSync(path.join(dir, file));
        }
    }
    console.log(`${steps.length - kept.length} steps before ${new Date(from).toISOString()} removed`);
    return kept;
};

/**
 * every step from to to into the index (its steps changed in place): fetched by fetchAt(time, ahead) where the image is missing or complete(listed entry or undefined) is false, listed as entry(time, file, ahead),
 * with a window a failed step is reported and left out, the count of failures returned
 */
const fetchSteps = async ({ from, to, step, force, window }, dir, index, complete, fetchAt, describe, entry) => {
    let failed = 0;
    for (let t = from; t <= to; t += step) {
        const time = new Date(t);
        const file = `gfs-${toStamp(time)}.png`;
        const target = path.join(dir, file);
        const listed = index.steps.find(s => s.file === file);
        if (!force && complete(listed) && fs.existsSync(target)) {
            console.log(`${time.toISOString()} present`);
            if (!listed) {
                index.steps.push(entry(time, file, 0));
            }
            continue;
        }
        try {
            const result = await fetchAvailable(fetchAt, time, window);
            if (!result) {
                console.log(`${time.toISOString()} not published yet`);
                continue;
            }
            fs.writeFileSync(target, result.png);
            console.log(`${time.toISOString()} ${(result.png.length / 1024).toFixed(0)} KB${result.ahead ? `, ${result.ahead + time.getUTCHours() % 6} hour forecast of the run before` : ''}, ${describe(result)}`);
            index.steps = index.steps.filter(s => s.file !== file).concat(entry(time, file, result.ahead));
        } catch (e) {
            if (!window) {
                throw e;
            }
            console.error(`${time.toISOString()} failed: ${e.message ?? e}`);
            failed++;
        }
    }
    index.steps.sort((a, b) => a.time.localeCompare(b.time));
    if (window) {
        index.steps = pruneSteps(dir, index.steps, from);
    }
    return failed;
};

/**
 * the cloud cover of every step from to to, into public/clouds/
 */
const mainClouds = async (range) => {
    fs.mkdirSync(CLOUD_DIR, { recursive: true });
    const index = fs.existsSync(CLOUD_INDEX_FILE) ? JSON.parse(fs.readFileSync(CLOUD_INDEX_FILE, 'utf8')) : { steps: [] };
    // an image present but not listed (i.e. a run stopped before the index was written) is taken as it is, one from the run before is fetched again
    const failed = await fetchSteps(range, CLOUD_DIR, index, s => !s?.ahead, (time, ahead) => fetchCloudStep(time, ahead),
        ({ means }) => `mean cover low ${means[0].toFixed(0)} %, middle ${means[1].toFixed(0)} %, high ${means[2].toFixed(0)} %`,
        (time, file, ahead) => ahead ? { time: time.toISOString(), file, ahead } : { time: time.toISOString(), file });
    const out = {
        source: 'NOAA GFS 0.25°, analysis and 3 hour forecast, on AWS Open Data',
        width: 720,
        height: 361,
        scale: CLOUD_SCALE,
        steps: index.steps,
    };
    fs.writeFileSync(CLOUD_INDEX_FILE, JSON.stringify(out, null, 2) + '\n');
    console.log(`${out.steps.length} steps in ${path.relative(process.cwd(), CLOUD_INDEX_FILE)}`);
    return failed;
};

// ---------- main ----------

/**
 * the main level (the one public/wind holds already, else the default)
 */
const toMainLevel = () => fs.existsSync(MAIN_INDEX_FILE) ? JSON.parse(fs.readFileSync(MAIN_INDEX_FILE, 'utf8')).level ?? MAIN_LEVEL : MAIN_LEVEL;

/**
 * the further levels fetched so far (public/wind/levels.json)
 */
const toFurtherLevels = () => fs.existsSync(LEVELS_FILE) ? JSON.parse(fs.readFileSync(LEVELS_FILE, 'utf8')) : [];

const main = async () => {
    const args = process.argv.slice(2);
    let force = false;
    let clouds = false;
    let all = false;
    let level = MAIN_LEVEL;
    let windowDays;
    const times = [];
    for (let i = 0; i < args.length; i++) {
        if (args[i] === '--force') {
            force = true;
        } else if (args[i] === '--clouds') {
            clouds = true;
        } else if (args[i] === '--all') {
            all = true;
        } else if (args[i] === '--level') {
            level = Number(args[++i]);
        } else if (args[i] === '--window') {
            windowDays = Number(args[++i]);
        } else {
            times.push(new Date(args[i]));
        }
    }
    const window = windowDays !== undefined;
    if ((window ? times.length !== 0 || !(windowDays > 0) : times.length < 1 || times.length > 2) || times.some(t => Number.isNaN(t.getTime())) || !Number.isFinite(level)) {
        console.error('usage: npm run fetch:wind -- <from> [<to>] [--level 250] [--clouds | --all] [--force], instants in UTC, i.e. 2025-01-15T00:00Z, or --window <days> in place of the instants');
        process.exit(1);
    }
    const step = STEP_HOURS * 3600000;
    const now = Date.now();
    // with a window from its first whole step to the step after now, so the instant now lies between two steps
    const from = window ? Math.ceil((now - windowDays * 86400000) / step) * step : Math.floor(times[0].getTime() / step) * step;
    const to = window ? Math.floor(now / step) * step + step : Math.ceil((times[1] ?? times[0]).getTime() / step) * step;
    const range = { from, to, step, force, window };
    let failed = 0;
    if (all) {
        const further = toFurtherLevels();
        for (const each of [toMainLevel(), ...(further.length > 0 ? further : FURTHER_LEVELS)]) {
            console.log(`wind at ${each} hPa`);
            failed += await fetchLevel(range, each);
        }
        console.log('clouds');
        failed += await mainClouds(range);
    } else if (clouds) {
        failed += await mainClouds(range);
    } else {
        failed += await fetchLevel(range, level);
    }
    if (failed > 0) {
        console.error(`${failed} steps failed`);
        process.exit(1);
    }
};

/**
 * the wind of a level (with the storms for the main level) of every step from to to, into public/wind/ or public/wind/<level>/
 */
const fetchLevel = async (range, level) => {
    const isMain = level === toMainLevel();
    const TARGET_DIR = isMain ? MAIN_DIR : path.join(MAIN_DIR, String(level));
    const INDEX_FILE = path.join(TARGET_DIR, 'index.json');
    fs.mkdirSync(TARGET_DIR, { recursive: true });
    const index = fs.existsSync(INDEX_FILE) ? JSON.parse(fs.readFileSync(INDEX_FILE, 'utf8')) : { steps: [] };
    if (!isMain) {
        const levels = toFurtherLevels();
        if (!levels.includes(level)) {
            fs.writeFileSync(LEVELS_FILE, JSON.stringify([...levels, level].sort((a, b) => a - b)) + '\n');
        }
    }

    // an image of the main level fetched before the reflectivity was added is fetched again, as is one from the run before
    const complete = isMain ? (s) => s?.refc && !s.ahead : (s) => !s?.ahead;
    const failed = await fetchSteps(range, TARGET_DIR, index, complete, (time, ahead) => fetchStep(time, level, isMain, ahead),
        ({ max, maxRefc }) => `strongest wind ${max.toFixed(0)} m/s${isMain ? `, highest reflectivity ${maxRefc.toFixed(0)} dBZ` : ''}`,
        (time, file, ahead) => ({ time: time.toISOString(), file, ...(isMain ? { refc: true } : {}), ...(ahead ? { ahead } : {}) }));

    const out = {
        source: 'NOAA GFS 0.25°, analysis and 3 hour forecast, on AWS Open Data',
        level,
        width: 720,
        height: 361,
        offset: OFFSET,
        ...(isMain ? { refcScale: REFC_SCALE } : {}),
        steps: index.steps,
    };
    fs.writeFileSync(INDEX_FILE, JSON.stringify(out, null, 2) + '\n');
    console.log(`${out.steps.length} steps in ${path.relative(process.cwd(), INDEX_FILE)}`);
    return failed;
};

main().catch(e => {
    console.error(e.message ?? e);
    process.exit(1);
});

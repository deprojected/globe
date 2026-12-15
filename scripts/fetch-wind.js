'use strict';

/**
 * downloads the wind at one pressure level from the NOAA GFS archive on AWS Open Data (no account needed, from 2021 on)
 * and stores it as small images in public/wind/, with an index the app reads (see WindUtil)
 *
 * usage:
 *   npm run fetch:wind -- 2025-01-15T00:00Z 2025-01-16T06:00Z            // every 3 hours from the first to the last instant (UTC)
 *   npm run fetch:wind -- 2025-01-15T00:00Z 2025-01-16T06:00Z --level 300 // another pressure level in hPa (default 250, about 10.5 km, where airliners cruise)
 *   npm run fetch:wind -- ... --force                                    // download again, also where the image exists
 *
 * each 3 hours is the analysis (f000) of a 6 hourly GFS run or its 3 hour forecast (f003)
 * only the two fields needed (UGRD, VGRD at the level) are downloaded, found by byte range in the run's .idx file, about 600 KB each
 * the fields are on a 0.25° grid, stored at 0.5° (720 x 361, every second point), lon -180..179.5 from the left, lat 90..-90 from the top
 * red holds the eastward wind, green the northward wind, both in m/s plus 128 (0..255, 1 m/s steps), blue is 0
 *
 * public/wind/ is not part of the repo (see .gitignore): the data is fetched for the instants at hand, the app shows the wind layer only where it finds the index
 * https://registry.opendata.aws/noaa-gfs-bdp-pds/
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const BUCKET_URL = 'https://noaa-gfs-bdp-pds.s3.amazonaws.com';
const TARGET_DIR = path.resolve(__dirname, '..', 'public', 'wind');
const INDEX_FILE = path.join(TARGET_DIR, 'index.json');
const STEP_HOURS = 3;
const OFFSET = 128;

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

const fetchOk = async (url, headers) => {
    const response = await fetch(url, { headers });
    if (!response.ok) {
        throw new Error(`${response.status} ${response.statusText}: ${url}`);
    }
    return response;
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

const fetchField = async (url, index, name, level) => {
    const lines = index.trim().split('\n');
    const i = lines.findIndex(line => line.split(':')[3] === name && line.split(':')[4] === `${level} mb`);
    if (i < 0) {
        throw new Error(`${name} at ${level} mb not in ${url}.idx`);
    }
    const start = Number(lines[i].split(':')[1]);
    const end = i + 1 < lines.length ? Number(lines[i + 1].split(':')[1]) - 1 : undefined;
    const response = await fetchOk(url, { Range: `bytes=${start}-${end ?? ''}` });
    return decodeGrib2(Buffer.from(await response.arrayBuffer()));
};

/**
 * the wind of one instant (on the 3 hour steps) as the image described at the top
 */
const fetchStep = async (time, level) => {
    const forecastHour = time.getUTCHours() % 6;
    const run = new Date(time.getTime() - forecastHour * 3600000);
    const url = toRunUrl(run, forecastHour);
    const index = await (await fetchOk(`${url}.idx`)).text();
    const [u, v] = [await fetchField(url, index, 'UGRD', level), await fetchField(url, index, 'VGRD', level)];

    const { grid } = u;
    if (grid.ni !== 1440 || grid.nj !== 721 || grid.la1 !== 90 || grid.lo1 !== 0 || grid.scanning !== 0) {
        throw new Error(`unexpected grid ${JSON.stringify(grid)}`);
    }
    const width = 720;
    const height = 361;
    const rgb = Buffer.alloc(width * height * 3);
    let max = 0;
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            // x 0 is lon -180, the grid starts at lon 0
            const i = (y * 2) * grid.ni + ((x * 2 + 720) % grid.ni);
            const o = (y * width + x) * 3;
            rgb[o] = Math.max(0, Math.min(255, Math.round(u.values[i] + OFFSET)));
            rgb[o + 1] = Math.max(0, Math.min(255, Math.round(v.values[i] + OFFSET)));
            max = Math.max(max, Math.hypot(u.values[i], v.values[i]));
        }
    }
    return { png: encodePng(width, height, rgb), max };
};

// ---------- main ----------

const main = async () => {
    const args = process.argv.slice(2);
    let force = false;
    let level = 250;
    const times = [];
    for (let i = 0; i < args.length; i++) {
        if (args[i] === '--force') {
            force = true;
        } else if (args[i] === '--level') {
            level = Number(args[++i]);
        } else {
            times.push(new Date(args[i]));
        }
    }
    if (times.length < 1 || times.length > 2 || times.some(t => Number.isNaN(t.getTime())) || !Number.isFinite(level)) {
        console.error('usage: npm run fetch:wind -- <from> [<to>] [--level 250] [--force], instants in UTC, i.e. 2025-01-15T00:00Z');
        process.exit(1);
    }
    const step = STEP_HOURS * 3600000;
    const from = Math.floor(times[0].getTime() / step) * step;
    const to = Math.ceil((times[1] ?? times[0]).getTime() / step) * step;

    fs.mkdirSync(TARGET_DIR, { recursive: true });
    const index = fs.existsSync(INDEX_FILE) ? JSON.parse(fs.readFileSync(INDEX_FILE, 'utf8')) : { steps: [] };
    if (index.level !== undefined && index.level !== level) {
        console.error(`public/wind holds the wind at ${index.level} hPa, remove it to fetch another level`);
        process.exit(1);
    }

    for (let t = from; t <= to; t += step) {
        const time = new Date(t);
        const file = `gfs-${toStamp(time)}.png`;
        const target = path.join(TARGET_DIR, file);
        if (!force && fs.existsSync(target)) {
            console.log(`${time.toISOString()} present`);
        } else {
            const { png, max } = await fetchStep(time, level);
            fs.writeFileSync(target, png);
            console.log(`${time.toISOString()} ${(png.length / 1024).toFixed(0)} KB, strongest wind ${max.toFixed(0)} m/s`);
        }
        index.steps = index.steps.filter(s => s.file !== file).concat({ time: time.toISOString(), file });
    }

    index.steps.sort((a, b) => a.time.localeCompare(b.time));
    const out = {
        source: 'NOAA GFS 0.25°, analysis and 3 hour forecast, on AWS Open Data',
        level,
        width: 720,
        height: 361,
        offset: OFFSET,
        steps: index.steps,
    };
    fs.writeFileSync(INDEX_FILE, JSON.stringify(out, null, 2) + '\n');
    console.log(`${out.steps.length} steps in ${path.relative(process.cwd(), INDEX_FILE)}`);
};

main().catch(e => {
    console.error(e.message ?? e);
    process.exit(1);
});

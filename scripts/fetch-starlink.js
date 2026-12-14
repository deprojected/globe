'use strict';

/**
 * downloads current starlink orbital elements (OMM, json format) from celestrak
 * and stores them in public/data/starlink.json, so the app can load them locally
 *
 * usage:
 *   npm run fetch:starlink            // skips the download when the local file is younger than 2 hours
 *   npm run fetch:starlink -- --force // always downloads
 *
 * celestrak asks clients not to download the same data more often than every 2 hours
 * https://celestrak.org/NORAD/documentation/gp-data-formats.php
 */

const fs = require('fs');
const path = require('path');

const SOURCE_URL = 'https://celestrak.org/NORAD/elements/gp.php?GROUP=starlink&FORMAT=json';
const TARGET_FILE = path.resolve(__dirname, '..', 'public', 'data', 'starlink.json');
const MIN_AGE_MS = 2 * 60 * 60 * 1000;

/**
 * the fields required by satellite.js json2satrec (plus name and id for reference)
 */
const KEEP_FIELDS = [
    'OBJECT_NAME',
    'OBJECT_ID',
    'EPOCH',
    'MEAN_MOTION',
    'ECCENTRICITY',
    'INCLINATION',
    'RA_OF_ASC_NODE',
    'ARG_OF_PERICENTER',
    'MEAN_ANOMALY',
    'EPHEMERIS_TYPE',
    'CLASSIFICATION_TYPE',
    'NORAD_CAT_ID',
    'ELEMENT_SET_NO',
    'REV_AT_EPOCH',
    'BSTAR',
    'MEAN_MOTION_DOT',
    'MEAN_MOTION_DDOT',
];

async function main() {

    const force = process.argv.includes('--force');

    if (!force && fs.existsSync(TARGET_FILE)) {
        const ageMs = Date.now() - fs.statSync(TARGET_FILE).mtimeMs;
        if (ageMs < MIN_AGE_MS) {
            console.log(`starlink data is ${Math.round(ageMs / 60000)} minutes old, skipping download (use --force to override)`);
            return;
        }
    }

    console.log(`downloading ${SOURCE_URL}`);
    const response = await fetch(SOURCE_URL, {
        headers: {
            'User-Agent': 'globe-r3f-starlink-fetch/1.0',
            'Accept': 'application/json',
        },
    });
    if (!response.ok) {
        throw new Error(`download failed with status ${response.status} ${response.statusText}`);
    }

    // celestrak answers with plain text (not json) when e.g. the group is unknown or the client is rate limited
    const text = await response.text();
    let records;
    try {
        records = JSON.parse(text);
    } catch (e) {
        throw new Error(`response is not json: ${text.slice(0, 200)}`, { cause: e });
    }
    if (!Array.isArray(records) || records.length === 0) {
        throw new Error('response contains no records');
    }

    const compact = records.map(record => {
        const result = {};
        KEEP_FIELDS.forEach(field => {
            if (record[field] !== undefined) {
                result[field] = record[field];
            }
        });
        return result;
    });

    fs.mkdirSync(path.dirname(TARGET_FILE), { recursive: true });
    fs.writeFileSync(TARGET_FILE, JSON.stringify(compact));

    const sizeKb = Math.round(fs.statSync(TARGET_FILE).size / 1024);
    console.log(`stored ${compact.length} records in ${TARGET_FILE} (${sizeKb} kB)`);

}

main().catch(e => {
    console.error(e.message);
    process.exit(1);
});

/**
 * adds a "mapcolor" property (1..COLORS) to the countries (public/images/custom.geo6.json), so that neighbouring countries never share a value
 * neighbours: countries whose borders come within TOLERANCE degrees of each other (the polygons are simplified, shared borders do not always share vertices)
 * colored with DSATUR (the country with the most differently colored neighbours first), ties among the allowed colors go to the least used one, so the classes are about the same size
 * run again after the countries change: node scripts/add-map-colors.mjs
 *
 * @author deprojected
 * @since 12.12.2026
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const FILE = fileURLToPath(new URL('../public/images/custom.geo6.json', import.meta.url));
const COLORS = 6;
const TOLERANCE = 0.03;

const text = readFileSync(FILE, 'utf8');
const geojson = JSON.parse(text);
const features = geojson.features;

/**
 * the rings of a feature as lists of [lon, lat]
 */
const toRings = geometry => geometry.type === 'Polygon' ? geometry.coordinates : geometry.type === 'MultiPolygon' ? geometry.coordinates.flat() : [];

const rings = features.map(f => toRings(f.geometry));
const boxes = rings.map(rs => {
    const positions = rs.flat();
    const lons = positions.map(p => p[0]);
    const lats = positions.map(p => p[1]);
    return [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)];
});

const overlap = (a, b) => a[0] - TOLERANCE <= b[2] && b[0] - TOLERANCE <= a[2] && a[1] - TOLERANCE <= b[3] && b[1] - TOLERANCE <= a[3];

/**
 * squared distance of point p from segment a b (in degrees, good enough at this tolerance)
 */
const distSq = (p, a, b) => {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const lenSq = dx * dx + dy * dy;
    const t = lenSq > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lenSq)) : 0;
    const ex = a[0] + t * dx - p[0];
    const ey = a[1] + t * dy - p[1];
    return ex * ex + ey * ey;
};

/**
 * true if a vertex of one comes within the tolerance of a border segment of the other
 */
const touches = (i, j) => {
    const tolSq = TOLERANCE * TOLERANCE;
    const near = (from, to) => from.some(ring => ring.some(p => to.some(other => {
        for (let k = 0; k < other.length - 1; k++) {
            if (distSq(p, other[k], other[k + 1]) <= tolSq) {
                return true;
            }
        }
        return false;
    })));
    return near(rings[i], rings[j]) || near(rings[j], rings[i]);
};

const neighbours = features.map(() => new Set());
for (let i = 0; i < features.length; i++) {
    for (let j = i + 1; j < features.length; j++) {
        if (overlap(boxes[i], boxes[j]) && touches(i, j)) {
            neighbours[i].add(j);
            neighbours[j].add(i);
        }
    }
}

// DSATUR
const colors = new Array(features.length).fill(0);
const used = new Array(COLORS + 1).fill(0);
for (let n = 0; n < features.length; n++) {
    let next = -1;
    let bestSat = -1;
    let bestDeg = -1;
    for (let i = 0; i < features.length; i++) {
        if (colors[i]) {
            continue;
        }
        const sat = new Set([...neighbours[i]].map(j => colors[j]).filter(c => c)).size;
        const deg = neighbours[i].size;
        if (sat > bestSat || (sat === bestSat && deg > bestDeg)) {
            next = i;
            bestSat = sat;
            bestDeg = deg;
        }
    }
    const taken = new Set([...neighbours[next]].map(j => colors[j]));
    const allowed = [];
    for (let c = 1; c <= COLORS; c++) {
        if (!taken.has(c)) {
            allowed.push(c);
        }
    }
    if (allowed.length === 0) {
        throw new Error(`no color left for ${features[next].properties.name}`);
    }
    const color = allowed.reduce((best, c) => used[c] < used[best] ? c : best);
    colors[next] = color;
    used[color]++;
}

// written as before, one feature per line, mapcolor after the existing properties
const lines = text.split('\n');
let index = 0;
const out = lines.map(line => {
    if (!line.startsWith('{"type":"Feature"')) {
        return line;
    }
    const feature = JSON.parse(line.replace(/,\s*$/, ''));
    if (feature.properties.iso3cd !== features[index].properties.iso3cd) {
        throw new Error(`feature order differs at ${index}`);
    }
    feature.properties = { ...feature.properties, mapcolor: colors[index] };
    index++;
    return JSON.stringify(feature) + (line.trimEnd().endsWith(',') ? ',' : '');
});
if (index !== features.length) {
    throw new Error(`found ${index} of ${features.length} feature lines`);
}
writeFileSync(FILE, out.join('\n'));

const pairs = neighbours.reduce((sum, s) => sum + s.size, 0) / 2;
console.log(`${features.length} countries, ${pairs} neighbour pairs, classes ${used.slice(1).join(' / ')}`);

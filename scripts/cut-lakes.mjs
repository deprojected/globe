/**
 * makes the largest lakes water like the seas: adds them to the oceans (public/images/oceans.json, with lake: true) and cuts them out of the countries (public/images/custom.geo6.json), which cover them in the original data, as they do the caspian sea
 * so they have a coast, a name and the fill of the oceans, and the borders end at their shores
 * the lakes of natural earth (1:50m, public domain) from MIN_KM2 on, without reservoirs and salt lakes that are dry most of the time, downloaded by the script
 * run again after the countries or the oceans change, a second run changes nothing: node scripts/cut-lakes.mjs
 *
 * @author deprojected
 * @since 30.12.2026
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { difference } from '@turf/difference';
import { featureCollection } from '@turf/helpers';
import { intersect } from '@turf/intersect';

const URL_LAKES = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_lakes.geojson';
const IMAGES = new URL('../public/images/', import.meta.url);
const COUNTRIES = new URL('custom.geo6.json', IMAGES);
const OCEANS = new URL('oceans.json', IMAGES);

const MIN_KM2 = 5000;
/** lake eyre and lake torrens are dry most of the time, the outline of saimaa takes in the land between its many arms */
const LEFT_OUT = ['Lake Eyre North', 'Lake Torrens', 'Lake Saimaa'];
const NAMES = { 'Lago Titicaca': 'Lake Titicaca', 'Lago de Nicaragua': 'Lake Nicaragua' };
/** in square degrees: what rounding leaves along a shore is no overlap, and no piece of a country */
const MIN_OVERLAP = 1e-3;
const MIN_PIECE = 2e-4;

const round = value => Array.isArray(value) ? value.map(round) : Math.round(value * 1e5) / 1e5;
const toPolygons = ({ type, coordinates }) => type === 'Polygon' ? [coordinates] : coordinates;
/** toY: the latitude for square degrees, the sine of it for the true area */
const toRingArea = (ring, toY) => Math.abs(ring.slice(1).reduce((sum, [lon, lat], i) => sum + (lon - ring[i][0]) * (toY(lat) + toY(ring[i][1])) / 2, 0));
const toArea = (polygons, toY = lat => lat) => polygons.reduce((sum, [outer, ...holes]) => sum + toRingArea(outer, toY) - holes.reduce((s, hole) => s + toRingArea(hole, toY), 0), 0);
const toKm2 = geometry => toArea(toPolygons(geometry), lat => Math.sin(lat * Math.PI / 180)) * Math.PI / 180 * 6371 ** 2;

const countries = JSON.parse(readFileSync(COUNTRIES, 'utf8'));
const oceans = JSON.parse(readFileSync(OCEANS, 'utf8'));

if (!oceans.features.some(({ properties }) => properties.lake)) {
    const response = await fetch(URL_LAKES);
    if (!response.ok) {
        throw new Error(`the lakes could not be downloaded: ${response.status}`);
    }
    const { features } = await response.json();
    features.filter(({ properties, geometry }) => ['Lake', 'Alkaline Lake'].includes(properties.featurecla) && !LEFT_OUT.includes(properties.name) && toKm2(geometry) >= MIN_KM2)
        .sort((a, b) => toKm2(b.geometry) - toKm2(a.geometry))
        .forEach(({ properties: { name }, geometry }) => oceans.features.push({
            type: 'Feature',
            properties: { name: NAMES[name] ?? name, scalerank: 3, lake: true },
            geometry: { type: 'MultiPolygon', coordinates: round(toPolygons(geometry)) },
        }));
    writeFileSync(OCEANS, JSON.stringify(oceans));
}

let changed = false;
oceans.features.filter(({ properties }) => properties.lake || properties.name === 'Caspian Sea').forEach(lake => {
    const from = [];
    countries.features.forEach(country => {
        const shared = intersect(featureCollection([country, lake]));
        if (!shared || toArea(toPolygons(shared.geometry)) < MIN_OVERLAP) {
            return;
        }
        const before = toPolygons(country.geometry).length;
        const left = toPolygons(difference(featureCollection([country, lake])).geometry);
        // as in the file, all are multi polygons, tiny islands it had before stay
        const pieces = left.length > before ? left.filter(polygon => toArea([polygon]) >= MIN_PIECE) : left;
        country.geometry = { type: 'MultiPolygon', coordinates: round(pieces) };
        changed = true;
        from.push(`${country.properties.name}${pieces.length !== before ? ` (${before} to ${pieces.length} pieces)` : ''}`);
    });
    console.log(`${lake.properties.name}, ${Math.round(toKm2(lake.geometry))} km²: ${from.join(', ') || 'nothing to cut'}`);
});
if (changed) {
    writeFileSync(COUNTRIES, JSON.stringify(countries));
}

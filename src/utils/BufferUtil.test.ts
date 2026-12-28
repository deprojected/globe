import { IGeoJsonLayerFeature, TGeoJsonLayerGeometry } from '../components/types/IGeoJsonLayer';
import { BufferUtil } from './BufferUtil';
import { GreatCircleUtil, TLonLat } from './GreatCircleUtil';

/**
 * the features of a file of the app, node:fs is imported untyped, since the project has no node types (as in ElevationUtil.test)
 */
const readFeatures = async (file: string): Promise<IGeoJsonLayerFeature[]> => {
    const fs = 'node:fs';
    const { readFileSync } = await import(/* @vite-ignore */ fs);
    return JSON.parse(readFileSync(`public/images/${file}`, 'utf8')).features;
};
const countries = await readFeatures('custom.geo6.json');
const rivers = await readFeatures('rivers.json');
const country = (name: string) => countries.find(f => f.properties.short === name)!.geometry;

const box = (west: number, south: number, east: number, north: number) => [[west, south], [east, south], [east, north], [west, north], [west, south]];

/**
 * the rings at the radius (up to 200 places of each, measuring is slow for large countries), neighbours close to each other, closed
 */
const expectRings = (geometry: TGeoJsonLayerGeometry, radiusKm: number, rings: TLonLat[][]) => {
    rings.forEach(ring => {
        expect(ring[ring.length - 1]).toEqual(ring[0]);
        const every = Math.ceil(ring.length / 200);
        const distances = ring.filter((_, i) => i % every === 0).map(([lon, lat]) => BufferUtil.toRadiusKm(geometry, lon, lat));
        expect(Math.max(...distances.map(d => Math.abs(d - radiusKm)))).toBeLessThan(0.01);
        const steps = ring.slice(1).map(([lon, lat], i) => GreatCircleUtil.toDistanceKm({ lon, lat }, { lon: ring[i][0], lat: ring[i][1] }));
        expect(Math.max(...steps)).toBeLessThan(80);
    });
};

/**
 * how often a ring goes around the axis of the earth
 */
const turns = (ring: TLonLat[]) => Math.round(ring.slice(1).reduce((sum, [lon], i) => sum + ((lon - ring[i][0]) % 360 + 540) % 360 - 180, 0) / 360);

describe('BufferUtil', () => {

    it('measures the distance to points, lines and polygons, none inside of a polygon', () => {
        expect(BufferUtil.toDistanceKm({ type: 'Point', coordinates: [0, 0] }, 90, 0)).toBeCloseTo(Math.PI / 2 * GreatCircleUtil.EARTH_RADIUS_KM, 3);
        const degree = Math.PI / 180 * GreatCircleUtil.EARTH_RADIUS_KM;
        expect(BufferUtil.toDistanceKm({ type: 'LineString', coordinates: [[-10, 0], [10, 0]] }, 3.3, 5)).toBeCloseTo(5 * degree, 3);
        expect(BufferUtil.toDistanceKm({ type: 'LineString', coordinates: [[-10, 0], [10, 0]] }, 15, 0)).toBeCloseTo(5 * degree, 3);
        const withHole: TGeoJsonLayerGeometry = { type: 'Polygon', coordinates: [box(-10, -10, 10, 10), box(-4, -4, 4, 4)] };
        expect(BufferUtil.toDistanceKm(withHole, 7, 0)).toBe(0);
        expect(BufferUtil.toDistanceKm(withHole, 1, 0)).toBeCloseTo(3 * degree, 0);
    });

    it('measures to an edge as it is drawn, along the parallel', () => {
        const border: TGeoJsonLayerGeometry = { type: 'LineString', coordinates: [[-120, 49], [-95, 49]] };
        expect(BufferUtil.toDistanceKm(border, -107.5, 49)).toBeLessThan(0.05);
    });

    it('draws a circle around a point, also over a pole and the antimeridian', () => {
        ([[16, 48], [179.5, -17], [30, 89]] as TLonLat[]).forEach(coordinates => {
            const point: TGeoJsonLayerGeometry = { type: 'Point', coordinates };
            const rings = BufferUtil.toRing(point, 500);
            expect(rings).toHaveLength(1);
            expectRings(point, 500, rings);
        });
    });

    it('goes around a line and a polygon at the radius', () => {
        const line: TGeoJsonLayerGeometry = { type: 'LineString', coordinates: [[0, 40], [10, 50], [20, 45]] };
        const rings = BufferUtil.toRing(line, 200);
        expect(rings).toHaveLength(1);
        expectRings(line, 200, rings);
        [50, 500, 3000].forEach(radius => {
            const around = BufferUtil.toRing(country('Austria'), radius);
            expect(around).toHaveLength(1);
            expectRings(country('Austria'), radius, around);
        });
    });

    it('merges parts that are close and keeps those apart', () => {
        const islands: TGeoJsonLayerGeometry = { type: 'MultiPoint', coordinates: [[0, 0], [4, 0]] };
        expect(BufferUtil.toRing(islands, 200)).toHaveLength(2);
        const merged = BufferUtil.toRing(islands, 300);
        expect(merged).toHaveLength(1);
        expectRings(islands, 300, merged);
    });

    it('follows the corners where two arcs meet', () => {
        const islands: TGeoJsonLayerGeometry = { type: 'MultiPoint', coordinates: [[0, 0], [8, 0]] };
        const [ring] = BufferUtil.toRing(islands, 500);
        // the corner lies between them, at the radius from both
        const corner = Math.max(...ring.filter(([lon]) => Math.abs(lon - 4) < 0.01).map(([, lat]) => lat));
        expect(corner).toBeCloseTo(Math.acos(Math.cos(500 / GreatCircleUtil.EARTH_RADIUS_KM) / Math.cos(4 * Math.PI / 180)) * 180 / Math.PI, 1);
        const middles = ring.slice(1).map(([lon, lat], i) => BufferUtil.toDistanceKm(islands, (lon + ring[i][0]) / 2, (lat + ring[i][1]) / 2));
        expect(Math.max(...middles.map(d => Math.abs(d - 500)))).toBeLessThan(1);
    });

    it('gives the feature itself, straight in lon/lat, without the edges where a dataset cut it', () => {
        expect(BufferUtil.toFeature({ type: 'MultiPoint', coordinates: [[1, 2], [3, 4]] })).toEqual({ points: [[1, 2], [3, 4]], segments: [] });
        // across the antimeridian the short way
        const line = BufferUtil.toFeature({ type: 'LineString', coordinates: [[179.8, 0], [-179.8, 0]] }).segments;
        expect(line).toHaveLength(8);
        line.forEach(([lon]) => expect(Math.abs(lon)).toBeGreaterThan(179.7));
        // a box cut at the antimeridian: three sides are left
        const { points, segments } = BufferUtil.toFeature({ type: 'Polygon', coordinates: [[[170, 0], [180, 0], [180, 10], [170, 10], [170, 0]]] });
        expect(points).toHaveLength(0);
        expect(segments.some(([lonA], i) => i % 2 === 0 && Math.abs(lonA) === 180 && Math.abs(segments[i + 1][0]) === 180)).toBe(false);
        expect(segments).toHaveLength(2 * 300);
        BufferUtil.toFeature(country('Russia')).segments.forEach(([lon, lat]) => expect(Math.abs(lon) <= 180 && Math.abs(lat) <= 90).toBe(true));
    });

    it('goes inside of a polygon with a negative radius, in parts where it is narrow, none where no place is that deep', () => {
        const [austria] = [country('Austria')];
        const inner = BufferUtil.toRing(austria, -30);
        expect(inner.length).toBeGreaterThan(0);
        expectRings(austria, -30, inner);
        inner.flat().forEach(([lon, lat]) => expect(BufferUtil.toDistanceKm(austria, lon, lat)).toBe(0));
        expect(BufferUtil.hasRing(austria, -30)).toBe(true);
        expect(BufferUtil.hasRing(austria, -500)).toBe(false);
        // two rooms with a narrow door
        const rooms: TGeoJsonLayerGeometry = { type: 'Polygon', coordinates: [[[0, 0], [10, 0], [10, 4], [12, 4], [12, 0], [22, 0], [22, 10], [12, 10], [12, 6], [10, 6], [10, 10], [0, 10], [0, 0]]] };
        expect(BufferUtil.toRing(rooms, -60)).toHaveLength(1);
        expect(BufferUtil.toRing(rooms, -300)).toHaveLength(2);
        // around a hole too
        const holed: TGeoJsonLayerGeometry = { type: 'Polygon', coordinates: [box(-10, -10, 10, 10), box(-3, -3, 3, 3)] };
        const around = BufferUtil.toRing(holed, -200);
        expect(around).toHaveLength(2);
        expectRings(holed, -200, around);
        expect(BufferUtil.toRing({ type: 'LineString', coordinates: [[0, 0], [10, 0]] }, -100)).toHaveLength(0);
    });

    it('measures inside of a polygon to its real border, not to where a dataset cut it', () => {
        // two halves that meet at the antimeridian, as in Russia
        const halves: TGeoJsonLayerGeometry = { type: 'MultiPolygon', coordinates: [[box(170, 0, 180, 10)], [box(-180, 0, -170, 10)]] };
        expect(BufferUtil.toRadiusKm(halves, 180, 5)).toBeCloseTo(-5 * 111.19, 0);
        const inner = BufferUtil.toRing(halves, -200);
        expect(inner).toHaveLength(1);
        expectRings(halves, -200, inner);
        // closed along the pole
        const cap: TGeoJsonLayerGeometry = { type: 'Polygon', coordinates: [[[-180, -90], [-180, -70], [-90, -70], [0, -70], [90, -70], [180, -70], [180, -90], [-180, -90]]] };
        const around = BufferUtil.toRing(cap, -500);
        expect(around).toHaveLength(1);
        expect(Math.abs(turns(around[0]))).toBe(1);
        expectRings(cap, -500, around);
    });

    it('leaves a hole where the inside is farther away, until the radius fills it', () => {
        const withHole: TGeoJsonLayerGeometry = { type: 'Polygon', coordinates: [box(-10, -10, 10, 10), box(-4, -4, 4, 4)] };
        const rings = BufferUtil.toRing(withHole, 200);
        expect(rings).toHaveLength(2);
        expectRings(withHole, 200, rings);
        expect(BufferUtil.toRing(withHole, 600)).toHaveLength(1);
    });

    it('closes across the antimeridian and around a pole', () => {
        const strait: TGeoJsonLayerGeometry = { type: 'Polygon', coordinates: [box(175, 0, 185, 5).map(([lon, lat]) => [lon > 180 ? lon - 360 : lon, lat])] };
        const across = BufferUtil.toRing(strait, 300);
        expect(across).toHaveLength(1);
        expect(turns(across[0])).toBe(0);
        expectRings(strait, 300, across);
        const around = BufferUtil.toRing(country('Antarctica'), 500);
        expectRings(country('Antarctica'), 500, around);
        expect(around.filter(ring => Math.abs(turns(ring)) === 1)).toHaveLength(1);
    });

    it.each([['Russia', 100], ['Russia', 1000], ['Canada', 100], ['Canada', 1000]] as [string, number][])('draws %s at %i km', (name, radius) => {
        const rings = BufferUtil.toRing(country(name), radius);
        expect(rings.length).toBeGreaterThan(0);
        expectRings(country(name), radius, rings);
    });

    it('draws a preview with fewer places', () => {
        const count = (rings: TLonLat[][]) => rings.reduce((sum, ring) => sum + ring.length, 0);
        expect(count(BufferUtil.toRing(country('Canada'), 1000, true))).toBeLessThan(count(BufferUtil.toRing(country('Canada'), 1000)) / 2);
    });

    it('has no outline once it covers the earth', () => {
        expect(BufferUtil.toRing(country('Russia'), 19000)).toHaveLength(0);
    });

    it('joins the parts of a river whose ends meet, not another river of the same name', () => {
        const line = (name: string, coordinates: number[][]): IGeoJsonLayerFeature => ({ geometry: { type: 'LineString', coordinates }, properties: { name } });
        const upper = line('Colorado', [[0, 0], [1, 0]]);
        const middle = line('Colorado', [[1, 0.001], [2, 0]]);
        const lower = line('Colorado', [[3, 0], [2, 0]]);
        const features = [upper, middle, lower, line('Colorado', [[50, 0], [51, 0]]), line('Gila', [[1, 0], [1, 1]])];
        expect(BufferUtil.toSourceGeometry(features, upper, 'name')).toEqual({ type: 'MultiLineString', coordinates: [upper, middle, lower].map(f => f.geometry.type === 'LineString' ? f.geometry.coordinates : []) });
        expect(BufferUtil.toSourceGeometry(features, features[3], 'name')).toBe(features[3].geometry);
        const colorados = rivers.filter(f => f.properties.name === 'Colorado');
        expect(colorados.map(f => BufferUtil.toSourceGeometry(rivers, f, 'name').type === 'MultiLineString').filter(joined => joined).length).toBeGreaterThanOrEqual(2);
    });

    it('takes the whole feature of a polygon', () => {
        const france = countries.find(f => f.properties.short === 'France')!;
        expect(BufferUtil.toSourceGeometry(countries, france, 'short')).toBe(france.geometry);
    });

    it('puts places in between, the short way across the antimeridian', () => {
        const dense = BufferUtil.toDense([[179.8, 0], [-179.8, 0], [-179.8, 0.05]]);
        expect(dense[0]).toEqual([179.8, 0]);
        expect(dense.length).toBeGreaterThanOrEqual(6);
        expect(dense.every(([lon]) => Math.abs(lon) >= 179.79 && Math.abs(lon) <= 180)).toBe(true);
        expect(dense[dense.length - 1]).toEqual([-179.8, 0.05]);
    });

    it('rounds a picked radius', () => {
        expect([0.2, 7.4, 63, 344, 1234].map(BufferUtil.roundRadius)).toEqual([1, 7, 65, 340, 1250]);
        // inside towards the border
        expect([-0.2, -7.6, -64, -349].map(BufferUtil.roundRadius)).toEqual([-1, -7, -60, -340]);
    });

    it('adds, changes and removes radii, in order and each once', () => {
        const buffer = BufferUtil.create('Vienna', { type: 'Point', coordinates: [16.37, 48.21] }, 500);
        const more = BufferUtil.addRadius(BufferUtil.addRadius(buffer, 1000)!, 100)!;
        expect(more.radiiKm).toEqual([100, 500, 1000]);
        expect(BufferUtil.formatRadii(more.radiiKm)).toBe('100 · 500 · 1,000 km');
        expect(BufferUtil.addRadius(more, 500)).toBeUndefined();
        expect(BufferUtil.changeRadius(more, 100, 700)?.radiiKm).toEqual([500, 700, 1000]);
        expect(BufferUtil.changeRadius(more, 100, 1000)).toBeUndefined();
        expect(BufferUtil.removeRadius(more, 500).radiiKm).toEqual([100, 1000]);
        // negative ones only for an area
        const area = BufferUtil.create('a', { type: 'Polygon', coordinates: [box(0, 0, 10, 10)] }, 500);
        expect(BufferUtil.addRadius(area, -100)!.radiiKm).toEqual([-100, 500]);
        expect(BufferUtil.formatRadii([-1100, 500])).toBe('−1,100 · 500 km');
        expect([-5, 0, 7].map(radius => BufferUtil.clampRadius(radius, area.source))).toEqual([-5, 1, 7]);
        expect(BufferUtil.clampRadius(-5, { type: 'Point', coordinates: [0, 0] })).toBe(1);
        // the source stays the same object, what is worked out for it is kept
        expect(more.source).toBe(buffer.source);
    });

    it('drops what is not usable when stored buffers are read', () => {
        const buffer = BufferUtil.create('Vienna', { type: 'Point', coordinates: [16.37, 48.21] }, 100);
        expect(BufferUtil.sanitize(JSON.parse(JSON.stringify(buffer)))).toEqual(buffer);
        expect(BufferUtil.sanitize({ ...buffer, radiiKm: [500, 'x', 100, 500, -3, null] })?.radiiKm).toEqual([100, 500]);
        expect(BufferUtil.sanitize({ ...buffer, radiiKm: [] })).toBeUndefined();
        expect(BufferUtil.sanitize({ ...buffer, source: { type: 'Polygon', coordinates: [[1, 2]] } })).toBeUndefined();
        expect(BufferUtil.sanitize({ ...buffer, source: { type: 'toString', coordinates: [] } })).toBeUndefined();
        expect(BufferUtil.sanitize(null)).toBeUndefined();
    });

});

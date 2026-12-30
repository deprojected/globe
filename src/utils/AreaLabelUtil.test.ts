import { IGeoJsonLayerFeature } from '../components/types/IGeoJsonLayer';
import { AreaLabelUtil } from './AreaLabelUtil';

const polygon = (...rings: number[][][]): IGeoJsonLayerFeature => ({ geometry: { type: 'Polygon', coordinates: rings }, properties: {} });

describe('AreaLabelUtil', () => {

    it('finds the point farthest from the outline', () => {
        // a square: its center
        const square = AreaLabelUtil.polylabel([[[0, 0], [10, 0], [10, 10], [0, 10]]], 0.01);
        expect(square.x).toBeCloseTo(5, 1);
        expect(square.y).toBeCloseTo(5, 1);
        expect(square.distance).toBeCloseTo(5, 1);
        // an L shape with legs 2 wide: by the inner corner, where a circle a bit larger than the legs fits, not at the centroid
        const l = AreaLabelUtil.polylabel([[[0, 0], [10, 0], [10, 2], [2, 2], [2, 10], [0, 10]]], 0.001);
        expect(l.distance).toBeCloseTo(2 * Math.SQRT2 / (1 + Math.SQRT2), 2);
        expect(l.x).toBeLessThan(2);
        expect(l.y).toBeLessThan(2);
        // a square with a hole in the middle: off the hole
        const ring = AreaLabelUtil.polylabel([[[0, 0], [10, 0], [10, 10], [0, 10]], [[3, 3], [7, 3], [7, 7], [3, 7]]], 0.01);
        expect(ring.distance).toBeGreaterThan(1);
        expect(Math.abs(ring.x - 5) > 2 || Math.abs(ring.y - 5) > 2).toBe(true);
    });

    it('anchors a name deep in the largest polygon of a feature, with its area and width', () => {
        const feature: IGeoJsonLayerFeature = {
            geometry: { type: 'MultiPolygon', coordinates: [[[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]], [[[20, -5], [40, -5], [40, 5], [20, 5], [20, -5]]]] },
            properties: {},
        };
        const anchor = AreaLabelUtil.toAnchor(feature)!;
        expect(anchor.lon).toBeCloseTo(30, 0);
        expect(anchor.lat).toBeCloseTo(0, 0);
        // about 20° by 10° at the equator
        expect(anchor.areaKm2 / (20 * 10 * 111.195 * 111.195)).toBeCloseTo(1, 1);
        expect(anchor.widthKm / (20 * 111.195)).toBeCloseTo(1, 1);
        expect(AreaLabelUtil.toAnchor({ geometry: { type: 'Point', coordinates: [1, 2] }, properties: {} })).toBeUndefined();
    });

    it('moves a name towards the middle of its polygon\'s width, as far as it keeps enough room', () => {
        // a wide band with a tall block on its west end: the deepest point is in the block, the name moves east along the band
        const anchor = AreaLabelUtil.toAnchor(polygon([[0, 0], [40, 0], [40, 8], [10, 8], [10, 20], [0, 20], [0, 0]]))!;
        const middle = (anchor.westLon + anchor.eastLon) / 2;
        expect(anchor.lon).toBeGreaterThan(10);
        expect(Math.abs(anchor.lon - middle)).toBeLessThan(2);
        // a block with a thin spit to the east: the middle of the width is on the spit, the name stays where it has room
        const spit = AreaLabelUtil.toAnchor(polygon([[0, 0], [10, 0], [10, 4.5], [60, 4.5], [60, 5.5], [10, 5.5], [10, 10], [0, 10], [0, 0]]))!;
        expect(spit.lon).toBeLessThan(10);
    });

    it('gives a polygon the water beside it, up to the next coast, not where a neighbor shares its border', () => {
        const features = [
            // a coastal country, sea to its west, a neighbor to its east
            polygon([[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]),
            polygon([[10, 0], [20, 0], [20, 10], [10, 10], [10, 0]]),
            // land across a narrow sea to the west, 4° away
            polygon([[-14, 0], [-4, 0], [-4, 10], [-14, 10], [-14, 0]]),
            // an island far from anything else
            polygon([[100, 0], [102, 0], [102, 2], [100, 2], [100, 0]]),
        ];
        const [coastal, neighbor, across, island] = AreaLabelUtil.toAnchors(features);
        const kmPerDeg = (lat: number) => 111.195 * Math.cos(lat * Math.PI / 180);
        expect(coastal!.waterKm / kmPerDeg(coastal!.lat)).toBeCloseTo(4, 1);
        // the neighbor: no water on its west (the shared border), none on its east either (the next coast is the land across, a full turn away, capped)
        expect(neighbor!.waterKm / kmPerDeg(neighbor!.lat)).toBeCloseTo(10, 1);
        expect(across!.waterKm / kmPerDeg(across!.lat)).toBeCloseTo(4 + 10, 1);
        // at most its own width on either side
        expect(island!.waterKm / kmPerDeg(island!.lat)).toBeCloseTo(2 * 2, 1);
    });

    it('keeps a polygon across the antimeridian whole', () => {
        const anchor = AreaLabelUtil.toAnchor(polygon([[170, -10], [-170, -10], [-170, 10], [170, 10], [170, -10]]))!;
        expect(Math.abs(Math.abs(anchor.lon) - 180)).toBeLessThan(1);
        expect(anchor.widthKm / (20 * 111.195)).toBeCloseTo(1, 1);
    });

    it('wraps long names into balanced lines', () => {
        expect(AreaLabelUtil.toLines('France')).toEqual(['FRANCE']);
        expect(AreaLabelUtil.toLines('United States')).toEqual(['UNITED STATES']);
        expect(AreaLabelUtil.toLines('Democratic Republic of the Congo')).toEqual(['DEMOCRATIC', 'REPUBLIC OF', 'THE CONGO']);
        expect(AreaLabelUtil.toLines('Bosnia and Herzegovina')).toEqual(['BOSNIA AND', 'HERZEGOVINA']);
        expect(AreaLabelUtil.toLines('  ')).toEqual([]);
    });

    it('finds other places well inside a polygon, spread apart, the deepest first', () => {
        // a wide rectangle: the middle first, others along it
        const anchors = AreaLabelUtil.toAnchorCandidates(polygon([[0, 0], [40, 0], [40, 10], [0, 10], [0, 0]]));
        expect(anchors[0].lon).toBeCloseTo(20, 0);
        expect(anchors.length).toBeGreaterThan(1);
        expect(anchors.length).toBeLessThanOrEqual(AreaLabelUtil.ALTERNATIVE_COUNT);
        anchors.slice(1).forEach(anchor => {
            expect(anchor.lat).toBeGreaterThan(0);
            expect(anchor.lat).toBeLessThan(10);
            expect(anchor.widthKm).toBeGreaterThan(0);
        });
        expect(new Set(anchors.map(anchor => `${anchor.lon.toFixed(1)},${anchor.lat.toFixed(1)}`)).size).toBe(anchors.length);
        expect(AreaLabelUtil.toAnchorCandidates({ geometry: { type: 'Point', coordinates: [1, 2] }, properties: {} })).toEqual([]);
    });

    it('sizes letters by area, fits them to the width, and leaves out names that would get too small', () => {
        const size = 400;
        const large = { lon: 0, lat: 0, areaKm2: 1e7, widthKm: 5000, waterKm: 0, westLon: 0, eastLon: 0 };
        expect(AreaLabelUtil.toLetterHeight(large, size, 5)).toBe(size);
        const middle = { lon: 0, lat: 0, areaKm2: 1e6, widthKm: 5000, waterKm: 0, westLon: 0, eastLon: 0 };
        expect(AreaLabelUtil.toLetterHeight(middle, size, 5)).toBeCloseTo(size * 0.5);
        const small = { lon: 0, lat: 0, areaKm2: 1e4, widthKm: 5000, waterKm: 0, westLon: 0, eastLon: 0 };
        expect(AreaLabelUtil.toLetterHeight(small, size, 5)).toBeCloseTo(size * AreaLabelUtil.MIN_SIZE_SHARE);
        // narrow: smaller to fit, then left out
        const narrow = { lon: 0, lat: 0, areaKm2: 1e7, widthKm: 1000, waterKm: 0, westLon: 0, eastLon: 0 };
        expect(AreaLabelUtil.toLetterHeight(narrow, size, 5)).toBeCloseTo(1000 * AreaLabelUtil.FIT_SHARE / 5);
        expect(AreaLabelUtil.toLetterHeight({ ...narrow, widthKm: 200 }, size, 5)).toBeUndefined();
        // the water beside it gives room
        expect(AreaLabelUtil.toLetterHeight({ ...narrow, widthKm: 200, waterKm: 400 }, size, 5)).toBeCloseTo((200 * AreaLabelUtil.FIT_SHARE + 400) / 5);
    });

});

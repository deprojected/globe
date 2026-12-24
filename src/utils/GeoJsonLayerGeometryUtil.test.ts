import { GeoJsonLayerGeometryUtil } from './GeoJsonLayerGeometryUtil';

describe('GeoJsonLayerGeometryUtil', () => {

    it('leaves out outline edges along a pole, keeps those near it that cross the parallels', () => {
        const raster = { width: 4, height: 2, values: new Array(8).fill(0) };
        const outlineLats = (ring: number[][]) => {
            const { lines } = GeoJsonLayerGeometryUtil.build([{ geometry: { type: 'Polygon', coordinates: [ring] }, properties: {} }], raster);
            return Array.from(lines.lats);
        };
        // a square touching the north pole (as the polar squares of mgrs): its edges toward the pole are kept, the edge along the pole is not drawn
        const nearPole = outlineLats([[-180, 89.6], [-135, 89.4], [-90, 89.6], [-90, 90], [-180, 90], [-180, 89.6]]);
        expect(Math.max(...nearPole)).toBeGreaterThan(89.9);
        // antarctica closed along the pole, the edge along -90 is not drawn
        const closed = outlineLats([[-180, -84], [0, -70], [180, -84], [180, -90], [-180, -90], [-180, -84]]);
        expect(Math.min(...closed)).toBeGreaterThan(-90 + 1e-6);
    });

    it('closes a ring running around a pole along the pole', () => {
        // a coast around the south pole, crossing the antimeridian
        const { ring, poleClosed } = GeoJsonLayerGeometryUtil.toRing([[170, -70], [-170, -70], [-90, -72], [0, -70], [90, -68], [170, -70]]);
        expect(poleClosed).toBe(true);
        expect(ring.slice(-2).map(([, lat]) => lat)).toEqual([-90, -90]);
    });

    it('takes a ring with an edge all the way around as it is, a band around the pole stays a band', () => {
        // the southern ocean: 60°S all the way around, the coast below it
        const band = [[180, -60], [180, -70], [90, -68], [0, -70], [-90, -72], [-180, -70], [-180, -60], [180, -60]];
        const { ring, poleClosed } = GeoJsonLayerGeometryUtil.toRing(band);
        expect(poleClosed).toBe(false);
        expect(ring).toEqual(band.slice(0, -1));
        expect(Math.min(...ring.map(([, lat]) => lat))).toBe(-72);
    });

    it('takes a ring cut along the antimeridian as it is, also with its long edges in pieces', () => {
        // the southern ocean as natural earth has it: 60°S in two long edges (no single one all the way around), the coast below it
        const band = [[-100, -72], [-180, -72], [-180, -60], [-60, -60], [-45, -61], [180, -60], [180, -72], [90, -68], [0, -70], [-100, -72]];
        const { ring, poleClosed } = GeoJsonLayerGeometryUtil.toRing(band);
        expect(poleClosed).toBe(false);
        expect(ring).toEqual(band.slice(0, -1));
    });

    it('draws a border two polygons share once, with the polygon that comes first', () => {
        const raster = { width: 4, height: 2, values: new Array(8).fill(0) };
        const square = (lon: number) => ({ geometry: { type: 'Polygon' as const, coordinates: [[[lon, 0], [lon + 10, 0], [lon + 10, 10], [lon, 10], [lon, 0]]] }, properties: {} });
        /**
         * the features of the segments along lon 10 (both ends on it), and the count of all segments
         */
        const along = (features: ReturnType<typeof square>[]) => {
            const { lines } = GeoJsonLayerGeometryUtil.build(features, raster);
            const owners: number[] = [];
            for (let i = 0; i < lines.lons.length; i += 2) {
                if (Math.abs(lines.lons[i] - 10) < 1e-9 && Math.abs(lines.lons[i + 1] - 10) < 1e-9) {
                    owners.push(lines.features[i]);
                }
            }
            return { owners, segments: lines.lons.length / 2 };
        };
        const alone = along([square(0)]);
        const both = along([square(0), square(10)]);
        // the shared edge as often as with the first square alone, all of it the first square's
        expect(both.owners.length).toBe(alone.owners.length);
        expect(both.owners.every(feature => feature === 0)).toBe(true);
        expect(both.segments).toBe(2 * alone.segments - alone.owners.length);
        // the second one first: it wins the border
        expect(along([square(10), square(0)]).owners.every(feature => feature === 0)).toBe(true);
    });

    it('takes an edge shifted by a full turn as the same edge', () => {
        const raster = { width: 4, height: 2, values: new Array(8).fill(0) };
        // the second square written with longitudes a turn further east
        const a = { geometry: { type: 'Polygon' as const, coordinates: [[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]] }, properties: {} };
        const b = { geometry: { type: 'Polygon' as const, coordinates: [[[370, 0], [380, 0], [380, 10], [370, 10], [370, 0]]] }, properties: {} };
        const single = GeoJsonLayerGeometryUtil.build([a], raster).lines.lons.length;
        expect(GeoJsonLayerGeometryUtil.build([a, b], raster).lines.lons.length).toBeLessThan(2 * single);
    });

});

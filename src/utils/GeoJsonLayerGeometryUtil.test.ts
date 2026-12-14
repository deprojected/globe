import { GeoJsonLayerGeometryUtil } from './GeoJsonLayerGeometryUtil';

describe('GeoJsonLayerGeometryUtil', () => {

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

});

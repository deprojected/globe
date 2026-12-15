import { AreaLabelUtil } from './AreaLabelUtil';
import { MgrsUtil } from './MgrsUtil';

describe('MgrsUtil', () => {

    it('puts the central meridian at the false easting and the equator at northing 0', () => {
        const utm = MgrsUtil.toUtm(3, 0);
        expect(utm.zone).toBe(31);
        expect(utm.easting).toBeCloseTo(500000, 3);
        expect(utm.northing).toBeCloseTo(0, 3);
    });

    it('scales the central meridian by 0.9996, about 10 000 km from the equator to the pole', () => {
        // the meridian arc of wgs84 from the equator to 45°N is 4 984 944.4 m
        expect(MgrsUtil.toUtm(3, 45).northing).toBeCloseTo(4984944.4 * 0.9996, 0);
    });

    it.each([
        [2.2944813, 48.8583701],
        [-74.0445, 40.6892],
        [151.2153, -33.8568],
        [-179.5, -45],
        [10.5, 60.5],
        [20, 78],
    ])('goes there and back at %d, %d', (lon, lat) => {
        const [lon2, lat2] = MgrsUtil.fromUtm(MgrsUtil.toUtm(lon, lat));
        expect(lon2).toBeCloseTo(lon, 8);
        expect(lat2).toBeCloseTo(lat, 8);
    });

    it('names the 100 km square and the reference (eiffel tower, 31U DQ 48251 11932)', () => {
        expect(MgrsUtil.toReference(2.2944813, 48.8583701, 1000)).toBe('31UDQ4811');
        expect(MgrsUtil.toReference(2.2944813, 48.8583701, 100000)).toBe('31UDQ');
    });

    it('shifts the row letters of even zones by five', () => {
        // at the equator the rows of odd zones start at A, of even zones at F
        expect(MgrsUtil.toSquareId({ zone: 31, south: false, easting: 450000, northing: 50000 })).toBe('DA');
        expect(MgrsUtil.toSquareId({ zone: 32, south: false, easting: 450000, northing: 50000 })).toBe('MF');
        expect(MgrsUtil.toSquareId({ zone: 33, south: false, easting: 450000, northing: 50000 })).toBe('VA');
    });

    it('keeps the exceptions of norway and svalbard', () => {
        expect(MgrsUtil.toZone(5, 60)).toBe(32);
        expect(MgrsUtil.toZone(2, 60)).toBe(31);
        expect(MgrsUtil.toZone(10, 78)).toBe(33);
        expect(MgrsUtil.toZone(25, 78)).toBe(35);
        const ids = MgrsUtil.toGridZones().map(z => z.id);
        expect(ids).not.toContain('32X');
        expect(ids).toContain('33X');
        // 60 zones in 20 bands, less the three missing in band X, and the four polar zones
        expect(ids.length).toBe(60 * 20 - 3 + 4);
    });

    it('names the bands and the polar regions', () => {
        expect(MgrsUtil.toBand(-80)).toBe('C');
        expect(MgrsUtil.toBand(0)).toBe('N');
        expect(MgrsUtil.toBand(83)).toBe('X');
        expect(MgrsUtil.toBand(85)).toBeUndefined();
        expect(MgrsUtil.toReference(-10, 86, 100000)).toMatch(/^Y[A-Z]{2}$/);
        expect(MgrsUtil.toReference(10, -85, 100000)).toMatch(/^B[A-Z]{2}$/);
    });

    it('chooses coarser cells for a larger view', () => {
        const europe = { west: -10, east: 30, south: 35, north: 60 };
        const city = { west: 2, east: 2.6, south: 48.6, north: 49.1 };
        expect(MgrsUtil.toLevel(10, europe)).toBe('zone');
        expect(MgrsUtil.toLevel(1, europe)).toBe('100km');
        expect(MgrsUtil.toLevel(0.05, city)).toBe('10km');
        // fine enough on screen, but far too many cells
        expect(MgrsUtil.toLevel(0.05, europe)).toBe('100km');
    });

    it('makes the 100 km squares of a view inside their grid zones', () => {
        const features = MgrsUtil.toFeatures('100km', { west: 1, east: 4, south: 48, north: 50 });
        const ids = features.map(f => f.properties[MgrsUtil.MGRS_FIELD]);
        expect(ids).toContain('31UDQ');
        // each cell stays within its grid zone (31U: 0°E to 6°E, 48°N to 56°N)
        features.filter(f => String(f.properties[MgrsUtil.MGRS_FIELD]).startsWith('31U')).forEach(f => {
            const ring = f.geometry.type === 'Polygon' ? f.geometry.coordinates[0] : [];
            ring.forEach(([lon, lat]) => {
                expect(lon).toBeGreaterThanOrEqual(-1e-9);
                expect(lon).toBeLessThanOrEqual(6 + 1e-9);
                expect(lat).toBeGreaterThanOrEqual(48 - 1e-9);
            });
        });
        expect(features.length).toBeLessThan(MgrsUtil.MAX_CELLS);
    });

    it('makes the 10 km squares named by their digits', () => {
        const features = MgrsUtil.toFeatures('10km', { west: 2.2, east: 2.4, south: 48.8, north: 48.9 });
        const eiffel = features.find(f => f.properties[MgrsUtil.MGRS_FIELD] === '31UDQ41');
        expect(eiffel?.properties[MgrsUtil.ID_FIELD]).toBe('41');
    });

    it('puts the poles at 2000 km east and north, at the scale of ups', () => {
        const pole = MgrsUtil.toUps(0, 90);
        expect(pole.easting).toBeCloseTo(2000000, 3);
        expect(pole.northing).toBeCloseTo(2000000, 3);
        // 0.01° from the pole: the meridian's radius of curvature at the pole is a / sqrt(1 - e²) = 6399593.63 m, times 0.994
        const near = MgrsUtil.toUps(0, 89.99);
        expect(2000000 - near.northing).toBeCloseTo(6399593.63 * 0.01 * Math.PI / 180 * 0.994, 1);
        // east of the pole the easting grows, in the south the meridian of 180° lies to the south
        expect(MgrsUtil.toUps(90, 89).easting).toBeGreaterThan(2000000);
        expect(MgrsUtil.toUps(180, -89).northing).toBeLessThan(2000000);
    });

    it('takes ups positions back to longitude and latitude', () => {
        for (const [lon, lat] of [[0, 85], [-135, 87.5], [170, 84], [-45, -80], [120, -88.8], [-179.5, -84]]) {
            const [lonBack, latBack] = MgrsUtil.fromUps(MgrsUtil.toUps(lon, lat));
            expect(lonBack).toBeCloseTo(lon, 9);
            expect(latBack).toBeCloseTo(lat, 9);
        }
        expect(MgrsUtil.fromUps({ north: true, easting: 2000000, northing: 2000000 })[1]).toBe(90);
    });

    it('names the polar squares', () => {
        expect(MgrsUtil.toReference(0, 90)).toBe('ZAH0000000000');
        expect(MgrsUtil.toReference(0, -90)).toBe('BAN0000000000');
        // as on the map of the north polar region: along 0° from 84°N, row A, then B
        expect(MgrsUtil.toReference(0.5, 84.2, 100000)).toBe('ZAA');
        expect(MgrsUtil.toReference(-0.5, 85, 100000)).toBe('YZB');
        // the columns west of the pole start with R at 84°N on 90°W, the rows below the pole with G
        expect(MgrsUtil.toReference(-89, 84.5, 100000)).toBe('YRG');
        expect(MgrsUtil.toReference(-91, 84.5, 100000)).toBe('YRH');
    });

    it('makes the polar squares, clipped to their zone', () => {
        // the squares of band X below 84°N touch the extent too, only the polar ones here
        const features = MgrsUtil.toFeatures('100km', { west: -180, east: 180, south: 84, north: 90 }).filter(f => /^[YZ]/.test(String(f.properties[MgrsUtil.MGRS_FIELD])));
        const ids = features.map(f => String(f.properties[MgrsUtil.ID_FIELD]));
        expect(ids).toEqual(expect.arrayContaining(['ZH', 'ZG', 'AH', 'AG', 'YA', 'AA', 'RH', 'JH']));
        expect(features.every(f => f.properties[MgrsUtil.LEVEL_FIELD] === '100km')).toBe(true);
        for (const feature of features) {
            const ring = (feature.geometry as { coordinates: number[][][] }).coordinates[0];
            const west = String(feature.properties[MgrsUtil.MGRS_FIELD]).startsWith('Y');
            expect(ring.every(([lon, lat]) => lat >= 84 - 1e-9 && lat <= 90 && (west ? lon <= 1e-9 && lon >= -180 : lon >= -1e-9 && lon <= 180))).toBe(true);
        }
        // the squares at the pole reach it on both their edges along the meridians
        const zh = features.find(f => f.properties[MgrsUtil.MGRS_FIELD] === 'YZH');
        const zhRing = (zh!.geometry as { coordinates: number[][][] }).coordinates[0];
        // (the antimeridian a tenth of a meter inside, so its outline is drawn, see GeoJsonLayerGeometryUtil)
        const poleLons = zhRing.filter(([, lat]) => lat === 90).map(([lon]) => lon).sort((a, b) => a - b);
        expect(poleLons[0]).toBeCloseTo(-180, 5);
        expect(poleLons[0]).toBeGreaterThan(-180);
        expect(poleLons[1]).toBe(-90);
        // the south, at 10 km, only where the extent is
        const south = MgrsUtil.toFeatures('10km', { west: -10, east: 10, south: -90, north: -89 });
        expect(south.length).toBeGreaterThan(0);
        expect(south.length).toBeLessThan(MgrsUtil.MAX_CELLS);
        expect(south.every(f => /^[AB][A-Z]{2}\d\d$/.test(String(f.properties[MgrsUtil.MGRS_FIELD])))).toBe(true);
    });

    it('measures the 10 km squares near a pole at about 100 km², so their names are sized as elsewhere', () => {
        // whole squares between 30 and 60 km from the pole (the clipped ones at the edge of the extent left out)
        const features = MgrsUtil.toFeatures('10km', { west: -180, east: 180, south: 89.4, north: 90 }).filter(f => {
            const lats = (f.geometry as { coordinates: number[][][] }).coordinates[0].map(([, lat]) => lat);
            return Math.min(...lats) > 89.46 && Math.max(...lats) < 89.73;
        });
        expect(features.length).toBeGreaterThan(10);
        const areas = AreaLabelUtil.toAnchorSets(features).map(anchors => anchors[0].areaKm2);
        expect(Math.min(...areas)).toBeGreaterThan(85);
        expect(Math.max(...areas)).toBeLessThan(115);
    });

    it('makes only the cells of an extent across the antimeridian, on both sides of it', () => {
        const across = MgrsUtil.toFeatures('10km', { west: 179.5, east: -179.5, south: 14, north: 15 });
        const east = MgrsUtil.toFeatures('10km', { west: 179.5, east: 180, south: 14, north: 15 });
        const west = MgrsUtil.toFeatures('10km', { west: -180, east: -179.5, south: 14, north: 15 });
        expect(across.length).toBe(east.length + west.length);
        expect(across.length).toBeLessThan(300);
    });

    it('takes the extent of positions the short way across the antimeridian', () => {
        const extent = MgrsUtil.toExtent([{ lon: 175, lat: -40 }, { lon: -175, lat: -35 }], 0);
        expect(extent?.west).toBeCloseTo(174.5, 6);
        expect(extent?.east).toBeCloseTo(-174.5, 6);
        expect(MgrsUtil.toExtent([{ lon: 0, lat: 89.5 }, { lon: 90, lat: 80 }])).toMatchObject({ west: -180, east: 180 });
        expect(MgrsUtil.toFeatures('zone', extent!).map(f => f.properties[MgrsUtil.ID_FIELD])).toEqual(expect.arrayContaining(['60H', '1H']));
    });

    it('names every cell, with letters scaled to the level', () => {
        const featuresOf = (level: string) => [{ geometry: { type: 'Polygon' as const, coordinates: [] }, properties: { [MgrsUtil.LEVEL_FIELD]: level } }];
        expect(MgrsUtil.toAreaCandidateOptions(featuresOf('zone'))).toEqual({ scale: 1, everyFeature: true, maxSweep: MgrsUtil.MAX_NAME_SWEEP });
        expect(MgrsUtil.toAreaCandidateOptions(featuresOf('100km'))?.scale).toBeCloseTo(1 / 6);
        expect(MgrsUtil.toAreaCandidateOptions(featuresOf('10km'))?.scale).toBeCloseTo(1 / 60);
        expect(MgrsUtil.toAreaCandidateOptions(featuresOf('other'))).toBeUndefined();
        expect(MgrsUtil.toAreaCandidateOptions([])).toBeUndefined();
    });

});

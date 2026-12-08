import { IRasterData } from '../raster/IRasterData';
import { GeoJsonLayerGeometryUtil } from './GeoJsonLayerGeometryUtil';
import { GeoUtil } from './GeoUtil';
import { TerrainUtil } from './TerrainUtil';

/**
 * a raster whose value grows with x and y, so interpolation errors show
 */
const createRaster = (width: number, height: number): IRasterData => {
    const values: number[] = [];
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            values.push(((x * 7 + y * 13) % 255) / 255);
        }
    }
    return { width, height, values };
};

/**
 * true if the grid point lies in (or on) the mesh triangle with the given cell and half
 */
const inMeshTriangle = (u: number, v: number, col: number, row: number, upper: boolean, eps = 1e-6): boolean => {
    const fx = u - col;
    const fy = v - row;
    if (fx < -eps || fx > 1 + eps || fy < -eps || fy > 1 + eps) {
        return false;
    }
    return upper ? fx >= fy - eps : fx <= fy + eps;
};

/**
 * the mesh triangle containing the point (cell and half)
 */
const meshTriangleOf = (u: number, v: number) => {
    const col = Math.floor(u);
    const row = Math.floor(v);
    return { col, row, upper: u - col >= v - row };
};

describe('TerrainUtil', () => {

    it('converts between lon/lat and grid coordinates', () => {
        expect(TerrainUtil.toU(-180)).toBe(0);
        expect(TerrainUtil.toU(180)).toBe(GeoUtil.TERRAIN_SEGMENTS_LON);
        expect(TerrainUtil.toV(90)).toBe(0);
        expect(TerrainUtil.toV(-90)).toBe(GeoUtil.TERRAIN_SEGMENTS_LAT);
        expect(TerrainUtil.toLon(TerrainUtil.toU(16.37))).toBeCloseTo(16.37, 10);
        expect(TerrainUtil.toLon(TerrainUtil.toU(185))).toBeCloseTo(-175, 10);
        expect(TerrainUtil.toLat(TerrainUtil.toV(-33.9))).toBeCloseTo(-33.9, 10);
    });

    it('samples mesh vertices exactly and interpolates linearly within a mesh triangle', () => {
        const raster = createRaster(1440, 720);
        expect(TerrainUtil.toSurfaceValueUV(100, 200, raster)).toBeCloseTo(TerrainUtil.toVertexValue(100, 200, raster), 10);
        // midpoint of the diagonal is the mean of its ends
        const mid = TerrainUtil.toSurfaceValueUV(100.5, 200.5, raster);
        expect(mid).toBeCloseTo((TerrainUtil.toVertexValue(100, 200, raster) + TerrainUtil.toVertexValue(101, 201, raster)) / 2, 10);
        // a full turn further east is the same place
        expect(TerrainUtil.toSurfaceValueUV(100.3 + GeoUtil.TERRAIN_SEGMENTS_LON, 200.7, raster)).toBeCloseTo(TerrainUtil.toSurfaceValueUV(100.3, 200.7, raster), 10);
    });

    it('unwraps longitudes across the antimeridian', () => {
        expect(TerrainUtil.unwrapLons([[179, 0], [-179, 1], [-178, 2]])).toEqual([[179, 0], [181, 1], [182, 2]]);
    });

    it('splits segments at every mesh edge they cross, so each piece lies on one mesh triangle', () => {
        const dense = TerrainUtil.densifyLineUV([10.2, 20.7, 13.9, 18.1]);
        expect(dense.slice(0, 2)).toEqual([10.2, 20.7]);
        expect(dense.slice(-2)).toEqual([13.9, 18.1]);
        for (let i = 2; i < dense.length; i += 2) {
            const mu = (dense[i - 2] + dense[i]) / 2;
            const mv = (dense[i - 1] + dense[i + 1]) / 2;
            const { col, row, upper } = meshTriangleOf(mu, mv);
            expect(inMeshTriangle(dense[i - 2], dense[i - 1], col, row, upper)).toBe(true);
            expect(inMeshTriangle(dense[i], dense[i + 1], col, row, upper)).toBe(true);
        }
    });

    it('cuts a triangle into pieces on single mesh triangles that cover its area', () => {
        const triangle = [10.3, 5.2, 16.8, 7.9, 11.1, 12.6];
        let area = 0;
        const check = (polygon: number[]) => {
            let mu = 0, mv = 0;
            for (let i = 0; i < polygon.length; i += 2) {
                mu += polygon[i];
                mv += polygon[i + 1];
            }
            const { col, row, upper } = meshTriangleOf(mu / (polygon.length / 2), mv / (polygon.length / 2));
            for (let i = 0; i < polygon.length; i += 2) {
                expect(inMeshTriangle(polygon[i], polygon[i + 1], col, row, upper)).toBe(true);
            }
            area += Math.abs(TerrainUtil.signedArea2(polygon)) / 2;
        };
        let gridTriangles = 0;
        TerrainUtil.clipTriangleToMesh(triangle, (c0, r0, c1, r1, c2, r2) => {
            gridTriangles++;
            check([c0, r0, c1, r1, c2, r2]);
        }, check);
        expect(gridTriangles).toBeGreaterThan(0);
        expect(area).toBeCloseTo(Math.abs(TerrainUtil.signedArea2(triangle)) / 2, 8);
    });

});

describe('GeoJsonLayerGeometryUtil', () => {

    const raster = createRaster(720, 360);

    /**
     * area of the fill in grid units
     */
    const fillArea = (geometry: ReturnType<typeof GeoJsonLayerGeometryUtil.build>) => {
        const { lons, lats, index } = geometry.fill;
        let area = 0;
        for (let i = 0; i < index.length; i += 3) {
            const p = [index[i], index[i + 1], index[i + 2]].flatMap(j => [TerrainUtil.toU(lons[j]), TerrainUtil.toV(lats[j])]);
            // unwrap the triangle, its vertices may sit on both sides of the antimeridian
            for (let k = 2; k < 6; k += 2) {
                p[k] += Math.round((p[0] - p[k]) / GeoUtil.TERRAIN_SEGMENTS_LON) * GeoUtil.TERRAIN_SEGMENTS_LON;
            }
            area += Math.abs(TerrainUtil.signedArea2(p)) / 2;
        }
        return area;
    };

    it('fills a polygon with a hole with exactly its area', () => {
        const geometry = GeoJsonLayerGeometryUtil.build([{
            properties: {},
            geometry: {
                type: 'Polygon',
                coordinates: [
                    [[10, 40], [20, 40], [20, 48], [10, 48], [10, 40]],
                    [[13, 43], [15, 43], [15, 45], [13, 45], [13, 43]],
                ],
            },
        }], raster);
        // (10° x 8° - 2° x 2°) in cells of 0.5° x 0.25°
        expect(fillArea(geometry)).toBeCloseTo((80 - 4) / (TerrainUtil.DEG_U * TerrainUtil.DEG_V), 6);
        // the outlines: two closed rings, marked as outlines
        expect(geometry.lines.lons.length).toBeGreaterThan(0);
        expect(Array.from(geometry.lines.outlines).every(o => o === 1)).toBe(true);
        expect(geometry.points.lons.length).toBe(0);
    });

    it('fills a polygon across the antimeridian the short way', () => {
        const geometry = GeoJsonLayerGeometryUtil.build([{
            properties: {},
            geometry: { type: 'Polygon', coordinates: [[[178, -10], [-178, -10], [-178, -5], [178, -5], [178, -10]]] },
        }], raster);
        expect(fillArea(geometry)).toBeCloseTo(20 / (TerrainUtil.DEG_U * TerrainUtil.DEG_V), 6);
    });

    it('closes a ring around the south pole along the pole', () => {
        const ring: [number, number][] = [];
        for (let lon = -180; lon <= 180; lon += 30) {
            ring.push([lon, -70]);
        }
        const geometry = GeoJsonLayerGeometryUtil.build([{ properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } }], raster);
        expect(fillArea(geometry)).toBeCloseTo(360 * 20 / (TerrainUtil.DEG_U * TerrainUtil.DEG_V), 4);
    });

    it('leaves out outline edges where a dataset cut the polygon (antimeridian, pole), the fill stays closed', () => {
        // a polygon cut at the antimeridian, and one reaching the pole along -89.9
        const geometry = GeoJsonLayerGeometryUtil.build([
            { properties: {}, geometry: { type: 'Polygon', coordinates: [[[170, 60], [180, 60], [180, 70], [170, 70], [170, 60]]] } },
            { properties: {}, geometry: { type: 'Polygon', coordinates: [[[-60, -70], [-60, -89.9], [-50, -89.9], [-50, -70], [-60, -70]]] } },
        ], raster);
        const { lons, lats } = geometry.lines;
        for (let i = 0; i < lons.length; i += 2) {
            const onAntimeridian = Math.abs(Math.abs(lons[i]) - 180) < 1e-6 && Math.abs(Math.abs(lons[i + 1]) - 180) < 1e-6;
            // along the pole (sideways), the end of an edge running towards the pole is real
            const alongPole = lats[i] < -89.5 && lats[i + 1] < -89.5 && Math.abs(lons[i] - lons[i + 1]) > 1e-9;
            expect(onAntimeridian || alongPole).toBe(false);
        }
        expect(lons.length).toBeGreaterThan(0);
        expect(fillArea(geometry)).toBeCloseTo((10 * 10 + 10 * 19.9) / (TerrainUtil.DEG_U * TerrainUtil.DEG_V), 4);
    });

    it('builds outlines only when the fill is not needed', () => {
        const polygon = { properties: {}, geometry: { type: 'Polygon' as const, coordinates: [[[10, 40], [20, 40], [20, 48], [10, 40]]] } };
        const withFill = GeoJsonLayerGeometryUtil.build([polygon], raster);
        const withoutFill = GeoJsonLayerGeometryUtil.build([polygon], raster, { fill: false });
        expect(withoutFill.fill.index.length).toBe(0);
        expect(Array.from(withoutFill.lines.lons)).toEqual(Array.from(withFill.lines.lons));
    });

    it('places points and splits lines into segments', () => {
        const geometry = GeoJsonLayerGeometryUtil.build([
            { properties: {}, geometry: { type: 'MultiPoint', coordinates: [[16.37, 48.21], [2.35, 48.86]] } },
            { properties: {}, geometry: { type: 'LineString', coordinates: [[0, 0], [3, 1]] } },
        ], raster);
        expect(Array.from(geometry.points.lons)).toEqual([16.37, 2.35].map(lon => expect.closeTo(lon, 10)));
        expect(Array.from(geometry.points.features)).toEqual([0, 0]);
        expect(geometry.lines.lons.length % 2).toBe(0);
        expect(geometry.lines.lons.length).toBeGreaterThan(2 * 6);
        expect(Array.from(geometry.lines.features).every(f => f === 1)).toBe(true);
        expect(Array.from(geometry.lines.outlines).every(o => o === 0)).toBe(true);
    });

});

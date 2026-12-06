import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { GeoUtil } from './GeoUtil';
import { SphereCapUtil } from './SphereCapUtil';

/**
 * the non indexed triangles as SphereCapComponent built them before the geometry was indexed, corner by corner
 */
const referenceTriangles = (segW: number, segH: number, latA: number, latB: number, degS: number, offH: number) => {
    const sphereCapGeo = GeoUtil.toSphereCapGeo(degS, offH);
    const degLatIncr = 180 / segH;
    const degLonIncr = 360 / segW;
    const corners: { position: Vector3, normal: Vector3, uv: [number, number] }[] = [];
    const corner = (degLon: number, degLat: number) => corners.push({
        position: GeoUtil.degToSphereCapPos(degLon, degLat, sphereCapGeo),
        normal: GeoUtil.degToSphereCapNrm(degLon, degLat, sphereCapGeo),
        uv: [degLon / 360, 1 - (180 - (degLat + 90)) / 180],
    });
    let degLatA = latA;
    for (let degLatB = latA - degLatIncr; degLatB >= latB; degLatB -= degLatIncr) {
        let degLonA = 0;
        for (let degLonB = degLonIncr; degLonB <= 360; degLonB += degLonIncr) {
            corner(degLonB, degLatA); corner(degLonA, degLatA); corner(degLonB, degLatB);
            corner(degLonB, degLatB); corner(degLonA, degLatA); corner(degLonA, degLatB);
            degLonA = degLonB;
        }
        degLatA = degLatB;
    }
    return corners;
};

describe('SphereCapUtil', () => {

    it.each([
        [12, 6, 90, -90, 180, 0],
        [24, 12, 90, -90, 120, -0.01949],
        [36, 18, 90, -90, 30, 0.03],
        [12, 6, 90, 0, 179.9, 0.021],
    ])('builds the same triangles as the non indexed mesh (segW %d, segH %d, lat %d..%d, degS %d, offH %d)', (segW, segH, latA, latB, degS, offH) => {

        const grid = SphereCapUtil.toGrid(segW, segH, latA, latB);
        const index = SphereCapUtil.createIndex(grid);
        const uvs = SphereCapUtil.createUvs(grid);
        const positions = new Float32Array(grid.vertexCount * 3);
        const normals = new Float32Array(grid.vertexCount * 3);
        SphereCapUtil.fillPositionsAndNormals(grid, degS, offH, positions, normals);

        const reference = referenceTriangles(segW, segH, latA, latB, degS, offH);
        expect(index.length).toBe(reference.length);
        // shared vertices: one per grid point instead of six per cell
        expect(grid.vertexCount).toBe((segW + 1) * (grid.rows + 1));

        reference.forEach((corner, i) => {
            const v = index[i];
            expect(positions[v * 3]).toBeCloseTo(corner.position.x, 5);
            expect(positions[v * 3 + 1]).toBeCloseTo(corner.position.y, 5);
            expect(positions[v * 3 + 2]).toBeCloseTo(corner.position.z, 5);
            expect(normals[v * 3]).toBeCloseTo(corner.normal.x, 5);
            expect(normals[v * 3 + 1]).toBeCloseTo(corner.normal.y, 5);
            expect(normals[v * 3 + 2]).toBeCloseTo(corner.normal.z, 5);
            expect(uvs[v * 2]).toBeCloseTo(corner.uv[0], 6);
            expect(uvs[v * 2 + 1]).toBeCloseTo(corner.uv[1], 6);
        });

    });

    it('has the size of the globe land mesh about 6 times smaller', () => {
        const grid = SphereCapUtil.toGrid(GeoUtil.TERRAIN_SEGMENTS_LON, GeoUtil.TERRAIN_SEGMENTS_LAT, 90, -90);
        expect(grid.vertexCount).toBe(721 * 721);
        expect(GeoUtil.TERRAIN_SEGMENTS_LON * GeoUtil.TERRAIN_SEGMENTS_LAT * 6 / grid.vertexCount).toBeGreaterThan(5.9);
    });

});

import { Vector3 } from "three";
import { GeoUtil } from "./GeoUtil";

/**
 * a latitude / longitude grid on the sphere cap
 * vertices are shared between neighbouring cells: (segW + 1) columns from longitude 0 to 360 (the seam is doubled, the uvs differ) and (rows + 1) rows from latA down to latB
 */
export interface ISphereCapGrid {
    segW: number;
    rows: number;
    latA: number;
    degLatIncr: number;
    degLonIncr: number;
    vertexCount: number;
}

/**
 * builds the indexed geometry of the sphere cap
 *
 * every cell is split into two triangles along the diagonal from (lonA, latA) to (lonB, latB), with A the west / north and B the east / south edge
 * TerrainUtil interpolates terrain heights within the same triangles (for the geojson layers), keep both in step
 *
 * @author deprojected
 * @since 06.12.2026
 */
export class SphereCapUtil {

    /**
     * the latitude step is 180 / segH (segH segments for a full meridian), latA to latB may cover less
     */
    static toGrid(segW: number, segH: number, latA: number, latB: number): ISphereCapGrid {
        const degLatIncr = 180 / segH;
        const rows = Math.round((latA - latB) / degLatIncr);
        return {
            segW,
            rows,
            latA,
            degLatIncr,
            degLonIncr: 360 / segW,
            vertexCount: (segW + 1) * (rows + 1),
        };
    }

    static toVertexIndex(grid: ISphereCapGrid, row: number, col: number): number {
        return row * (grid.segW + 1) + col;
    }

    /**
     * two triangles per cell: (B, latA), (A, latA), (B, latB) and (B, latB), (A, latA), (A, latB)
     */
    static createIndex(grid: ISphereCapGrid): Uint32Array {
        const index = new Uint32Array(grid.segW * grid.rows * 6);
        let i = 0;
        for (let row = 0; row < grid.rows; row++) {
            for (let col = 0; col < grid.segW; col++) {
                const aa = SphereCapUtil.toVertexIndex(grid, row, col); // lonA, latA
                const ba = SphereCapUtil.toVertexIndex(grid, row, col + 1); // lonB, latA
                const ab = SphereCapUtil.toVertexIndex(grid, row + 1, col); // lonA, latB
                const bb = SphereCapUtil.toVertexIndex(grid, row + 1, col + 1); // lonB, latB
                index[i++] = ba; index[i++] = aa; index[i++] = bb;
                index[i++] = bb; index[i++] = aa; index[i++] = ab;
            }
        }
        return index;
    }

    /**
     * u = degLon / 360, v = (degLat + 90) / 180, they do not depend on degS
     */
    static createUvs(grid: ISphereCapGrid): Float32Array {
        const uvs = new Float32Array(grid.vertexCount * 2);
        for (let row = 0; row <= grid.rows; row++) {
            const degLat = grid.latA - row * grid.degLatIncr;
            for (let col = 0; col <= grid.segW; col++) {
                const o = SphereCapUtil.toVertexIndex(grid, row, col) * 2;
                uvs[o] = col * grid.degLonIncr / 360;
                uvs[o + 1] = (degLat + 90) / 180;
            }
        }
        return uvs;
    }

    /**
     * write the positions and normals for the given degS and offH into the given arrays, without allocating per vertex
     */
    static fillPositionsAndNormals(grid: ISphereCapGrid, degS: number, offH: number, positions: Float32Array, normals: Float32Array): void {
        const sphereCapGeo = GeoUtil.toSphereCapGeo(degS, offH);
        const position = new Vector3();
        const normal = new Vector3();
        for (let row = 0; row <= grid.rows; row++) {
            const degLat = grid.latA - row * grid.degLatIncr;
            for (let col = 0; col <= grid.segW; col++) {
                const degLon = col * grid.degLonIncr;
                const o = SphereCapUtil.toVertexIndex(grid, row, col) * 3;
                GeoUtil.degToSphereCapPos(degLon, degLat, sphereCapGeo, position);
                GeoUtil.degToSphereCapNrm(degLon, degLat, sphereCapGeo, normal);
                positions[o] = position.x;
                positions[o + 1] = position.y;
                positions[o + 2] = position.z;
                normals[o] = normal.x;
                normals[o + 1] = normal.y;
                normals[o + 2] = normal.z;
            }
        }
    }

}

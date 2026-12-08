import { IRasterData } from "../raster/IRasterData";
import { RasterUtil } from "../raster/RasterUtil";
import { GeoUtil } from "./GeoUtil";

/**
 * size of one cell of the globe's land mesh in degrees
 */
const DEG_U = 360 / GeoUtil.TERRAIN_SEGMENTS_LON;
const DEG_V = 180 / GeoUtil.TERRAIN_SEGMENTS_LAT;

/**
 * placement of geometry on the rendered terrain of the globe
 *
 * works in grid coordinates of the globe's land mesh (see SphereCapUtil):
 *   u = (lon + 180) / 0.5, v = (90 - lat) / 0.25, one unit per mesh cell, u may run outside 0..720 for geometry crossing the antimeridian
 *   every cell (col, row) is split along its diagonal from (col, row) to (col + 1, row + 1), the two triangles are flat on the rendered surface
 * geometry is split wherever it crosses a grid line (u or v integer) or a diagonal (u - v integer), so every piece lies on one flat triangle of the globe and follows the terrain exactly
 *
 * @author deprojected
 * @since 07.12.2026
 */
export class TerrainUtil {

    static readonly DEG_U = DEG_U;
    static readonly DEG_V = DEG_V;

    /**
     * dimming by water depth (see toWaterDimWeight), the brightness kept is WATER_DIM_MIN + (1 - WATER_DIM_MIN) * exp(-depth / WATER_DIM_DEPTH)
     * the depth is in scene units of the (exaggerated) terrain, the deep ocean floor is about 0.0195 below sea level, one raster step about 0.00014
     * WATER_DIM_DEPTH: depth where the dimmable part has dropped to about a third (about 30 raster steps, past the continental shelves)
     * WATER_DIM_MIN: brightness kept in the deep ocean, lines and areas on the seafloor stay visible there
     */
    static readonly WATER_DIM_DEPTH = 0.004;
    static readonly WATER_DIM_MIN = 0.10;

    /**
     * brightness kept at a raster value, 1 above sea level, less the deeper the water (see WATER_DIM_DEPTH)
     * meant for geometry in the sea, land below sea level (Dead Sea, Caspian depression) is dimmed as well
     */
    static toWaterDimWeight(rasterValue: number): number {
        const depth = Math.max(0, GeoUtil.TERRAIN_SEA_LEVEL_VALUE - rasterValue) * GeoUtil.TERRAIN_DISPLACEMENT_SCALE;
        return TerrainUtil.WATER_DIM_MIN + (1 - TerrainUtil.WATER_DIM_MIN) * Math.exp(-depth / TerrainUtil.WATER_DIM_DEPTH);
    }

    static toU(lon: number): number {
        return (lon + 180) / DEG_U;
    }

    static toV(lat: number): number {
        return (90 - lat) / DEG_V;
    }

    /**
     * longitude -180..180 for a grid u (any range)
     */
    static toLon(u: number): number {
        const lon = u * DEG_U - 180;
        return ((((lon + 180) % 360) + 360) % 360) - 180;
    }

    static toLat(v: number): number {
        return 90 - v * DEG_V;
    }

    /**
     * raster value at a vertex of the globe's land mesh, sampled the way the GPU samples the displacement map (texel centers, linear filtering, clamp to edge)
     * @param col vertex column 0..TERRAIN_SEGMENTS_LON (the last column samples the east edge of the raster, like the mesh's last vertex column)
     * @param row vertex row 0..TERRAIN_SEGMENTS_LAT
     */
    static toVertexValue(col: number, row: number, rasterData: IRasterData): number {
        const x = col / GeoUtil.TERRAIN_SEGMENTS_LON * rasterData.width - 0.5;
        const y = row / GeoUtil.TERRAIN_SEGMENTS_LAT * rasterData.height - 0.5;
        return RasterUtil.getRasterValue(
            rasterData,
            Math.min(Math.max(x, 0), rasterData.width - 1),
            Math.min(Math.max(y, 0), rasterData.height - 1)
        );
    }

    /**
     * raster value of the rendered globe surface at grid position u, v
     * the globe only reads the displacement map at its mesh vertices and is flat in between, so this interpolates within the same triangle the globe renders there
     */
    static toSurfaceValueUV(u: number, v: number, rasterData: IRasterData): number {

        const segU = GeoUtil.TERRAIN_SEGMENTS_LON;
        const uW = u - Math.floor(u / segU) * segU; // 0..segU, grid space crossing the antimeridian wraps around
        const vC = Math.min(Math.max(v, 0), GeoUtil.TERRAIN_SEGMENTS_LAT);
        const col = Math.min(Math.floor(uW), segU - 1);
        const row = Math.min(Math.floor(vC), GeoUtil.TERRAIN_SEGMENTS_LAT - 1);
        const fx = uW - col;
        const fy = vC - row;

        const vAA = TerrainUtil.toVertexValue(col, row, rasterData);
        const vBB = TerrainUtil.toVertexValue(col + 1, row + 1, rasterData);
        if (fx >= fy) {
            const vBA = TerrainUtil.toVertexValue(col + 1, row, rasterData);
            return vAA + (vBA - vAA) * fx + (vBB - vBA) * fy;
        } else {
            const vAB = TerrainUtil.toVertexValue(col, row + 1, rasterData);
            return vAA + (vAB - vAA) * fy + (vBB - vAB) * fx;
        }

    }

    /**
     * raster value of the rendered globe surface at the given lon/lat
     */
    static toSurfaceValue(lon: number, lat: number, rasterData: IRasterData): number {
        return TerrainUtil.toSurfaceValueUV(TerrainUtil.toU(lon), TerrainUtil.toV(lat), rasterData);
    }

    /**
     * longitudes made continuous (consecutive points less than 180° apart), so lines and rings crossing the antimeridian take the short way
     * the result may run outside -180..180
     */
    static unwrapLons(coordinates: number[][]): [number, number][] {
        const unwrapped: [number, number][] = [];
        let prevLon: number | undefined;
        for (const [lon, lat] of coordinates) {
            let lonU = lon;
            if (prevLon !== undefined) {
                lonU += Math.round((prevLon - lon) / 360) * 360;
            }
            unwrapped.push([lonU, lat]);
            prevLon = lonU;
        }
        return unwrapped;
    }

    /**
     * the points where the straight (grid space) segment from (u0, v0) to (u1, v1) crosses a mesh edge, followed by its end point
     * appended to target as u, v pairs, the start point is not included
     */
    static densifySegmentUV(u0: number, v0: number, u1: number, v1: number, target: number[]): void {

        const du = u1 - u0;
        const dv = v1 - v0;
        const ts: number[] = [];

        // crossings of the lines f(t) = k for integer k, where f runs linearly from f0 to f1
        const addCrossings = (f0: number, f1: number) => {
            if (f0 === f1) {
                return;
            }
            const lo = Math.min(f0, f1);
            const hi = Math.max(f0, f1);
            for (let k = Math.floor(lo) + 1; k < hi; k++) {
                ts.push((k - f0) / (f1 - f0));
            }
        };
        addCrossings(u0, u1);
        addCrossings(v0, v1);
        addCrossings(u0 - v0, u1 - v1);

        ts.sort((a, b) => a - b);
        let tPrev = 0;
        for (const t of ts) {
            if (t - tPrev > 1e-9 && t < 1 - 1e-9) {
                target.push(u0 + du * t, v0 + dv * t);
                tPrev = t;
            }
        }
        target.push(u1, v1);

    }

    /**
     * a polyline (grid coordinates) split at every mesh edge it crosses
     * @param uvs u, v pairs
     * @returns u, v pairs, all source points kept
     */
    static densifyLineUV(uvs: number[]): number[] {
        if (uvs.length < 2) {
            return [];
        }
        const target = [uvs[0], uvs[1]];
        for (let i = 2; i < uvs.length; i += 2) {
            TerrainUtil.densifySegmentUV(uvs[i - 2], uvs[i - 1], uvs[i], uvs[i + 1], target);
        }
        return target;
    }

}

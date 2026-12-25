import { Vector3 } from 'three';
import { IRasterData } from '../raster/IRasterData';
import { GeoUtil } from './GeoUtil';
import { GroundLabelUtil } from './GroundLabelUtil';

const uniformRaster = (value: number): IRasterData => ({ width: 360, height: 180, samples: new Uint8Array(360 * 180).fill(Math.round(value * 255)) });

/**
 * an oblique ray (from above and to the side) toward a position at the given height
 */
const obliqueRayTo = (lon: number, lat: number, degS: number, offH: number) => {
    const sphereCapGeo = GeoUtil.toSphereCapGeo(degS, offH);
    const target = GeoUtil.degToSphereCapPos(lon - 180, lat, sphereCapGeo);
    const normal = GeoUtil.degToSphereCapNrm(lon - 180, lat, sphereCapGeo).normalize();
    const side = new Vector3(0, 1, 0).cross(normal).normalize();
    const origin = target.clone().add(normal.multiplyScalar(2)).add(side.multiplyScalar(1.5));
    return { origin, direction: target.clone().sub(origin) };
};

/**
 * where the layers put a line or point at a raster value (see GeoJsonLayerComponent)
 */
const layerOffH = (value: number) => -0.018 + value * GeoUtil.TERRAIN_DISPLACEMENT_SCALE;

describe('GroundLabelUtil', () => {

    it('keeps the anchor at sea level on the water and without elevation, just over the water surface', () => {
        const seaOffH = layerOffH(GeoUtil.TERRAIN_SEA_LEVEL_VALUE);
        expect(seaOffH).toBeGreaterThan(0);
        expect(seaOffH).toBeLessThan(0.003);
        expect(GroundLabelUtil.toOffH(10, 10)).toBeCloseTo(seaOffH, 9);
        expect(GroundLabelUtil.toOffH(10, 10, uniformRaster(0.1))).toBeCloseTo(seaOffH, 9);
    });

    it('raises the anchor with the terrain, at the height of the points and lines of the layers', () => {
        expect(GroundLabelUtil.toOffH(10, 10, uniformRaster(0.8))).toBeCloseTo(layerOffH(0.8), 9);
        expect(GroundLabelUtil.toOffH(10, 10, uniformRaster(1))).toBeCloseTo(layerOffH(1), 9);
    });

    it('scales the relief around sea level, flat at sea level without relief', () => {
        const sea = GeoUtil.TERRAIN_SEA_LEVEL_VALUE;
        expect(GeoUtil.toTerrainHeight(0.8)).toBeCloseTo(0.8 * GeoUtil.TERRAIN_DISPLACEMENT_SCALE, 12);
        expect(GeoUtil.toTerrainHeight(sea, 0.3)).toBeCloseTo(sea * GeoUtil.TERRAIN_DISPLACEMENT_SCALE, 12);
        expect(GeoUtil.toTerrainHeight(0.8, 0.5)).toBeCloseTo((sea + (0.8 - sea) / 2) * GeoUtil.TERRAIN_DISPLACEMENT_SCALE, 12);
        // as the globe's displacement: value * scale * share + bias
        expect(GeoUtil.toTerrainHeight(0.8, 0.5)).toBeCloseTo(0.8 * GeoUtil.TERRAIN_DISPLACEMENT_SCALE * 0.5 + GeoUtil.toTerrainHeight(0, 0.5), 12);
        expect(GroundLabelUtil.toOffH(10, 10, uniformRaster(0.8), 0)).toBeCloseTo(layerOffH(sea), 9);
    });

    it('finds the position on lowered terrain, and at sea level without relief', () => {
        const rasterData = uniformRaster(0.8);
        const [lon, lat] = [30, 20];
        for (const reliefHeight of [0.5, 0]) {
            const { origin, direction } = obliqueRayTo(lon, lat, 180, GroundLabelUtil.toOffH(lon, lat, rasterData, reliefHeight));
            const hit = GroundLabelUtil.intersectSurface(origin, direction, 180, rasterData, reliefHeight)!;
            expect(hit.lon).toBeCloseTo(lon, 2);
            expect(hit.lat).toBeCloseTo(lat, 2);
        }
    });

    it.each([180, 60])('finds the position on a plateau where an oblique ray meets it at degS %d', degS => {
        const rasterData = uniformRaster(0.9);
        for (const [lon, lat] of [[2.65, 39.57], [86.9, 27.9], [-70, -33]]) {
            const { origin, direction } = obliqueRayTo(lon, lat, degS, GroundLabelUtil.toOffH(lon, lat, rasterData));
            const hit = GroundLabelUtil.intersectSurface(origin, direction, degS, rasterData)!;
            expect(hit.lon).toBeCloseTo(lon, 4);
            expect(hit.lat).toBeCloseTo(lat, 4);
            // at sea level the same ray would reach the ground further along
            const atSea = GeoUtil.intersectSphereCap(origin, direction, degS, GroundLabelUtil.toOffH(lon, lat))!;
            expect(Math.hypot(atSea.lon - lon, atSea.lat - lat)).toBeGreaterThan(0.1);
        }
    });

    it('finds the first rise of the terrain along a grazing ray, not the ground behind it', () => {
        // sea, with a ridge from 20 to 21 degrees north
        const samples = new Uint8Array(360 * 180);
        for (let y = 0; y < 180; y++) {
            const lat = 90 - (y + 0.5);
            for (let x = 0; x < 360; x++) {
                samples[y * 360 + x] = lat > 20 && lat < 21 ? 255 : 51;
            }
        }
        const ridge: IRasterData = { width: 360, height: 180, samples };
        // from over the equator, low enough to pass the ridge below its top, toward the sea at 30 degrees north
        const origin = GeoUtil.degToSphereCapPos(-180, 0, GeoUtil.toSphereCapGeo(180, 0)).multiplyScalar(1.133);
        const direction = GeoUtil.degToSphereCapPos(-180, 30, GeoUtil.toSphereCapGeo(180, GroundLabelUtil.toOffH(0, 30))).sub(origin);
        const hit = GroundLabelUtil.intersectSurface(origin, direction, 180, ridge)!;
        expect(hit.lat).toBeGreaterThan(19);
        expect(hit.lat).toBeLessThan(21);
        // without the ridge the same ray goes on to the sea, where it first meets the sphere at sea level
        const flat = GroundLabelUtil.intersectSurface(origin, direction, 180, uniformRaster(0.2))!;
        const atSea = GeoUtil.intersectSphereCap(origin, direction, 180, GroundLabelUtil.toOffH(0, 0))!;
        expect(flat.lat).toBeGreaterThan(25);
        expect(flat.lat).toBeCloseTo(atSea.lat, 3);
    });

    it('misses when the ray passes the globe', () => {
        expect(GroundLabelUtil.intersectSurface(new Vector3(0, 0, 3), new Vector3(0, 0, 1), 180, uniformRaster(0.9))).toBeUndefined();
        expect(GroundLabelUtil.intersectSurface(new Vector3(0, 0, 3), new Vector3(0, 0, 1), 180)).toBeUndefined();
    });

});

import { DataUtils, ShaderLib, WebGLProgramParametersWithUniforms } from 'three';
import { TGeoJsonLayerGeometry } from '../components/types/IGeoJsonLayer';
import { BufferFillUtil } from './BufferFillUtil';
import { BufferUtil, IBufferFillMap } from './BufferUtil';
import { GeoUtil } from './GeoUtil';
import { TriangleFillUtil } from './TriangleFillUtil';

const box = (west: number, south: number, east: number, north: number) => [[west, south], [east, south], [east, north], [west, north], [west, south]];
const square: TGeoJsonLayerGeometry = { type: 'Polygon', coordinates: [box(-10, 40, 10, 50)] };

/**
 * the value of a map at a place, as the shader reads it (between four pixels), in km
 */
const read = ({ center, east, extent, band, size, data }: IBufferFillMap, lon: number, lat: number): number => {
    const p = GeoUtil.toUnitVector(lon, lat);
    const c = GeoUtil.toUnitVector(0, 0).set(...center);
    const e = c.clone().set(...east);
    const n = c.clone().cross(e);
    const [x, y] = [p.dot(e), p.dot(n)];
    const angle = Math.atan2(Math.hypot(x, y), p.dot(c));
    if (angle > extent) {
        return band * 6371;
    }
    const scale = angle / extent / Math.max(1e-9, Math.hypot(x, y));
    const col = Math.max(0, Math.min(size - 1.001, (0.5 + 0.5 * x * scale) * size - 0.5));
    const row = Math.max(0, Math.min(size - 1.001, (0.5 + 0.5 * y * scale) * size - 0.5));
    const at = (c0: number, r0: number) => DataUtils.fromHalfFloat(data[r0 * size + c0]);
    const [c0, r0] = [Math.floor(col), Math.floor(row)];
    const [fc, fr] = [col - c0, row - r0];
    return ((at(c0, r0) * (1 - fc) + at(c0 + 1, r0) * fc) * (1 - fr) + (at(c0, r0 + 1) * (1 - fc) + at(c0 + 1, r0 + 1) * fc) * fr) * band * 6371;
};

describe('BufferFillUtil', () => {

    it('cuts the fill off at the outline, inside and outside where the distance says', () => {
        const pole: TGeoJsonLayerGeometry = { type: 'LineString', coordinates: [[0, 80], [90, 85], [180, 80]] };
        ([[square, 700], [pole, 1500], [square, 12000]] as [TGeoJsonLayerGeometry, number][]).forEach(([geometry, radiusKm]) => {
            const map = BufferUtil.toFillMap(geometry, radiusKm, 512);
            const pixelKm = 2 * map.extent / map.size * 6371;
            // on the outline the map is at 0, within a fraction of its pixel
            const outline = BufferUtil.toRing(geometry, radiusKm).flat();
            const off = outline.map(([lon, lat]) => Math.abs(read(map, lon, lat)));
            expect(Math.max(...off)).toBeLessThan(pixelKm * 0.6);
            expect(off.reduce((sum, o) => sum + o, 0) / off.length).toBeLessThan(pixelKm * 0.05);
            for (let lat = -88; lat <= 88; lat += 8) {
                for (let lon = -180; lon < 180; lon += 12) {
                    const excess = BufferUtil.toDistanceKm(geometry, lon, lat) - radiusKm;
                    if (Math.abs(excess) > pixelKm) {
                        expect(Math.sign(read(map, lon, lat))).toBe(Math.sign(excess));
                    }
                }
            }
        });
    });

    it('fills everything once the buffer covers the earth', () => {
        const map = BufferUtil.toFillMap(square, 19900, 64);
        expect(read(map, 0, 45)).toBeLessThan(0);
        expect(read(map, 180, 0)).toBeLessThan(0);
    });

    it('gives the rings from the outermost in, fainter outwards, or the outermost alone', () => {
        const buffer = { ...BufferUtil.create('a', square, 100), radiiKm: [100, 200, 400, 800] };
        const hidden = { ...buffer, id: 'b', visible: false };
        expect(BufferFillUtil.toRings([buffer, hidden], true, false).map(({ radiusKm, share, first }) => [radiusKm, share, first])).toEqual([[800, 0.25, true], [400, 0.5, false], [200, 0.75, false], [100, 1, false]]);
        expect(BufferFillUtil.toRings([buffer], false, false).map(({ radiusKm, share, first }) => [radiusKm, share, first])).toEqual([[800, 1, true]]);
    });

    it('takes the polygon as the innermost step while it is shown and the rings fade', () => {
        const buffer = { ...BufferUtil.create('a', square, 100), radiiKm: [100, 200] };
        const toSteps = (fade: boolean, feature: boolean, b = buffer) => BufferFillUtil.toRings([b], fade, feature).map(({ radiusKm, share, first }) => [radiusKm, share, first]);
        expect(toSteps(true, true)).toEqual([[200, expect.closeTo(1 / 3, 9), true], [100, expect.closeTo(2 / 3, 9), false], [0, 1, false]]);
        expect(toSteps(false, true)).toEqual([[200, 1, true]]);
        // between the rings inside and outside of it
        expect(toSteps(true, true, { ...buffer, radiiKm: [-50, 100] })).toEqual([[100, expect.closeTo(1 / 3, 9), true], [0, expect.closeTo(2 / 3, 9), false], [-50, 1, false]]);
        expect(toSteps(false, true, { ...buffer, radiiKm: [-50] })).toEqual([[0, 1, true]]);
        expect(toSteps(false, false, { ...buffer, radiiKm: [-50] })).toEqual([[-50, 1, true]]);
        // a line has no area
        expect(toSteps(true, true, { ...buffer, source: { type: 'LineString', coordinates: [[0, 0], [10, 0]] } })).toEqual([[200, 0.5, true], [100, 1, false]]);
    });

    it('cuts the fill inside of a polygon off at the ring there, without a seam where a dataset cut it', () => {
        const halves: TGeoJsonLayerGeometry = { type: 'MultiPolygon', coordinates: [[box(170, 0, 180, 10)], [box(-180, 0, -170, 10)]] };
        [0, -200].forEach(radiusKm => {
            const map = BufferUtil.toFillMap(halves, radiusKm, 512);
            const pixelKm = 2 * map.extent / map.size * 6371;
            for (let lat = -3; lat <= 13; lat += 0.7) {
                for (let lon = 166; lon <= 194; lon += 0.5) {
                    const excess = BufferUtil.toRadiusKm(halves, lon > 180 ? lon - 360 : lon, lat) - radiusKm;
                    if (Math.abs(excess) > pixelKm * 2.5) {
                        expect(read(map, lon, lat)).toBeCloseTo(Math.sign(excess) * map.band * 6371, 0);
                    }
                }
            }
        });
    });

    it('cuts the fill of the polygon off at its border, holes left out', () => {
        const holed: TGeoJsonLayerGeometry = { type: 'Polygon', coordinates: [box(-10, 40, 10, 50), box(-3, 43, 3, 47)] };
        const map = BufferUtil.toFillMap(holed, 0, 512);
        const pixelKm = 2 * map.extent / map.size * 6371;
        for (let t = 0.05; t < 1; t += 0.05) {
            [[-10 + 20 * t, 40], [-10 + 20 * t, 50], [10, 40 + 10 * t], [-3 + 6 * t, 43], [3, 43 + 4 * t]].forEach(([lon, lat]) => expect(Math.abs(read(map, lon, lat))).toBeLessThan(pixelKm * 0.6));
        }
        [[-8, 45], [8, 45], [0, 41.5], [0, 48.5]].forEach(([lon, lat]) => expect(read(map, lon, lat)).toBeLessThan(-pixelKm));
        [[0, 45], [-12, 45], [12, 45], [0, 52], [0, 38], [170, -45]].forEach(([lon, lat]) => expect(read(map, lon, lat)).toBeGreaterThan(pixelKm));
    });

    it('makes a map for lines and polygons only, and keeps those it has', () => {
        const uniforms = BufferFillUtil.createUniforms();
        const point = BufferUtil.create('p', { type: 'Point', coordinates: [16, 48] }, 500);
        const area = BufferUtil.create('a', square, 500);
        const first = BufferFillUtil.updateRings(uniforms, BufferFillUtil.toRings([point, area], true, false), [], true);
        expect(first).toHaveLength(1);
        expect(uniforms.uBufferCount.value).toBe(2);
        expect(uniforms.uBufferRings.value.image).toMatchObject({ width: 3, height: 2 });
        const maps = uniforms.uBufferMaps.value;
        const more = BufferFillUtil.updateRings(uniforms, BufferFillUtil.toRings([point, { ...area, radiiKm: [500, 900] }], true, false), first, true);
        expect(more).toHaveLength(2);
        expect(more).toContain(first[0]);
        expect(uniforms.uBufferMaps.value).not.toBe(maps);
        expect(BufferFillUtil.updateRings(uniforms, [], more, true)).toHaveLength(0);
        expect(uniforms.uBufferCount.value).toBe(0);
    });

    it('takes smaller maps on touch devices and for many rings', () => {
        expect([BufferFillUtil.toMapSize(3, false), BufferFillUtil.toMapSize(30, false), BufferFillUtil.toMapSize(3, true)]).toEqual([1024, 512, 512]);
    });

    it('finds its places in the shader of the land, after the triangles', () => {
        const shader = { uniforms: {}, vertexShader: ShaderLib.physical.vertexShader, fragmentShader: ShaderLib.physical.fragmentShader } as unknown as WebGLProgramParametersWithUniforms;
        const uniforms = BufferFillUtil.createUniforms();
        TriangleFillUtil.patchTerrainShader(shader, TriangleFillUtil.createUniforms(), -0.0195);
        BufferFillUtil.patchTerrainShader(shader, uniforms);
        expect(shader.uniforms.uBufferMaps).toBe(uniforms.uBufferMaps);
        const main = shader.fragmentShader.indexOf('vec3 bufferPlace = toTrianglePlace');
        expect(main).toBeGreaterThan(shader.fragmentShader.indexOf('vec3 toTrianglePlace('));
        expect(main).toBeLessThan(shader.fragmentShader.indexOf('#include <opaque_fragment>'));
    });

});

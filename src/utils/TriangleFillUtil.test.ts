import { ShaderLib, WebGLProgramParametersWithUniforms } from 'three';
import { GreatCircleUtil } from './GreatCircleUtil';
import { TriangleFillUtil } from './TriangleFillUtil';
import { TFaceCorners, TriangleUtil } from './TriangleUtil';

const at = (lon: number, lat: number) => ({ text: '', lon, lat });

const isInside = (corners: TFaceCorners, lon: number, lat: number): boolean => {
    const p = GreatCircleUtil.toUnit(lon, lat);
    return TriangleFillUtil.toSides(corners).every(([x, y, z]) => p.x * x + p.y * y + p.z * z > 0);
};

describe('TriangleFillUtil', () => {

    it('tells the inside from the outside, whatever the order of the corners', () => {
        const a = at(0, 0), b = at(40, 0), c = at(20, 40);
        ([[a, b, c], [c, b, a]] as TFaceCorners[]).forEach(corners => {
            expect(isInside(corners, 20, 10)).toBe(true);
            expect(isInside(corners, 20, -1)).toBe(false);
            expect(isInside(corners, 2, 30)).toBe(false);
            // the opposite side of the earth
            expect(isInside(corners, -160, -10)).toBe(false);
        });
    });

    it('holds around a pole and across the antimeridian', () => {
        const pole: TFaceCorners = [at(0, 50), at(120, 50), at(-120, 50)];
        expect(isInside(pole, 77, 90)).toBe(true);
        expect(isInside(pole, 180, 80)).toBe(true);
        expect(isInside(pole, 60, 49)).toBe(false);
        const date: TFaceCorners = [at(170, 0), at(-170, 0), at(180, 30)];
        expect(isInside(date, 179, 5)).toBe(true);
        expect(isInside(date, -179, 5)).toBe(true);
        expect(isInside(date, 0, 5)).toBe(false);
    });

    it('covers the share of the earth the excess says', () => {
        const corners: TFaceCorners = [at(-7, 40), at(42, 20), at(10, -23)];
        let inside = 0;
        let all = 0;
        for (let lat = -89.5; lat < 90; lat++) {
            for (let lon = -179.5; lon < 180; lon++) {
                const weight = Math.cos(lat * Math.PI / 180);
                all += weight;
                inside += isInside(corners, lon, lat) ? weight : 0;
            }
        }
        expect(inside / all * 720).toBeCloseTo(TriangleUtil.toMeasures(corners).excess, 0);
    });

    it('describes the curved surface without infinite values on the flat disc', () => {
        const uniforms = TriangleFillUtil.createUniforms();
        TriangleFillUtil.updateCurvature(uniforms, 180);
        expect(uniforms.uTriangleCap.value.toArray()).toEqual([1, 1, 1].map(v => expect.closeTo(v, 9)));
        TriangleFillUtil.updateCurvature(uniforms, 0);
        const [invRadius, length] = uniforms.uTriangleCap.value.toArray();
        expect(invRadius).toBeGreaterThan(0);
        expect(invRadius).toBeLessThan(1e-3);
        // from the pole to the rim, pi of these are the disc's radius
        expect(length * Math.PI).toBeCloseTo(Math.SQRT2, 3);
    });

    it('updates the uniforms and finds its places in the shader of the land', () => {
        const uniforms = TriangleFillUtil.createUniforms();
        expect(uniforms.uTriangleCount.value).toBe(0);
        TriangleFillUtil.updateTriangles(uniforms, [TriangleUtil.create([at(0, 0), at(40, 0), at(20, 40)]), TriangleUtil.create([at(0, 0), at(40, 0), at(20, -40)])]);
        expect(uniforms.uTriangleCount.value).toBe(2);
        expect(uniforms.uTriangleSides.value.image).toMatchObject({ width: 3, height: 2 });
        // each triangle of a strip
        TriangleFillUtil.updateTriangles(uniforms, [{ ...TriangleUtil.create([at(0, 0), at(40, 0), at(20, 40)]), corners: [at(0, 0), at(40, 0), at(20, 40), at(20, -40)], joins: [[0, 1]] }]);
        expect(uniforms.uTriangleCount.value).toBe(2);
        expect(uniforms.uTriangleSides.value.image).toMatchObject({ width: 3, height: 2 });
        const shader = { uniforms: {}, vertexShader: ShaderLib.physical.vertexShader, fragmentShader: ShaderLib.physical.fragmentShader } as unknown as WebGLProgramParametersWithUniforms;
        TriangleFillUtil.patchTerrainShader(shader, uniforms, -0.0195);
        expect(shader.uniforms.uTriangleSides).toBe(uniforms.uTriangleSides);
        expect(shader.vertexShader).toContain('vTriangleHeight = -0.019500;');
        expect(shader.fragmentShader.indexOf('triangleCover')).toBeLessThan(shader.fragmentShader.indexOf('#include <opaque_fragment>'));
    });

});

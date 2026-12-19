import { GreatCircleUtil } from './GreatCircleUtil';
import { TriangleUtil } from './TriangleUtil';

const at = (lon: number, lat: number) => ({ text: '', lon, lat });
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

describe('TriangleUtil', () => {

    afterEach(() => {
        delete (globalThis as { window?: unknown }).window;
    });

    it('measures an eighth of the earth: three right angles, an excess of 90 degrees', () => {
        const { angles, sidesKm, excess, areaKm2 } = TriangleUtil.toMeasures([at(0, 90), at(170, 0), at(-100, 0)]);
        angles.forEach(angle => expect(angle).toBeCloseTo(90, 9));
        sidesKm.forEach(side => expect(side).toBeCloseTo(Math.PI / 2 * GreatCircleUtil.EARTH_RADIUS_KM, 6));
        expect(excess).toBeCloseTo(90, 9);
        expect(areaKm2 / (4 * Math.PI * GreatCircleUtil.EARTH_RADIUS_KM ** 2)).toBeCloseTo(1 / 8, 9);
    });

    it('gives the excess as the sum of the angles less 180 degrees, in either order of the corners', () => {
        const triangles = [
            [at(16.37, 48.21), at(-74.01, 40.71), at(139.69, 35.69)],
            [at(175, -20), at(-170, 10), at(160, 5)],
            // larger than an octant, around the pole
            [at(0, 10), at(120, 5), at(-120, 1)],
        ] as const;
        triangles.forEach(([a, b, c]) => {
            const measures = TriangleUtil.toMeasures([a, b, c]);
            expect(measures.excess).toBeCloseTo(sum(measures.angles) - 180, 8);
            expect(TriangleUtil.toMeasures([c, b, a]).excess).toBeCloseTo(measures.excess, 9);
        });
        expect(TriangleUtil.toMeasures(triangles[2]).excess).toBeGreaterThan(270);
    });

    it('is exact for small triangles, whose area is the flat one', () => {
        const { excess, areaKm2, sidesKm } = TriangleUtil.toMeasures([at(0, 0), at(0.1, 0), at(0, 0.1)]);
        expect(areaKm2 / (sidesKm[0] * sidesKm[2] / 2)).toBeCloseTo(1, 5);
        expect(excess * 3600).toBeCloseTo(0.3142, 3);
    });

    it('refuses corners that do not define a triangle', () => {
        expect(TriangleUtil.isDefined([at(0, 0), at(0, 0), at(10, 10)])).toBe(false);
        expect(TriangleUtil.isDefined([at(0, 0), at(180, 0), at(10, 10)])).toBe(false);
        // on one great circle, within half of it and all around
        expect(TriangleUtil.isDefined([at(0, 0), at(20, 0), at(50, 0)])).toBe(false);
        expect(TriangleUtil.isDefined([at(0, 0), at(120, 0), at(-120, 0)])).toBe(false);
        // thin, but a triangle
        expect(TriangleUtil.isDefined([at(0, 0), at(90, 0), at(90, 0.02)])).toBe(true);
    });

    it('finds the middle, also across the antimeridian', () => {
        const [lon, lat] = TriangleUtil.toCenter([at(170, 0), at(-170, 0), at(180, 30)]);
        expect(Math.abs(lon)).toBeCloseTo(180, 6);
        expect(lat).toBeGreaterThan(5);
        expect(lat).toBeLessThan(15);
    });

    it('marks the angles with arcs from side to side, within the triangle', () => {
        const corners = [at(0, 0), at(40, 0), at(20, 40)] as const;
        const marks = TriangleUtil.toAngleMarks(corners);
        const { angles } = TriangleUtil.toMeasures(corners);
        marks.forEach(({ arc, middle }, i) => {
            const corner = corners[i];
            const points = arc.flat();
            const end = ([lon, lat]: [number, number]) => ({ lon, lat });
            const radius = GreatCircleUtil.toAngleDeg(corner, end(points[0]));
            points.forEach(p => expect(GreatCircleUtil.toAngleDeg(corner, end(p))).toBeCloseTo(radius, 6));
            // the arc spans the angle
            expect(TriangleUtil.toMeasures([corner, end(points[0]), end(points[points.length - 1])]).angles[0]).toBeCloseTo(angles[i], 4);
            expect(TriangleUtil.toMeasures([corner, end(points[0]), end(middle)]).angles[0]).toBeCloseTo(angles[i] / 2, 4);
        });
        // another triangle's arcs have another radius
        const other = TriangleUtil.toAngleMarks(corners, 1)[0].arc[0][0];
        expect(GreatCircleUtil.toAngleDeg(corners[0], { lon: other[0], lat: other[1] })).toBeLessThan(GreatCircleUtil.toAngleDeg(corners[0], { lon: marks[0].arc[0][0][0], lat: marks[0].arc[0][0][1] }));
    });

    it('keeps the arc of a wide angle clear of the opposite side', () => {
        const corners = [at(-20, 0), at(20, 0), at(0, 2)] as const;
        const [, , wide] = TriangleUtil.toAngleMarks(corners);
        wide.arc.flat().forEach(([, lat]) => expect(lat).toBeGreaterThan(0.9));
    });

    it('labels a place shared by visible triangles once', () => {
        const named = (text: string, lon: number, lat: number) => ({ text, lon, lat });
        const first = TriangleUtil.create([named('Rome', 12.5, 41.9), named('Oslo', 10.7, 59.9), named('Cairo', 31.2, 30)]);
        const second = TriangleUtil.create([named('Oslo', 10.7, 59.9), named('Rome', 12.5, 41.9), named('Paris', 2.3, 48.9)]);
        expect(TriangleUtil.toLabelled([first, second])).toEqual([[true, true, true], [false, false, true]]);
        expect(TriangleUtil.toLabelled([{ ...first, visible: false }, second])).toEqual([[false, false, false], [true, true, true]]);
    });

    it('lists a triangle by its corners, a strip by its first and last one', () => {
        const triangle = TriangleUtil.create([at(0, 0), { text: 'Rome', lon: 10, lat: 0 }, at(0, 10)]);
        expect(TriangleUtil.toListText(triangle)).toBe('A – Rome – C');
        expect(TriangleUtil.toListText({ ...triangle, corners: [...triangle.corners, at(10, 10)], joins: [[1, 2]] })).toBe('A … D · 2 triangles');
        expect([0, 25, 26, 53].map(TriangleUtil.toCornerName)).toEqual(['A', 'Z', 'A1', 'B2']);
    });

    it('formats the numbers by their size', () => {
        expect(TriangleUtil.formatExcess(90)).toBe('90.00°');
        expect(TriangleUtil.formatExcess(0.5)).toBe(`30' 00"`);
        expect(TriangleUtil.formatExcess(0.99999)).toBe('1.00°');
        expect(TriangleUtil.formatExcess(59.9 / 3600)).toBe(`1' 00"`);
        expect(TriangleUtil.formatExcess(0.3142 / 3600)).toBe('0.31"');
        expect(TriangleUtil.formatSum(90)).toBe('270.00°');
        expect(TriangleUtil.formatSum(0.000087)).toBe('180.000087°');
        expect(TriangleUtil.formatArea(63758235)).toBe('63.76 million km²');
        expect(TriangleUtil.formatArea(61821.4)).toBe('61,821 km²');
    });

    it('stores triangles in the browser, invalid ones are dropped', () => {
        const map = new Map<string, string>();
        (globalThis as { window?: unknown }).window = { localStorage: { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k, v); } } };
        expect(TriangleUtil.load()).toEqual([]);
        const triangle = TriangleUtil.create([at(0, 0), at(10, 0), { text: 'C', lon: 0, lat: 10 }]);
        const line = TriangleUtil.create([at(0, 0), at(10, 0), at(20, 0)]);
        expect(TriangleUtil.save([triangle, line])).toBe(true);
        expect(TriangleUtil.load()).toEqual([triangle]);
        // one stored before there were strips
        const { joins: _joins, ...earlier } = triangle;
        map.set('globe.triangles.v1', JSON.stringify([earlier]));
        expect(TriangleUtil.load()).toEqual([triangle]);
        // a strip, and one whose second join is to a side between two triangles: its valid part
        const strip = { ...triangle, corners: [...triangle.corners, at(10, 10), at(20, 5)], joins: [[1, 2], [1, 3]] as [number, number][] };
        map.set('globe.triangles.v1', JSON.stringify([strip, { ...strip, joins: [[1, 2], [1, 2]] }, { ...strip, joins: [[1, 9]] }]));
        expect(TriangleUtil.load()).toEqual([strip, { ...strip, corners: strip.corners.slice(0, 4), joins: [[1, 2]] }, triangle]);
        map.set('globe.triangles.v1', '[{"corners":[1,2]},null]');
        expect(TriangleUtil.load()).toEqual([]);
    });

    it('writes angles in decimal degrees for formulas', () => {
        expect(TriangleUtil.formatDegrees(47.7)).toBe('47.70°');
        expect(TriangleUtil.formatDegrees(1)).toBe('1.00°');
        expect(TriangleUtil.formatDegrees(0.24611)).toBe('0.246°');
        expect(TriangleUtil.formatDegrees(0.0000012345)).toBe('0.00000123°');
        expect(TriangleUtil.formatDegrees(0)).toBe('0.00°');
    });

});

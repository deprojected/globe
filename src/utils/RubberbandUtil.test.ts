import { RubberbandUtil } from './RubberbandUtil';
import { TriangleUtil } from './TriangleUtil';

const A = { text: 'A', lon: 0, lat: 0 };
const B = { text: 'B', lon: 20, lat: 0 };
const C = { text: 'C', lon: 10, lat: 20 };
const PLACE = { lon: 10, lat: -20 };

describe('RubberbandUtil', () => {

    it('runs from the start of a great circle to the mouse', () => {
        expect(RubberbandUtil.toRubberband('circleTo', [A], undefined, PLACE)).toEqual({ kind: 'circle', lines: [[A, PLACE]] });
        expect(RubberbandUtil.toRubberband('circleTo', [A], undefined, undefined)).toBeUndefined();
    });

    it('shows the sides of a triangle, the one between picked corners also off the globe', () => {
        expect(RubberbandUtil.toRubberband('triangleB', [A], undefined, PLACE)?.lines).toEqual([[A, PLACE]]);
        expect(RubberbandUtil.toRubberband('triangleC', [A, B], undefined, PLACE)).toEqual({ kind: 'triangle', lines: [[A, B], [A, PLACE], [B, PLACE]] });
        expect(RubberbandUtil.toRubberband('triangleC', [A, B], undefined, undefined)?.lines).toEqual([[A, B]]);
    });

    it('shows the sides a next corner of a strip would add, none where it can not be added', () => {
        const strip = TriangleUtil.create([A, B, C]);
        expect(RubberbandUtil.toRubberband('triangleNext', [], strip, PLACE)?.lines).toEqual([[A, PLACE], [B, PLACE]]);
        expect(RubberbandUtil.toRubberband('triangleNext', [], strip, { lon: 10, lat: 5 })).toBeUndefined();
        expect(RubberbandUtil.toRubberband('triangleNext', [], strip, undefined)).toBeUndefined();
    });

    it('runs from where something lies to where it is moved, a dot marks its place also off the globe', () => {
        expect(RubberbandUtil.toMoveRubberband(A, PLACE)).toEqual({ kind: 'drawing', lines: [[A, PLACE]], dots: [[0, 0]] });
        expect(RubberbandUtil.toMoveRubberband(A, undefined)).toEqual({ kind: 'drawing', lines: [], dots: [[0, 0]] });
    });

    it('shows the outline of a buffer at the radius under the mouse', () => {
        const point = { type: 'Point' as const, coordinates: [10, 20] };
        expect(RubberbandUtil.toBufferRubberband(point, 500)?.rings).toHaveLength(1);
        expect(RubberbandUtil.toBufferRubberband(point, undefined)).toBeUndefined();
        expect(RubberbandUtil.toBufferRubberband(undefined, 500)).toBeUndefined();
    });

    it('leaves out lines without a great circle of their own, and has none before the first place or for a label', () => {
        expect(RubberbandUtil.toRubberband('circleTo', [A], undefined, A)).toBeUndefined();
        expect(RubberbandUtil.toRubberband('circleTo', [A], undefined, { lon: 180, lat: 0 })).toBeUndefined();
        expect(RubberbandUtil.toRubberband('circleFrom', [], undefined, PLACE)).toBeUndefined();
        expect(RubberbandUtil.toRubberband('label', [], undefined, PLACE)).toBeUndefined();
        expect(RubberbandUtil.toRubberband(undefined, [], undefined, PLACE)).toBeUndefined();
    });

    it('shows a line or polygon being drawn, the polygon closed, with a dot at each vertex', () => {
        expect(RubberbandUtil.toDrawingRubberband('line', [], 'grid', [0, 0])).toBeUndefined();
        expect(RubberbandUtil.toDrawingRubberband('point', [], 'grid', [0, 0])).toBeUndefined();
        expect(RubberbandUtil.toDrawingRubberband('line', [[0, 0]], 'grid', undefined)).toEqual({ kind: 'drawing', lines: [], rings: [], dots: [[0, 0]] });
        expect(RubberbandUtil.toDrawingRubberband('polygon', [[0, 0], [10, 0]], 'grid', [10, 10])).toEqual({ kind: 'drawing', lines: [], rings: [[[0, 0], [10, 0], [10, 10], [0, 0]]], dots: [[0, 0], [10, 0]] });
        expect(RubberbandUtil.toDrawingRubberband('line', [[0, 50]], 'shortest', [90, 50])?.rings?.[0].length).toBeGreaterThan(50);
    });

});

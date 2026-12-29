import { BufferUtil } from './BufferUtil';
import { GreatCircleUtil } from './GreatCircleUtil';
import { TLabelProjector } from './LabelPickUtil';
import { GroundLabelUtil } from './GroundLabelUtil';
import { ISnapContent, SnapContentUtil } from './SnapContentUtil';
import { SnapUtil } from './SnapUtil';
import { SymbologyUtil } from './SymbologyUtil';
import { TriangleUtil } from './TriangleUtil';

const flat: TLabelProjector = (lon, lat) => ({ x: lon * 10, y: -lat * 10 });
const ALL = { point: true, vertex: true, crossing: true, edge: true };
const content = (change: Partial<ISnapContent>): ISnapContent => ({ circles: [], triangles: [], buffers: [], symbology: SymbologyUtil.defaults(), ...change });
const snap = (c: ISnapContent, lon: number, lat: number) => SnapUtil.find(SnapContentUtil.toLayers(c), lon * 10, -lat * 10, { lon, lat }, flat, ALL, 8);

const circle = GreatCircleUtil.create({ text: 'a', lon: 0, lat: 0 }, { text: 'b', lon: 40, lat: 0 });
const triangle = TriangleUtil.create([{ text: 'x', lon: 20, lat: -10 }, { text: '', lon: 20, lat: 20 }, { text: 'z', lon: 50, lat: 10 }]);
const buffer = BufferUtil.create('here', { type: 'Point', coordinates: [0, 0] }, 1111.95);

describe('SnapContentUtil', () => {

    it('snaps to the ends of a great circle, to it and to the rest of it', () => {
        const c = content({ circles: [circle] });
        expect(snap(c, 40.2, 0.2)).toMatchObject({ kind: 'point', text: 'b', lon: 40, lat: 0 });
        expect(snap(c, 13.33, 0.3)).toMatchObject({ kind: 'edge', text: 'on a – b' });
        expect(snap(c, 100, 0.3)).toMatchObject({ kind: 'edge' });
    });

    it('snaps to the corners and sides of a triangle, and to its crossings with a circle', () => {
        const c = content({ circles: [circle], triangles: [triangle] });
        expect(snap(c, 20, 19.8)).toMatchObject({ kind: 'point', text: 'B' });
        const crossing = snap(c, 20.2, 0.2)!;
        expect(crossing.kind).toBe('crossing');
        expect(crossing.lon).toBeCloseTo(20, 6);
        expect(crossing.lat).toBeCloseTo(0, 6);
        // the rest of the circle of a side, only while it is drawn
        const symbology = SymbologyUtil.defaults();
        const rest = (restShown: boolean) => snap(content({ triangles: [triangle], symbology: { ...symbology, triangle: { ...symbology.triangle, restShown } } }), 20, -40);
        expect(rest(true)).toMatchObject({ kind: 'edge' });
        expect(rest(false)).toBeUndefined();
    });

    it('snaps to the rings of a buffer and the feature it was made from, where that is drawn', () => {
        const symbology = SymbologyUtil.defaults();
        const look = (featureShown: boolean) => ({ ...symbology, buffer: { ...symbology.buffer, featureShown } });
        const c = content({ buffers: [buffer], symbology: look(true) });
        const ring = snap(c, 10.2, 0.03)!;
        expect(ring).toMatchObject({ kind: 'edge' });
        expect(ring.text).toContain('here · ');
        expect(ring.lon).toBeCloseTo(10, 2);
        expect(snap(c, 0.2, 0)).toMatchObject({ kind: 'point', text: 'here' });
        expect(snap(content({ buffers: [buffer], symbology: look(false) }), 0.2, 0)).toBeUndefined();
        expect(snap(content({ buffers: [buffer], circles: [circle] }), 10.2, 0.2)).toMatchObject({ kind: 'crossing' });
    });

    it('passes a name on, but neither coordinates nor the letter of a corner', () => {
        const unnamed = GreatCircleUtil.create({ text: GroundLabelUtil.formatCoordinates(0, 0), lon: 0, lat: 0 }, { text: 'b', lon: 40, lat: 0 });
        expect(snap(content({ circles: [unnamed] }), 40, 0)?.name).toBe('b');
        expect(snap(content({ circles: [unnamed] }), 0, 0)).toMatchObject({ kind: 'point', name: undefined });
        expect(snap(content({ triangles: [triangle] }), 20, 20)).toMatchObject({ text: 'B', name: undefined });
        expect(snap(content({ triangles: [triangle] }), 50, 10)?.name).toBe('z');
    });

    it('leaves out what is hidden, and keeps the lines of what did not change', () => {
        expect(SnapContentUtil.toLayers(content({ circles: [{ ...circle, visible: false }], triangles: [{ ...triangle, visible: false }], buffers: [{ ...buffer, visible: false }] }))).toEqual([]);
        expect(SnapContentUtil.toLayers(content({ circles: [circle] }))[0]).toBe(SnapContentUtil.toLayers(content({ circles: [circle] }))[0]);
    });

});

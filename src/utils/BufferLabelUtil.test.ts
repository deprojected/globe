import { TGeoJsonLayerGeometry } from '../components/types/IGeoJsonLayer';
import { BufferLabelUtil } from './BufferLabelUtil';
import { BufferUtil } from './BufferUtil';
import { GroundNameUtil, INameText, IPlacedName } from './GroundNameUtil';
import { LineGapUtil } from './LineGapUtil';
import { TLonLat } from './GreatCircleUtil';

const measure = (text: string): INameText => ({ lines: [text], w: text.length * GroundNameUtil.FONT_PX * 0.6 + GroundNameUtil.PAD_PX * 2, h: GroundNameUtil.FONT_PX * 1.2 + GroundNameUtil.PAD_PX * 2 });
const point = (lon: number, lat: number): TGeoJsonLayerGeometry => ({ type: 'Point', coordinates: [lon, lat] });
const square: TGeoJsonLayerGeometry = { type: 'Polygon', coordinates: [[[-10, 40], [10, 40], [10, 50], [-10, 50], [-10, 40]]] };

const middle = ({ grid: { nx, ny, lons, lats } }: IPlacedName): TLonLat => {
    // of the middle column, between its rows
    const [a, b] = [nx >> 1, ny * (nx + 1) + (nx >> 1)];
    return [(((lons[a] + lons[b]) / 2 + 540) % 360 + 360) % 360 - 180, (lats[a] + lats[b]) / 2];
};

const place = (buffers: ReturnType<typeof BufferUtil.create>[], size = 250) => GroundNameUtil.place([BufferLabelUtil.toCandidates(buffers, size, measure, 'test')])[0];

describe('BufferLabelUtil', () => {

    it('puts every radius on its ring, in the direction of the click', () => {
        [point(16, 48), square, point(179, 10), point(0, 80)].forEach(source => {
            const [lon, lat] = BufferLabelUtil.toNameAnchor(source);
            const at = [lon > 170 ? -165 : lon + 15, lat - 8];
            const buffer = { ...BufferUtil.create('a', source, 1000, at), radiiKm: [1000, 2000, 3000] };
            const names = place([buffer]);
            expect(names.map(({ text }) => text.lines[0])).toEqual(['1,000 km', '2,000 km', '3,000 km']);
            names.forEach((name, i) => expect(Math.abs(BufferUtil.toDistanceKm(source, ...middle(name)) - buffer.radiiKm[i])).toBeLessThan(name.heightKm * 0.35));
        });
    });

    it('leaves one gap in each ring, as long as its label', () => {
        const buffer = { ...BufferUtil.create('a', point(16, 48), 500, [16, 43]), radiiKm: [500, 1500] };
        const names = place([buffer]);
        buffer.radiiKm.forEach((radiusKm, i) => {
            const [ring] = BufferUtil.toOutline(buffer.source, radiusKm);
            const pieces = LineGapUtil.cutPath(ring, names);
            // the ring starts somewhere else, so what is left is in two pieces, or in one where it starts in the gap
            expect(pieces.length).toBeGreaterThanOrEqual(1);
            expect(pieces.length).toBeLessThanOrEqual(2);
            const toLength = (path: TLonLat[]) => path.slice(1).reduce((sum, [lon, lat], k) => sum + Math.hypot((lon - path[k][0]) * Math.cos(lat * Math.PI / 180), lat - path[k][1]) * 111.195, 0);
            const gap = toLength(ring) - pieces.reduce((sum, piece) => sum + toLength(piece), 0);
            const width = GroundNameUtil.toBlockKm(names[i].text, names[i].heightKm).widthKm;
            expect(gap).toBeGreaterThan(width);
            expect(gap).toBeLessThan(width * 1.35);
        });
        const [ring] = BufferUtil.toOutline(buffer.source, 500);
        expect(LineGapUtil.cutPath(ring, [])).toEqual([ring]);
    });

    it('finds the gap in a line with fewer places than the label is long', () => {
        const buffer = BufferUtil.create('a', point(0, 0), 500, [0, -4]);
        const [name] = place([buffer]);
        const [, lat] = middle(name);
        expect(LineGapUtil.cutPath([[-30, lat], [30, lat]], [name])).toHaveLength(2);
    });

    it('takes smaller letters for small rings and rings close to each other', () => {
        expect(BufferLabelUtil.toSizes([1000, 3000], 250)).toEqual([250, 250]);
        expect(BufferLabelUtil.toSizes([100, 1000, 1100], 250)).toEqual([60, 60, 60].map(size => expect.closeTo(size, 6)));
        // the feature is between them
        expect(BufferLabelUtil.toSizes([-100, 200], 250)).toEqual([60, 120]);
        const [small] = place([BufferUtil.create('a', point(0, 0), 10, [0, 0.1])]);
        expect(small.heightKm).toBeLessThan(6);
    });

    it('labels a buffer without a place clicked where the text is level, hidden ones not', () => {
        const buffer = BufferUtil.create('a', point(16, 48), 1000);
        const [name] = place([buffer]);
        // a grid step (0.5°) of the place and one of the text
        expect(Math.abs(middle(name)[0] - 16)).toBeLessThan(1);
        expect(Math.abs(middle(name)[1] - (48 - 1000 / 111.2))).toBeLessThan(0.5);
        expect(place([{ ...buffer, visible: false }])).toHaveLength(0);
    });

    it('puts the name on a point, half way along a line, inside of a polygon', () => {
        expect(BufferLabelUtil.toNameAnchor(point(16, 48))).toEqual([16, 48]);
        const [lon, lat] = BufferLabelUtil.toNameAnchor({ type: 'MultiLineString', coordinates: [[[0, 5], [1, 5]], [[170, 0], [-170, 0], [-160, 0]]] });
        expect([lon, lat]).toEqual([expect.closeTo(-175, 6), 0]);
        const inside = BufferLabelUtil.toNameAnchor(square);
        expect(BufferUtil.toDistanceKm(square, inside[0], inside[1])).toBe(0);
    });

    it('keeps the place of the label with a stored buffer, without an invalid one', () => {
        const buffer = BufferUtil.create('a', square, 500, [20, 45]);
        expect(BufferUtil.sanitize(JSON.parse(JSON.stringify(buffer)))).toEqual(buffer);
        expect(BufferUtil.sanitize({ ...buffer, labelAt: ['x', 95] })!.labelAt).toBeUndefined();
    });

});

import { ITriangle } from '../components/types/ITriangle';
import { GreatCircleUtil } from './GreatCircleUtil';
import { TriangleStripUtil } from './TriangleStripUtil';
import { TriangleUtil } from './TriangleUtil';
import { GeoUtil } from './GeoUtil';

const at = (lon: number, lat: number, text = '') => ({ text, lon, lat });
const grow = (strip: ITriangle, ...places: [number, number][]): ITriangle => places.reduce((t, [lon, lat]) => {
    const side = TriangleStripUtil.toJoin(t, { lon, lat });
    if (typeof side === 'string') {
        throw new Error(`${side} at ${lon} ${lat}`);
    }
    return TriangleStripUtil.extend(t, at(lon, lat), side);
}, strip);
const first = () => TriangleUtil.create([at(0, 0), at(10, 0), at(5, 8)]);
/**
 * up along a meridian, zigzag, beyond the pole circle
 */
const meridian = () => grow(first(), [15, 9], [8, 17], [19, 18], [11, 27], [24, 28], [14, 38], [30, 40], [18, 50]);
const toSurvey = (strip: ITriangle, factor = 1) => {
    const faces = TriangleUtil.toFaces(strip);
    const [a, b] = strip.corners;
    return TriangleStripUtil.toSurvey(GreatCircleUtil.toDistanceKm(a, b) * factor, faces, TriangleUtil.toFaceCorners(strip).map(TriangleUtil.toMeasures));
};

describe('TriangleStripUtil', () => {

    it('joins a corner to the side giving the best angles, never to one between two triangles', () => {
        expect(TriangleStripUtil.toJoin(first(), at(5, -8))).toEqual([0, 1]);
        expect(TriangleStripUtil.toJoin(first(), at(15, 9))).toEqual([1, 2]);
        // both sides at C face it: closest to AC, and the better angles there
        expect(TriangleStripUtil.toJoin(first(), at(-4, 9))).toEqual([2, 0]);
        const strip = meridian();
        expect(strip.joins).toHaveLength(8);
        const sides = TriangleUtil.toSides(strip);
        expect(sides).toHaveLength(3 + 2 * 8);
        expect(new Set(sides.map(([a, b]) => `${Math.min(a, b)}-${Math.max(a, b)}`)).size).toBe(sides.length);
    });

    it('refuses corners at another one or inside of the strip', () => {
        expect(TriangleStripUtil.toJoin(first(), at(10, 0))).toBe('corner');
        expect(TriangleStripUtil.toJoin(first(), at(10.1, -0.1))).toBe('corner');
        expect(TriangleStripUtil.toJoin(first(), at(5, 3))).toBe('inside');
    });

    it('never overlaps: every place is in one triangle at most', () => {
        // places all around, also ones far off and behind the strip
        let strip = first();
        let seed = 7;
        const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
        for (let i = 0; i < 60; i++) {
            const place = at(random() * 80 - 35, random() * 80 - 35);
            const side = TriangleStripUtil.toJoin(strip, place);
            if (typeof side !== 'string') {
                strip = TriangleStripUtil.extend(strip, place, side);
            }
        }
        expect(strip.joins.length).toBeGreaterThan(8);
        const faces = TriangleUtil.toFaceCorners(strip);
        const inside = (corners: typeof faces[number], lon: number, lat: number) => {
            const p = GeoUtil.toUnitVector(lon, lat);
            const units = corners.map(c => GeoUtil.toUnitVector(c.lon, c.lat));
            return units.every((u, i) => {
                const n = u.clone().cross(units[(i + 1) % 3]);
                return n.dot(p) * n.dot(units[(i + 2) % 3]) > 1e-9;
            });
        };
        for (let lon = -44.5; lon < 55; lon += 1) {
            for (let lat = -44.5; lat < 55; lat += 1) {
                expect(faces.filter(face => inside(face, lon, lat)).length).toBeLessThanOrEqual(1);
            }
        }
    });

    it('refuses a place in a notch from where no whole side is in sight', () => {
        const corners = [[0,0],[10,0],[5,8],[7,24],[-14,-5],[-19,43],[-14,-26],[30,37],[1,-15],[-15,-20],[-9,-27],[30,8],[33,24],[-29,8],[-25,34],[1,-16],[-34,-33],[44,38],[16,-6],[-31,7],[-30,44],[9,-28],[44,0],[21,-20],[8,45],[25,-21]];
        const joins = [[1,2],[2,3],[3,4],[0,1],[5,3],[1,6],[4,2],[6,8],[3,7],[7,11],[4,5],[5,13],[8,10],[13,4],[12,7],[11,3],[13,14],[14,5],[10,15],[11,12],[8,1],[7,17],[15,21]] as [number, number][];
        expect(TriangleStripUtil.toJoin({ id: 'a', visible: true, arcShown: false, verticalsShown: true, corners: corners.map(([lon, lat]) => at(lon, lat)), joins }, at(30, 29))).toBe('overlap');
    });

    it('drops the last corner again, the first triangle stays', () => {
        const strip = grow(first(), [15, 9]);
        expect(TriangleStripUtil.shorten(strip)).toEqual({ ...strip, corners: strip.corners.slice(0, 3), joins: [] });
        const single = first();
        expect(TriangleStripUtil.shorten(single)).toBe(single);
    });

    it('finds the radius from one length and the angles', () => {
        [first(), meridian(), TriangleUtil.create([at(0, 90), at(170, 0), at(-100, 0)]), TriangleUtil.create([at(0, 0), at(0.3, 0), at(0.1, 0.3)])].forEach(strip => {
            const survey = toSurvey(strip);
            expect(survey.radiusKm).toBeCloseTo(GreatCircleUtil.EARTH_RADIUS_KM, 3);
            expect(survey.areaKm2 / TriangleUtil.toTotals(strip).areaKm2).toBeCloseTo(1, 6);
        });
        expect(TriangleStripUtil.toStripSurvey(first()).arc).toBeUndefined();
        const { arc, excess, radiusKm } = TriangleStripUtil.toStripSurvey(meridian());
        expect(arc!.lengthKm).toBeCloseTo(GreatCircleUtil.toDistanceKm(arc!.from, arc!.to), 3);
        expect(arc!.radiusKm).toBeCloseTo(GreatCircleUtil.EARTH_RADIUS_KM, 3);
        expect(radiusKm).toBeCloseTo(GreatCircleUtil.EARTH_RADIUS_KM, 3);
        expect(excess).toBeCloseTo(TriangleUtil.toTotals(meridian()).excess, 9);
    });

    it('assumes no radius: the same angles with a baseline twice as long are those of an earth twice as large', () => {
        const survey = toSurvey(meridian(), 2);
        expect(survey.radiusKm).toBeCloseTo(2 * GreatCircleUtil.EARTH_RADIUS_KM, 3);
        expect(survey.arcKm).toBeCloseTo(2 * toSurvey(meridian()).arcKm, 3);
    });

    it('gives on one meridian the difference of the latitudes as the angle of the verticals', () => {
        // the first and the last triangle symmetric to the meridian of 15 degrees
        const { from, to, verticalsDeg } = TriangleStripUtil.toStripSurvey(grow(TriangleUtil.create([at(10, 0), at(20, 0), at(15, 8)]), [24, 9], [15, 18], [6, 9])).arc!;
        expect(from.lon).toBeCloseTo(15, 9);
        expect(verticalsDeg).toBeGreaterThan(5);
        const straight = TriangleStripUtil.toStripSurvey(grow(TriangleUtil.create([at(10, 0), at(20, 0), at(15, 8)]), [15, -8])).arc!;
        expect(straight.verticalsDeg).toBeCloseTo(straight.from.lat - straight.to.lat, 9);
        expect(to).not.toEqual(from);
    });

});

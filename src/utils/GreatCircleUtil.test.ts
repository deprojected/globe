import { FlightUtil } from './FlightUtil';
import { GreatCircleUtil, TLonLat } from './GreatCircleUtil';

const vienna = { text: 'Vienna', lon: 16.37, lat: 48.21 };
const newYork = { text: 'New York', lon: -74.0, lat: 40.71 };
const tokyo = { text: 'Tokyo', lon: 139.7, lat: 35.7 };
const sanFrancisco = { text: 'San Francisco', lon: -122.4, lat: 37.8 };

const flat = (runs: TLonLat[][]) => runs.flat();
const stepDeg = (a: TLonLat, b: TLonLat) => GreatCircleUtil.toAngleDeg({ lon: a[0], lat: a[1] }, { lon: b[0], lat: b[1] });
const length = (runs: TLonLat[][]) => runs.reduce((sum, run) => sum + run.slice(1).reduce((s, p, i) => s + stepDeg(run[i], p), 0), 0);

describe('GreatCircleUtil', () => {

    it('measures the distance the short way', () => {
        expect(GreatCircleUtil.toDistanceKm(vienna, newYork)).toBeGreaterThan(6750);
        expect(GreatCircleUtil.toDistanceKm(vienna, newYork)).toBeLessThan(6850);
        expect(GreatCircleUtil.toDistanceKm({ lon: 0, lat: 0 }, { lon: 90, lat: 0 })).toBeCloseTo(Math.PI / 2 * GreatCircleUtil.EARTH_RADIUS_KM, 3);
    });

    it('needs two places that are neither the same nor opposite', () => {
        expect(GreatCircleUtil.isDefined(vienna, newYork)).toBe(true);
        expect(GreatCircleUtil.isDefined(vienna, { lon: vienna.lon, lat: vienna.lat })).toBe(false);
        expect(GreatCircleUtil.isDefined({ lon: 10, lat: 20 }, { lon: -170, lat: -20 })).toBe(false);
    });

    it('runs the arc from the start to the end and the rest around the circle back', () => {
        const { arc, rest } = GreatCircleUtil.toPath(vienna, newYork);
        expect(flat(arc)[0]).toEqual([vienna.lon, vienna.lat]);
        expect(flat(arc)[flat(arc).length - 1]).toEqual([newYork.lon, newYork.lat]);
        expect(flat(rest)[0]).toEqual([newYork.lon, newYork.lat]);
        expect(flat(rest)[flat(rest).length - 1]).toEqual([vienna.lon, vienna.lat]);
        // the two parts make the whole circle
        const arcDeg = GreatCircleUtil.toAngleDeg(vienna, newYork);
        expect(length(arc)).toBeCloseTo(arcDeg, 3);
        expect(length(rest)).toBeCloseTo(360 - arcDeg, 3);
        // in steps finer than the terrain grid
        for (const run of [...arc, ...rest]) {
            for (let i = 1; i < run.length; i++) {
                expect(stepDeg(run[i - 1], run[i])).toBeLessThanOrEqual(GreatCircleUtil.STEP_DEG + 1e-9);
            }
        }
    });

    it('heads north from Vienna to New York (the great circle passes north of both)', () => {
        const { arc } = GreatCircleUtil.toPath(vienna, newYork);
        const maxLat = Math.max(...flat(arc).map(p => p[1]));
        expect(maxLat).toBeGreaterThan(52);
    });

    it('splits the line where it crosses the antimeridian, with the crossing in both runs', () => {
        const { arc } = GreatCircleUtil.toPath(tokyo, sanFrancisco);
        expect(arc.length).toBe(2);
        const [west, east] = arc;
        expect(west[west.length - 1][0]).toBe(180);
        expect(east[0][0]).toBe(-180);
        expect(west[west.length - 1][1]).toBeCloseTo(east[0][1], 9);
        for (const run of arc) {
            for (let i = 1; i < run.length; i++) {
                expect(Math.abs(run[i][0] - run[i - 1][0])).toBeLessThan(180);
            }
        }
    });

    it('splits a westward crossing too', () => {
        const runs = GreatCircleUtil.splitAtAntimeridian([[-179, 0], [179, 2]]);
        expect(runs).toEqual([[[-179, 0], [-180, 1]], [[180, 1], [179, 2]]]);
    });

    it('takes the next unused flight color', () => {
        const first = GreatCircleUtil.create(vienna, newYork, []);
        expect(first.color).toBe(FlightUtil.COLORS[0]);
        expect(GreatCircleUtil.create(tokyo, sanFrancisco, [first]).color).toBe(FlightUtil.COLORS[1]);
    });

    it('restores stored circles and drops unusable ones', () => {
        const circle = GreatCircleUtil.create(vienna, newYork, []);
        expect(GreatCircleUtil.sanitize(JSON.parse(JSON.stringify(circle)))).toEqual(circle);
        expect(GreatCircleUtil.sanitize({ ...circle, to: { ...vienna } })).toBeUndefined();
        expect(GreatCircleUtil.sanitize({ ...circle, from: { lon: 1 } })).toBeUndefined();
        expect(GreatCircleUtil.sanitize({ from: vienna, to: newYork })).toMatchObject({ visible: true, labelsVisible: true, length: 50 });
    });

});

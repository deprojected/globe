import { GreatCircleUtil } from './GreatCircleUtil';
import { WaveUtil } from './WaveUtil';

const SOURCE = { lon: 10, lat: 50, width: 500, height: 300, west: -250, east: 250, seed: 3 };
const UNIT_KM = 1000 / 430;

/** the length of a stroke's side, whose places are between two others of its latitude */
const toRows = (places: number[][]) => {
    const rows: number[][][] = [];
    places.forEach(place => {
        const row = rows.at(-1);
        if (row && Math.abs(row[0][1] - place[1]) < 1e-9) {
            row.push(place);
        } else {
            rows.push([place]);
        }
    });
    return rows;
};

describe('WaveUtil', () => {

    const none = () => false;

    it('has strokes along the parallels, the same for the same place, most by the foot of the drawing', () => {
        const mesh = WaveUtil.toMesh([SOURCE], UNIT_KM, none);
        expect(WaveUtil.toMesh([SOURCE], UNIT_KM, none)).toEqual(mesh);
        expect(toRows(mesh.places).every(row => row.length > 1)).toBe(true);
        const foot = SOURCE.lat - SOURCE.height / 2 * UNIT_KM / GreatCircleUtil.EARTH_RADIUS_KM * 180 / Math.PI;
        const lats = mesh.places.map(([, lat]) => lat);
        expect(Math.max(...lats)).toBeLessThan(SOURCE.lat);
        expect(Math.min(...lats)).toBeLessThan(foot);
    });

    it('ends them at a coast', () => {
        const { places } = WaveUtil.toMesh([SOURCE], UNIT_KM, lon => lon > 10);
        expect(places.length).toBeGreaterThan(20);
        expect(places.every(([lon]) => lon <= 10)).toBe(true);
    });

    it('keeps their size by a smaller drawing, which has fewer', () => {
        const small = { ...SOURCE, width: 250, height: 150, west: -125, east: 125 };
        const [all, fewer] = [SOURCE, small].map(source => toRows(WaveUtil.toMesh([source], UNIT_KM, none).places));
        expect(fewer.length).toBeLessThan(all.length * 0.7);
        // the two sides of a stroke are as far apart
        expect(fewer[1][0][1] - fewer[0][0][1]).toBeCloseTo(all[1][0][1] - all[0][0][1], 9);
    });

    it('goes all around the pole', () => {
        const { places } = WaveUtil.toMesh([{ ...SOURCE, lat: 89.9 }], UNIT_KM, none);
        const quarters = new Set(places.map(([lon]) => Math.floor((lon + 180) / 90) % 4));
        expect(quarters.size).toBe(4);
        expect(places.every(([, lat]) => lat > 80 && lat < 90)).toBe(true);
    });

});

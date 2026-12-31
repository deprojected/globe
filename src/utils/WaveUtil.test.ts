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

    it('has more or fewer of them by the amount, the ones there stay as they are', () => {
        [SOURCE, { ...SOURCE, lat: 89 }].forEach(source => {
            const strokes = [0, 0.2, 0.5, 0.7, 1].map(amount => {
                const { places, phases } = WaveUtil.toMesh([source], UNIT_KM, none, amount);
                return new Set(places.map((place, i) => [...place, phases[i]].join()));
            });
            expect(strokes[0].size).toBe(0);
            for (let i = 1; i < strokes.length; i++) {
                expect(strokes[i].size).toBeGreaterThan(strokes[i - 1].size * 1.1);
                expect([...strokes[i - 1]].every(vertex => strokes[i].has(vertex))).toBe(true);
            }
        });
        // and they reach further
        const [some, all] = [0.5, 1].map(amount => WaveUtil.toMesh([SOURCE], UNIT_KM, none, amount).places);
        expect(Math.min(...all.map(([lon]) => lon))).toBeLessThan(Math.min(...some.map(([lon]) => lon)) - 0.5);
        expect(Math.min(...all.map(([, lat]) => lat))).toBeLessThan(Math.min(...some.map(([, lat]) => lat)) - 0.5);
        expect(WaveUtil.toMesh([SOURCE], UNIT_KM, none)).toEqual(WaveUtil.toMesh([SOURCE], UNIT_KM, none, 0.5));
    });

    it('gives each stroke one phase, for all its vertices', () => {
        const { places, phases, bobDeg } = WaveUtil.toMesh([SOURCE], UNIT_KM, none);
        expect(phases).toHaveLength(places.length);
        let first = 0;
        toRows(places).forEach(row => {
            expect(new Set(phases.slice(first, first + row.length)).size).toBe(1);
            first += row.length;
        });
        expect(new Set(phases).size).toBeGreaterThan(10);
        expect(bobDeg).toBeGreaterThan(0);
    });

    it('moves by the frames of a sequence, stands still outside of one or without motion', () => {
        expect(WaveUtil.toSeconds(undefined, 1)).toBe(0);
        expect(WaveUtil.toSeconds(0, 1)).toBe(0);
        expect(WaveUtil.toSeconds(60, 1)).toBe(2);
        expect(WaveUtil.toSeconds(60, 0.5)).toBe(1);
        expect(WaveUtil.toSeconds(60, 0)).toBe(0);
    });

    it('draws lines that go on at their start', () => {
        const lines: [number, number][][] = [];
        WaveUtil.draw({
            fillStyle: '', strokeStyle: '', lineWidth: 0, lineJoin: 'round', fillRect: () => undefined, stroke: () => undefined,
            beginPath: () => lines.push([]),
            moveTo: () => undefined,
            lineTo: (x, y) => lines.at(-1)!.push([x, y]),
        });
        expect(lines).toHaveLength(16);
        lines.forEach(line => {
            // the same crests one width further
            const repeated = line.slice(0, 16).map(([x, y]) => [x + WaveUtil.TEXTURE_WIDTH, y]);
            line.slice(-16).forEach(([x, y], i) => {
                expect(x).toBeCloseTo(repeated[i][0], 6);
                expect(y).toBeCloseTo(repeated[i][1], 6);
            });
            expect(line[0][0]).toBeLessThan(0);
            expect(line.at(-1)![0]).toBeGreaterThan(WaveUtil.TEXTURE_WIDTH);
        });
    });

    it('goes all around the pole', () => {
        const { places } = WaveUtil.toMesh([{ ...SOURCE, lat: 89.9 }], UNIT_KM, none);
        const quarters = new Set(places.map(([lon]) => Math.floor((lon + 180) / 90) % 4));
        expect(quarters.size).toBe(4);
        expect(places.every(([, lat]) => lat > 80 && lat < 90)).toBe(true);
    });

});

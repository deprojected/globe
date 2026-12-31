import { MountainUtil, TMountain, TVolcano } from './MountainUtil';
import { SymbologyUtil } from './SymbologyUtil';

describe('MountainUtil', () => {

    let mountains: TMountain[];
    let volcanoes: TVolcano[];
    beforeAll(async () => {
        const fs = 'node:fs';
        const { readFileSync } = await import(/* @vite-ignore */ fs);
        mountains = JSON.parse(readFileSync(`public/${MountainUtil.PATH}`, 'utf8'));
        volcanoes = JSON.parse(readFileSync(`public/${MountainUtil.VOLCANOES_PATH}`, 'utf8'));
    });

    const near = (lon: number, lat: number, deg: number) => mountains.filter(([x, y]) => Math.hypot((x - lon) * Math.cos(lat * Math.PI / 180), y - lat) < deg);

    it('has mountains where there are some, the highest first, none on plains, in the sea and on antarctica', () => {
        [[86.9, 28], [-70, -32.6], [9, 46], [59, 60], [-106, 39]].forEach(([lon, lat]) => expect(near(lon, lat, 2).length).toBeGreaterThan(2));
        [[-60, -5], [70, 60], [19, 53], [-30, 0]].forEach(([lon, lat]) => expect(near(lon, lat, 2)).toEqual([]));
        expect(mountains.every(([, lat]) => lat > -60)).toBe(true);
        mountains.slice(1).forEach(([, , relief], i) => expect(relief).toBeLessThanOrEqual(mountains[i][2]));
    });

    it('draws fewer signs the larger they are, from north to south', () => {
        const counts = MountainUtil.LENGTHS_KM.map(km => MountainUtil.toSigns(mountains, km).length);
        counts.slice(1).forEach((count, i) => expect(count).toBeLessThan(counts[i]));
        const signs = MountainUtil.toSigns(mountains, 300);
        signs.slice(1).forEach(({ lat }, i) => expect(lat).toBeLessThanOrEqual(signs[i].lat));
    });

    it('keeps the higher of two that are too close, across the antimeridian too', () => {
        expect(MountainUtil.toSigns([[179.9, 10, 3000], [-179.9, 10, 1000], [170, 10, 800]], 300).map(({ lon }) => lon).sort()).toEqual([170, 179.9]);
    });

    it('draws high ones as peaks, larger than the hills', () => {
        const [peak, hill] = MountainUtil.toSigns([[0, 40, 4000], [0, 0, 500]], 300);
        expect(peak.drawing).toBeLessThan(4);
        expect(hill.drawing).toBeGreaterThanOrEqual(4);
        expect(peak.km).toBeGreaterThan(hill.km);
    });

    it('lays each sign out around its place, the southern one first, its foot in the south', () => {
        const { places, indices } = MountainUtil.toMesh([{ lon: 180, lat: 10, km: 300, drawing: 5 }, { lon: 20, lat: -30, km: 150, drawing: 0 }]);
        expect(places[0][1]).toBeLessThan(-30);
        expect(Math.max(...indices)).toBe(places.length - 1);
        const last = places.at(-1)!;
        // its upper right corner, beyond the antimeridian, in the second column of the lower row of the texture
        expect(last[0]).toBeLessThan(-178);
        expect(last[1]).toBeCloseTo(10 + 112.5 / 111.195, 2);
        expect(last[2]).toBeCloseTo(0.5, 6);
        expect(last[3]).toBeCloseTo(2 / 3, 6);
    });

    it('has the well known volcanoes, with smoke if they erupted since 1900', () => {
        const find = (lon: number, lat: number) => volcanoes.find(([x, y]) => Math.hypot(x - lon, y - lat) < 0.1);
        // etna, vesuvius, popocatepetl, erebus
        [[15, 37.75], [14.43, 40.82], [-98.62, 19.02], [167.17, -77.53]].forEach(([lon, lat]) => expect(find(lon, lat)?.[3]).toBe(1));
        // fuji, kilimanjaro
        [[138.73, 35.36], [37.35, -3.07]].forEach(([lon, lat]) => expect(find(lon, lat)?.[3]).toBe(0));
        // mauna loa
        expect(find(-155.61, 19.48)?.[4]).toBe(1);
        expect(volcanoes.every(volcano => volcano.length === 5 && volcano.every(Number.isFinite) && volcano[2] > 0)).toBe(true);
    });

    it('draws volcanoes first, by their kind, and keeps mountains clear of them', () => {
        expect(MountainUtil.toSigns([[0.3, 0, 5000], [20, 0, 5000]], 300, [[0, 0, 1000, 1, 0], [40, 0, 3000, 0, 0], [60, 0, 3000, 1, 1]]).map(({ lon, drawing }) => [lon, Math.floor(drawing / 4)]).sort(([a], [b]) => a - b)).toEqual([[0, 2], [20, 0], [40, 2], [60, 2]]);
        const [smoking, quiet, shield] = [[1, 0], [0, 0], [1, 1]].map(([active, isShield]) => MountainUtil.toSigns([], 300, [[0, 0, 3000, active, isShield]])[0].drawing);
        expect(smoking).toBeLessThan(10);
        expect(quiet).toBe(10);
        expect(shield).toBe(11);
        const signs = MountainUtil.toSigns(mountains, 300, volcanoes);
        const count = signs.filter(({ drawing }) => drawing >= 8).length;
        expect(count).toBeGreaterThan(100);
        expect(signs.length - count).toBeGreaterThan(count);
    });

    it('has smoke rising from the craters of the active ones only, each with its own phase', () => {
        const signs = MountainUtil.toSigns([[20, 0, 5000]], 300, [[0, 0, 3000, 1, 0], [40, 0, 3000, 1, 0], [60, 0, 3000, 0, 0]]);
        const { places, plumes, plumePhases } = MountainUtil.toMesh(signs);
        expect(plumes.length).toBe(places.length * 2);
        const toPhases = (lon: number) => new Set(plumePhases.filter((_, i) => Math.abs(places[i][0] - lon) < 5));
        const [first, second] = [0, 40].map(lon => [...toPhases(lon)]);
        expect([first.length, second.length]).toEqual([1, 1]);
        expect(first[0]).toBeGreaterThanOrEqual(0);
        expect(second[0]).not.toBe(first[0]);
        [20, 60].forEach(lon => expect([...toPhases(lon)]).toEqual([-1]));
        // the upper left corner of the drawing is to the west of and above the crater
        const corner = places.findIndex(([lon, lat]) => lon < 0 && lat > 0 && lat === Math.max(...places.filter(p => Math.abs(p[0]) < 5).map(p => p[1])));
        const { drawing } = signs.find(({ lon }) => lon === 0)!;
        const [x, y] = MountainUtil.CRATERS[drawing - 8];
        expect(plumes[corner * 2]).toBeCloseTo(-x, 6);
        expect(plumes[corner * 2 + 1]).toBeCloseTo(-y, 6);
    });

    it('takes the motion of the smoke from what was stored, else the default', () => {
        expect(MountainUtil.sanitizeLook({ motion: 7 }).motion).toBe(1);
        expect(MountainUtil.sanitizeLook({ motion: 0 }).motion).toBe(0);
        expect(MountainUtil.sanitizeLook({ km: 300 })).toEqual({ ...MountainUtil.DEFAULT_LOOK, km: 300 });
    });

    it('is hidden where a symbology was stored before there were mountains, in the color of its scale bar', () => {
        expect(SymbologyUtil.sanitize({ scaleBar: { color: 0x1b2246 } }).mountains).toEqual({ ...MountainUtil.DEFAULT_LOOK, color: 0x1b2246 });
    });

});

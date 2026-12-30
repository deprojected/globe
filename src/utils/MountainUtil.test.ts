import { MountainUtil, TMountain } from './MountainUtil';
import { SymbologyUtil } from './SymbologyUtil';

describe('MountainUtil', () => {

    let mountains: TMountain[];
    beforeAll(async () => {
        const fs = 'node:fs';
        const { readFileSync } = await import(/* @vite-ignore */ fs);
        mountains = JSON.parse(readFileSync(`public/${MountainUtil.PATH}`, 'utf8'));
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
        expect(last[3]).toBeCloseTo(0.5, 6);
    });

    it('is hidden where a symbology was stored before there were mountains, in the color of its scale bar', () => {
        expect(SymbologyUtil.sanitize({ scaleBar: { color: 0x1b2246 } }).mountains).toEqual({ ...MountainUtil.DEFAULT_LOOK, color: 0x1b2246 });
    });

});

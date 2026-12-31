import { CompassRoseUtil } from './CompassRoseUtil';
import { ScaleBarUtil } from './ScaleBarUtil';
import { TintKeyUtil } from './TintKeyUtil';
import { CreatureUtil } from './CreatureUtil';
import { GreatCircleUtil } from './GreatCircleUtil';
import { ILandArea, LandUtil } from './LandUtil';
import { SymbologyUtil } from './SymbologyUtil';

describe('CreatureUtil', () => {

    const { km } = CreatureUtil.DEFAULT_LOOK;
    const creatures = CreatureUtil.sanitize(undefined);
    const nameOf = (creature: { id: string }) => CreatureUtil.toDrawing(creature).name;

    let areas: ILandArea[];
    beforeAll(async () => {
        const fs = 'node:fs';
        const { readFileSync } = await import(/* @vite-ignore */ fs);
        const [countries, oceans] = ['custom.geo6.json', 'oceans.json'].map(file => JSON.parse(readFileSync(`public/images/${file}`, 'utf8')));
        areas = LandUtil.toAreas(countries, oceans);
    });

    it('has room for each in the sea and beside the others at the default size', () => {
        creatures.forEach((creature, i) => {
            // the inner part of its cell, small islands left aside
            const { places } = CreatureUtil.toMesh([creature], km * 0.8);
            const onLand = places.filter(([lon, lat]) => LandUtil.isLand(areas, lon, lat));
            expect(onLand.length / places.length, nameOf(creature)).toBeLessThan(0.02);
            creatures.slice(i + 1).forEach(other => expect(GreatCircleUtil.toDistanceKm(creature, other), `${nameOf(creature)}, ${nameOf(other)}`).toBeGreaterThan(km * 1.2));
        });
    });

    it('gives each its own cell of the image, true in size at any latitude', () => {
        creatures.forEach(creature => {
            const { places } = CreatureUtil.toMesh([{ ...creature, scale: 1.5 }], 1000);
            const corners = [places[0], places.at(-1)!].map(([lon, lat]) => ({ lon, lat }));
            const km = 1.5 * 1000 * Math.hypot(664, 564) / 430;
            // opposite corners are on a great circle through its middle
            expect(GreatCircleUtil.toDistanceKm(corners[0], corners[1]) / km, nameOf(creature)).toBeCloseTo(1, 3);
        });
        const uvs = CreatureUtil.toMesh([creatures[4]], 1000).places;
        // the first of the second row
        expect([uvs[0][2], uvs[0][3], uvs.at(-1)![2], uvs.at(-1)![3]].map(v => Math.round(v * 1000))).toEqual([0, 500, 250, 750]);
    });

    it('has waves around each, on the sea only', () => {
        // the coasts of norway, new zealand by the date line, and at both poles
        const placed = [...creatures, ...[[8, 60], [179, -38], [30, 78], [0, -89]].map(([lon, lat]) => ({ ...creatures[0], lon, lat }))];
        placed.forEach(creature => {
            const { places, indices, phases } = CreatureUtil.toWaves([creature], 1000, areas);
            const what = `${nameOf(creature)} at ${creature.lon}, ${creature.lat}`;
            expect(Math.max(-1, ...indices), what).toBe(places.length - 1);
            expect(places.flat().every(Number.isFinite), what).toBe(true);
            expect(phases, what).toHaveLength(places.length);
            if (creature.lat === -89) {
                // almost all of it is land, the ross sea is close
                expect(places.length).toBeLessThan(50);
            } else {
                expect(places.length, what).toBeGreaterThan(50);
            }
            const onLand = places.filter(([lon, lat]) => LandUtil.isLand(areas, lon, lat));
            expect(onLand.length / Math.max(1, places.length), what).toBeLessThan(0.01);
        });
    });

    it('finds the one at a place, not beside its drawing, larger ones farther from their middle', () => {
        const [ship] = creatures;
        const beside = { lon: ship.lon + 7, lat: ship.lat };
        expect(CreatureUtil.findAt(creatures, 1000, ship)).toBe(ship);
        expect(CreatureUtil.findAt(creatures, 1000, beside)).toBeUndefined();
        expect(CreatureUtil.findAt([{ ...ship, scale: 2.4 }], 1000, beside)?.id).toBe(ship.id);
        const lobster = creatures.find(({ id }) => id === 'lobster')!;
        expect(CreatureUtil.findAt(creatures, 1000, { lon: 100, lat: 89 })).toBe(lobster);
    });

    it('hides those a print lies on', () => {
        expect(CreatureUtil.toFree(creatures, 1000, [])).toHaveLength(creatures.length);
        const [ship, other] = creatures;
        const free = CreatureUtil.toFree(creatures, 1000, [{ kind: CompassRoseUtil, place: { lon: ship.lon + 5, lat: ship.lat }, km: 2000 }]);
        expect(free).not.toContain(ship);
        expect(free.length).toBeGreaterThan(creatures.length - 3);
        expect(CreatureUtil.toFree([ship, { ...other, visible: false }], 1000, [])).toEqual([ship]);
    });

    it('has all of them beside the compass rose, the scale bar and the key of the vintage style at their first places', () => {
        const free = CreatureUtil.toFree(creatures, 1500, [
            { kind: CompassRoseUtil, place: CompassRoseUtil.DEFAULT, km: 2000 },
            { kind: ScaleBarUtil, place: ScaleBarUtil.DEFAULT, km: 2000 },
            { kind: TintKeyUtil, place: TintKeyUtil.DEFAULT, km: 1500 },
        ]);
        expect(creatures.filter(c => !free.includes(c)).map(({ id }) => id)).toEqual([]);
    });

    it('keeps one of each, where it was moved to, whatever was stored', () => {
        const stored = [{ id: 'seacow', lon: 100, lat: -90, scale: 9, visible: false }, { id: 'seal', lon: 'east', scale: 0.7 }, { id: 'unknown', lon: 1, lat: 1 }, null];
        const loaded = CreatureUtil.sanitize(stored);
        expect(loaded.map(({ id }) => id)).toEqual(CreatureUtil.DRAWINGS.map(({ id }) => id));
        expect(loaded.find(({ id }) => id === 'seacow')).toEqual({ id: 'seacow', lon: 100, lat: -89.9, scale: 0.85 * CreatureUtil.MAX_SIZE, waves: 0.5, visible: false });
        const seal = loaded.find(({ id }) => id === 'seal')!;
        expect(seal).toEqual({ id: 'seal', lon: 95, lat: -20, scale: 0.7, waves: 0.5, visible: true });
        expect(loaded.filter(c => !CreatureUtil.isInPlace(c))).toHaveLength(2);
        // a size from before it was stored as a multiple of the size of all is left out
        expect(CreatureUtil.sanitize([{ id: 'ray', lon: -17.49, lat: -15, size: 1.5 }]).every(CreatureUtil.isInPlace)).toBe(true);
        const [smaller] = CreatureUtil.sanitize([{ id: 'lobster', lon: 0, lat: 89.9, scale: 0.26 }]).filter(({ id }) => id === 'lobster');
        expect(CreatureUtil.isInPlace(smaller)).toBe(false);
    });

    it('has waves of its own, as many as set for it, stored once they are changed', () => {
        const all = CreatureUtil.sanitize([{ id: 'seal', waves: 0 }, { id: 'ray', waves: 7 }, { id: 'seacow', waves: 'many' }]);
        const wavesOf = (id: string) => all.find(c => c.id === id)!.waves;
        expect(['seal', 'ray', 'seacow', 'lobster'].map(wavesOf)).toEqual([0, 1, 0.5, 0.5]);
        expect(all.filter(c => !CreatureUtil.isInPlace(c)).map(({ id }) => id).sort()).toEqual(['ray', 'seal']);
        const count = (waves: number) => CreatureUtil.toWaves([{ ...all[0], waves }], 1000, []).places.length;
        expect(count(0)).toBe(0);
        expect(count(1)).toBeGreaterThan(count(0.5));
    });

    it('is hidden where a symbology was stored before there were any, in the color of its scale bar', () => {
        expect(SymbologyUtil.sanitize({ scaleBar: { color: 0x1b2246 } }).creatures).toEqual({ ...CreatureUtil.DEFAULT_LOOK, color: 0x1b2246 });
    });

});

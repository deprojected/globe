import { CompassRoseUtil } from './CompassRoseUtil';
import { CreatureUtil } from './CreatureUtil';
import { GeoUtil } from './GeoUtil';
import { GreatCircleUtil } from './GreatCircleUtil';
import { LandUtil } from './LandUtil';
import { SymbologyUtil } from './SymbologyUtil';

describe('CreatureUtil', () => {

    const largest = CreatureUtil.LENGTHS_KM.at(-1)!;

    it('has room for each in the sea and beside the others at the largest size', async () => {
        const fs = 'node:fs';
        const { readFileSync } = await import(/* @vite-ignore */ fs);
        const [countries, oceans] = ['custom.geo6.json', 'oceans.json'].map(file => JSON.parse(readFileSync(`public/images/${file}`, 'utf8')));
        const areas = LandUtil.toAreas(countries, oceans);
        CreatureUtil.CREATURES.forEach((creature, i) => {
            // the inner part of its cell without most of the waves, small islands left aside
            const { places } = CreatureUtil.toMesh([creature], largest * 0.7);
            const onLand = places.filter(([lon, lat]) => LandUtil.isLand(areas, lon, lat));
            expect(onLand.length / places.length, creature.name).toBeLessThan(0.02);
            CreatureUtil.CREATURES.slice(i + 1).forEach(other => expect(GreatCircleUtil.toDistanceKm(creature, other), `${creature.name}, ${other.name}`).toBeGreaterThan(largest * 1.2));
        });
    });

    it('gives each its own cell of the image, true in width at any latitude, its rows along the parallels', () => {
        const [, , , , fifth] = CreatureUtil.CREATURES;
        CreatureUtil.CREATURES.filter(({ lat }) => lat < 80).forEach(creature => {
            const { places } = CreatureUtil.toMesh([creature], 1000);
            const row = places.filter(([, lat]) => Math.abs(lat - places[0][1]) < 1e-9);
            // along the parallel, which is a little longer than the great circle
            const [west, east] = [row[0], row.at(-1)!];
            const width = Math.abs(GeoUtil.GRAD_TO_RAD * (((east[0] - west[0]) % 360 + 360) % 360)) * Math.cos(west[1] * GeoUtil.GRAD_TO_RAD) * GreatCircleUtil.EARTH_RADIUS_KM;
            expect(width).toBeCloseTo((creature.scale ?? 1) * 1000 * 800 / 430, 3);
        });
        [CreatureUtil.CREATURES.find(({ lat }) => lat > 80)!].forEach(creature => {
            const { places } = CreatureUtil.toMesh([creature], 1000);
            const corners = [places[0], places.at(-1)!].map(([lon, lat]) => ({ lon, lat }));
            expect(GreatCircleUtil.toDistanceKm(corners[0], corners[1])).toBeCloseTo((creature.scale ?? 1) * 1000 * Math.hypot(800, 620) / 430, -1);
        });
        const uvs = CreatureUtil.toMesh([fifth], 1000).places;
        // the first of the second row
        expect([uvs[0][2], uvs[0][3], uvs.at(-1)![2], uvs.at(-1)![3]].map(v => Math.round(v * 1000))).toEqual([0, 500, 250, 750]);
    });

    it('hides those a print lies on', () => {
        expect(CreatureUtil.toFree(1000, [])).toHaveLength(CreatureUtil.CREATURES.length);
        const [ship] = CreatureUtil.CREATURES;
        const free = CreatureUtil.toFree(1000, [{ kind: CompassRoseUtil, place: { lon: ship.lon + 5, lat: ship.lat }, km: 2000 }]);
        expect(free).not.toContain(ship);
        expect(free.length).toBeGreaterThan(CreatureUtil.CREATURES.length - 3);
    });

    it('has all of them beside the compass rose of the vintage style', () => {
        expect(CreatureUtil.toFree(1000, [{ kind: CompassRoseUtil, place: CompassRoseUtil.DEFAULT, km: 2000 }])).toHaveLength(CreatureUtil.CREATURES.length);
    });

    it('is hidden where a symbology was stored before there were any, in the color of its scale bar', () => {
        expect(SymbologyUtil.sanitize({ scaleBar: { color: 0x1b2246 } }).creatures).toEqual({ ...CreatureUtil.DEFAULT_LOOK, color: 0x1b2246 });
    });

});

import { IGeoJsonLayerFeature } from '../components/types/IGeoJsonLayer';
import { GroundNameUtil, INameBox, INameCandidate, TNameMeasure } from './GroundNameUtil';

const KM_PER_DEG = 111.195;

/**
 * every letter as wide as high, without padding aside
 */
const measure: TNameMeasure = (_kind, name) => ({ lines: [name], w: name.length * GroundNameUtil.FONT_PX + GroundNameUtil.PAD_PX * 2, h: GroundNameUtil.FONT_PX + GroundNameUtil.PAD_PX * 2 });

const box = (lon: number, lat: number, widthKm: number, heightKm: number): INameBox => ({ lon, lat, widthKm, heightKm, marginKm: heightKm * GroundNameUtil.MARGIN_SHARE });

const fixed = (...boxes: INameBox[][]): INameCandidate => ({
    text: { lines: ['X'], w: 1, h: 1 },
    placements: boxes.map(b => ({ heightKm: 1, boxes: b, toGrid: () => ({ nx: 1, ny: 1, lons: [], lats: [] }) })),
});

const point = (name: string, lon: number, lat: number): IGeoJsonLayerFeature => ({ geometry: { type: 'Point', coordinates: [lon, lat] }, properties: { name } });
const line = (name: string, ...coordinates: number[][]): IGeoJsonLayerFeature => ({ geometry: { type: 'LineString', coordinates }, properties: { name } });

describe('GroundNameUtil', () => {

    it('finds overlapping boxes, with a margin, across the antimeridian too', () => {
        expect(GroundNameUtil.overlaps(box(0, 0, 1000, 200), box(5, 1, 600, 150))).toBe(true);
        expect(GroundNameUtil.overlaps(box(0, 0, 1000, 200), box(10, 0, 600, 150))).toBe(false);
        expect(GroundNameUtil.overlaps(box(0, 0, 1000, 200), box(0, 4, 1000, 200))).toBe(false);
        expect(GroundNameUtil.overlaps(box(179, 30, 400, 100), box(-179, 30, 400, 100))).toBe(true);
    });

    it('places names in order, each in its first free place, across layers', () => {
        const placed = GroundNameUtil.place([
            [fixed([box(0, 0, 1000, 200)])],
            [
                // its first place is taken by the first layer's name, its second is free
                fixed([box(5, 1, 600, 150)], [box(0, -10, 600, 150)]),
                // overlapping the first name in every place: left out
                fixed([box(1, 0, 100, 100)]),
                // every box of a chain must be free
                fixed([box(40, 0, 100, 100), box(0, 0, 100, 100)], [box(40, 0, 100, 100)]),
            ],
        ]);
        expect(placed.map(names => names.length)).toEqual([1, 2]);
    });

    it('moves an area name to another place in its polygon, or makes it smaller, when its best place is taken', () => {
        const size = 200;
        const anchor = (lon: number, lat: number) => ({ lon, lat, areaKm2: 1e8, widthKm: 5000, waterKm: 0, westLon: lon - 20, eastLon: lon + 20 });
        const feature = { geometry: { type: 'Polygon' as const, coordinates: [] }, properties: { name: 'Abc' } };
        const [candidate] = GroundNameUtil.toAreaCandidates([feature], [[anchor(0, 0), anchor(0, 20)]], 'name', size, measure);
        // both places at full size, then both smaller
        expect(candidate.placements.map(p => [p.boxes[0].lat, p.heightKm / size])).toEqual([[0, 1], [20, 1], [0, 0.8], [20, 0.8], [0, 0.64], [20, 0.64]]);
        // a large area's name in the way (placed in the same first round)
        const [, placed] = GroundNameUtil.place([[{ ...fixed([box(0, 0, 1000, 200)]), major: true }], [candidate]]);
        expect(placed[0].heightKm).toBe(size);
        expect(Math.min(...placed[0].grid.lats)).toBeGreaterThan(15);
    });

    it('names every polygon sharing a name and scales the letters with the polygons, when asked to', () => {
        const size = 200;
        const anchor = (lon: number, areaKm2: number, widthKm: number) => ({ lon, lat: 0, areaKm2, widthKm, waterKm: 0, westLon: lon - 1, eastLon: lon + 1 });
        const feature = { geometry: { type: 'Polygon' as const, coordinates: [] }, properties: { name: 'Abc' } };
        const large = [[anchor(0, 1e8, 5000)], [anchor(40, 1e8, 5000)]];
        expect(GroundNameUtil.toAreaCandidates([feature, feature], large, 'name', size, measure)).toHaveLength(1);
        expect(GroundNameUtil.toAreaCandidates([feature, feature], large, 'name', size, measure, { everyFeature: true })).toHaveLength(2);
        // a polygon a tenth as wide: too small for names of full size, named as the large one with a tenth of the size when scaled
        const small = [[anchor(0, 1e6, 500)]];
        expect(GroundNameUtil.toAreaCandidates([feature], small, 'name', size, measure)[0]?.placements[0].heightKm ?? 0).toBeLessThan(size);
        const [scaled] = GroundNameUtil.toAreaCandidates([feature], small, 'name', size, measure, { scale: 0.1 });
        expect(scaled.placements[0].heightKm).toBeCloseTo(size * 0.1);
    });

    it('leaves out area names that would sweep too much of their parallel, when asked to', () => {
        const feature = { geometry: { type: 'Polygon' as const, coordinates: [] }, properties: { name: 'Abc' } };
        const nearPole = [[{ lon: 0, lat: 89.5, areaKm2: 1e8, widthKm: 5000, waterKm: 0, westLon: -20, eastLon: 20 }]];
        expect(GroundNameUtil.toAreaCandidates([feature], nearPole, 'name', 200, measure)).toHaveLength(1);
        expect(GroundNameUtil.toAreaCandidates([feature], nearPole, 'name', 200, measure, { maxSweep: 0.35 })).toHaveLength(0);
    });

    it('places the names of large areas before those of all layers', () => {
        const city = fixed([box(0, 0, 300, 60)]);
        const country = { ...fixed([box(0, 0, 1500, 250)]), major: true };
        const smallCountry = fixed([box(1, 0, 600, 100)]);
        const placed = GroundNameUtil.place([[city], [smallCountry, country]]);
        // the large country first, the city and the small country under it are left out
        expect(placed.map(names => names.length)).toEqual([0, 1]);
        expect(placed[1][0].heightKm).toBe(1);
    });

    it('moves names aside to make room for one left out, when they have another free place', () => {
        // a city's name right of it, where a country's name would go; left of it is free
        const city = fixed([box(0, 0, 300, 60)], [box(-20, 0, 300, 60)]);
        const country = fixed([box(2, 0, 800, 200)]);
        const placed = GroundNameUtil.place([[city], [country]]);
        expect(placed.map(names => names.length)).toEqual([1, 1]);
        // a city whose other places are taken too stays, the country is left out
        const stuck = fixed([box(0, 0, 300, 60)], [box(-20, 0, 300, 60)]);
        const neighbor = fixed([box(-20, 0, 300, 60)]);
        expect(GroundNameUtil.place([[neighbor, stuck], [country]]).map(names => names.length)).toEqual([2, 0]);
        // no more than NUDGE_MAX_BLOCKERS names are moved for one
        const crowd = [-1.5, -0.5, 0.5, 1.5].map(lon => fixed([box(lon, 0, 50, 50)], [box(lon, 20, 50, 50)]));
        expect(GroundNameUtil.place([crowd, [fixed([box(0, 0, 400, 100)])]]).map(names => names.length)).toEqual([4, 0]);
        // the name of an area stays where it is, even with another place free
        const area = { ...fixed([box(0, 0, 300, 60)], [box(-20, 0, 300, 60)]), kept: true };
        expect(GroundNameUtil.place([[area], [country]]).map(names => names.length)).toEqual([1, 0]);
        const fewer = crowd.slice(0, GroundNameUtil.NUDGE_MAX_BLOCKERS);
        expect(GroundNameUtil.place([fewer, [fixed([box(-0.5, 0, 300, 100)])]]).map(names => names.length)).toEqual([3, 1]);
    });

    it('orders the names of points and lines by a rank, those without one last', () => {
        const city = (name: string, pop: number | null) => ({ geometry: { type: 'Point' as const, coordinates: [0, 0] }, properties: { name, pop } });
        const cities = [city('A', 10), city('B', null), city('C', 30), city('D', 20)];
        const names = (candidates: INameCandidate[]) => candidates.map(c => c.text.lines[0]).join('');
        expect(names(GroundNameUtil.toPointCandidates(cities, 'name', 50, measure))).toBe('ABCD');
        expect(names(GroundNameUtil.toPointCandidates(cities, 'name', 50, measure, { field: 'pop', descending: true }))).toBe('CDAB');
        expect(names(GroundNameUtil.toPointCandidates(cities, 'name', 50, measure, { field: 'pop', descending: false }))).toBe('ADCB');
        // lines: the best rank of the features with the name, then the longer first
        const river = (name: string, rank: number | null, length: number) => ({ geometry: { type: 'LineString' as const, coordinates: [[0, 0], [length, 0]] }, properties: { name, scalerank: rank } });
        const rivers = [river('Aa', 5, 30), river('Bb', 2, 10), river('Cc', null, 40), river('Bb', 7, 12), river('Dd', 5, 35)];
        expect(GroundNameUtil.toLineCandidates(rivers, 'name', 50, measure, undefined, { field: 'scalerank', descending: false }).map(c => c.text.lines[0])).toEqual(['Bb', 'Dd', 'Aa', 'Cc']);
    });

    it('names a point beside it, on the other side if one is taken', () => {
        const size = 100;
        const [candidate] = GroundNameUtil.toPointCandidates([point('Abc', 10, 0)], 'name', size, measure);
        expect(candidate.placements.length).toBe(8);
        // right of the point first: the box takes in the point and the text, 3 letters wide
        const right = candidate.placements[0].boxes[0];
        const textKm = 3 * size;
        const gapKm = size * GroundNameUtil.POINT_GAP_SHARE;
        expect(right.widthKm).toBeCloseTo(size * 0.25 + gapKm + textKm, 6);
        expect((right.lon - 10) * KM_PER_DEG).toBeGreaterThan(0);
        // left of it next
        expect(candidate.placements[1].boxes[0].lon).toBeLessThan(10);
        // with a name taken to the right, the name goes left
        const blocker = fixed([box(10 + (gapKm + textKm) / KM_PER_DEG, 0, textKm, size)]);
        const [, placed] = GroundNameUtil.place([[blocker], [candidate]]);
        expect(placed.length).toBe(1);
        expect(Math.max(...placed[0].grid.lons)).toBeLessThan(10);
    });

    it('lays a name along a line, read from west to east, above it', () => {
        const size = 50;
        // drawn from east to west along the equator, 2000 km
        const feature = line('River', [18, 0], [0, 0]);
        const [candidate] = GroundNameUtil.toLineCandidates([feature], 'name', size, measure);
        expect(candidate).toBeDefined();
        const grid = candidate.placements[0].toGrid();
        const { nx, ny, lons, lats } = grid;
        // the first column at the west end, the name centered on the line
        expect(lons[0]).toBeLessThan(lons[nx]);
        expect((lons[0] + lons[nx]) / 2).toBeCloseTo(9, 1);
        // above the line, the bottom row below the top row
        expect(lats[0]).toBeGreaterThan(0);
        expect(lats[ny * (nx + 1)]).toBeGreaterThan(lats[0]);
        // as long as the name's block
        const lengthKm = (lons[nx] - lons[0]) * KM_PER_DEG;
        expect(lengthKm).toBeCloseTo(5 * size + GroundNameUtil.PAD_PX * 2 * size / GroundNameUtil.FONT_PX, 0);
    });

    it('lays a name on its line, or below it, by the offset', () => {
        const size = 50;
        const feature = line('River', [0, 0], [18, 0]);
        const middleLat = (offset: number) => {
            const [candidate] = GroundNameUtil.toLineCandidates([feature], 'name', size, measure, undefined, undefined, offset);
            const { nx, ny, lats } = candidate.placements[0].toGrid();
            return (lats[0] + lats[ny * (nx + 1)]) / 2 * KM_PER_DEG;
        };
        expect(middleLat(GroundNameUtil.LINE_OFFSET_SHARE)).toBeCloseTo(size * GroundNameUtil.LINE_OFFSET_SHARE, 0);
        expect(middleLat(0)).toBeCloseTo(0, 0);
        expect(middleLat(-1)).toBeCloseTo(-size, 0);
    });

    it('names a line at each of its label positions, also next to where a closed line starts, and not at all with none', () => {
        const size = 50;
        const middle = (candidate: INameCandidate) => {
            const { nx, lons } = candidate.placements[0].toGrid();
            return (lons[0] + lons[nx]) / 2;
        };
        // a parallel as a closed circle, starting at the antimeridian, named every 90°
        const parallel = { ...line('30°N', [-180, 30], [-90, 30], [0, 30], [90, 30], [180, 30]), labelAt: [[2.5, 30], [92.5, 30], [-177.5, 30], [-87.5, 30]] };
        const candidates = GroundNameUtil.toLineCandidates([parallel], 'name', size, measure);
        expect(candidates).toHaveLength(4);
        candidates.forEach(c => expect(c.placements).toHaveLength(1));
        candidates.forEach((c, i) => expect(((middle(c) + 540) % 360) - 180).toBeCloseTo(parallel.labelAt[i][0], 0));
        // the ends of a meridian without a name, its middle part named on the equator
        const meridian = [
            { ...line('30°E', [30, -85], [30, -75]), labelAt: [] },
            { ...line('30°E', [30, -75], [30, 75]), labelAt: [[30, 2.5]] },
            { ...line('30°E', [30, 75], [30, 85]), labelAt: [] },
        ];
        const [named, ...rest] = GroundNameUtil.toLineCandidates(meridian, 'name', size, measure);
        expect(rest).toEqual([]);
        const { nx, lats } = named.placements[0].toGrid();
        expect((lats[0] + lats[nx]) / 2).toBeCloseTo(2.5, 1);
    });

    it('leaves out names longer than their line, and stretches bent too much', () => {
        const size = 50;
        expect(GroundNameUtil.toLineCandidates([line('River', [0, 0], [1, 0])], 'name', size, measure)).toEqual([]);
        // a zigzag tighter than the letters
        const zigzag: number[][] = [];
        for (let i = 0; i <= 40; i++) {
            zigzag.push([i * 0.5, i % 2 === 0 ? 0 : 0.5]);
        }
        const [candidate] = GroundNameUtil.toLineCandidates([line('River', ...zigzag)], 'name', size, measure);
        // smoothed out: it can be named
        expect(candidate).toBeDefined();
        // a hairpin: no stretch bends little enough
        const hairpin: number[][] = [[0, 0], [5, 0], [5, 0.5], [0, 0.5]];
        expect(GroundNameUtil.toLineCandidates([line('Longer river name', ...hairpin)], 'name', size, measure)).toEqual([]);
    });

    it('names a line where there is no land under it, if it can', () => {
        const size = 50;
        // along the equator, land from 0 to 30
        const covered = (lon: number, lat: number) => lon >= -1 && lon <= 30 && Math.abs(lat) <= 5;
        const feature = line('Equator', [0, 0], [60, 0]);
        const [plain] = GroundNameUtil.toLineCandidates([feature], 'name', size, measure);
        const [overWater] = GroundNameUtil.toLineCandidates([feature], 'name', size, measure, covered);
        // the middle without a coverage, over the water with one
        const middleOf = (lons: number[]) => (Math.min(...lons) + Math.max(...lons)) / 2;
        expect(middleOf(plain.placements[0].toGrid().lons)).toBeCloseTo(30, 0);
        const grid = overWater.placements[0].toGrid();
        expect(Math.min(...grid.lons)).toBeGreaterThan(30);
    });

    it('takes the parts of all lines with a name together, the longer lines first', () => {
        const candidates = GroundNameUtil.toLineCandidates([
            line('Short', [0, 10], [10, 10]),
            line('Long', [0, 0], [10, 0]),
            line('Long', [0, -20], [20, -20]),
        ], 'name', 50, measure);
        expect(candidates.map(c => c.text.lines[0])).toEqual(['Long', 'Short']);
        // the longer part first
        expect(candidates[0].placements[0].boxes[0].lat).toBeGreaterThan(-20);
        expect(candidates[0].placements[0].boxes[0].lat).toBeLessThan(-19);
    });

});

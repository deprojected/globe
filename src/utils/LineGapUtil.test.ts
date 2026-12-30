import { GroundNameUtil, TNameMeasure } from './GroundNameUtil';
import { LineGapUtil } from './LineGapUtil';
import { IGeoJsonLayerFeature } from '../components/types/IGeoJsonLayer';

const KM_PER_DEG = 111.195;

const measure: TNameMeasure = (_kind, name) => ({ lines: [name], w: name.length * GroundNameUtil.FONT_PX + GroundNameUtil.PAD_PX * 2, h: GroundNameUtil.FONT_PX + GroundNameUtil.PAD_PX * 2 });

/**
 * a line from lon0 to lon1 along a parallel as segments of the given step
 */
const segments = (lat: number, lon0: number, lon1: number, step: number) => {
    const lons: number[] = [];
    for (let lon = lon0; lon < lon1 - 1e-9; lon += step) {
        lons.push(lon, Math.min(lon1, lon + step));
    }
    return {
        lons: Float64Array.from(lons, lon => ((lon + 540) % 360) - 180),
        lats: Float64Array.from(lons, () => lat),
        values: Float32Array.from(lons, () => 0),
        features: Uint32Array.from(lons, () => 0),
        outlines: Uint8Array.from(lons, () => 0),
    };
};

const nameOn = (feature: IGeoJsonLayerFeature, offset: number) => {
    const size = 50;
    const [candidate] = GroundNameUtil.toLineCandidates([feature], 'name', size, measure, undefined, undefined, offset);
    return { text: candidate.text, heightKm: size, grid: candidate.placements[0].toGrid() };
};

describe('LineGapUtil', () => {

    it('leaves the lines as they are without names', () => {
        const lines = segments(0, 0, 20, 0.1);
        expect(LineGapUtil.cut(lines, undefined)).toBe(lines);
        expect(LineGapUtil.cut(lines, [])).toBe(lines);
    });

    it('leaves a gap in a line under a name on it, a little longer than the name, cutting the segments at its ends', () => {
        const lines = segments(0, 0, 20, 0.3);
        const feature: IGeoJsonLayerFeature = { geometry: { type: 'LineString', coordinates: [[0, 0], [20, 0]] }, properties: { name: 'River' } };
        const name = nameOn(feature, 0);
        const cut = LineGapUtil.cut(lines, [name]);
        const kept: [number, number][] = [];
        for (let i = 0; i < cut.lons.length; i += 2) {
            kept.push([cut.lons[i], cut.lons[i + 1]]);
        }
        // the name's block 5 letters and the padding long, centered at 10°, the gap reaching past it by END_SHARE at either end
        const halfDeg = ((5 * 50 + GroundNameUtil.PAD_PX * 2 * 50 / GroundNameUtil.FONT_PX) / 2 + 50 * LineGapUtil.END_SHARE) / KM_PER_DEG;
        const west = Math.max(...kept.filter(([a]) => a < 10).map(([, b]) => b));
        const east = Math.min(...kept.filter(([, b]) => b > 10).map(([a]) => a));
        expect(west).toBeCloseTo(10 - halfDeg, 1);
        expect(east).toBeCloseTo(10 + halfDeg, 1);
        // the rest whole
        expect(kept[0][0]).toBe(0);
        expect(kept[kept.length - 1][1]).toBeCloseTo(20, 6);
    });

    it('keeps a line beside its name, and cuts across the antimeridian', () => {
        const feature: IGeoJsonLayerFeature = { geometry: { type: 'LineString', coordinates: [[170, 10], [190, 10]] }, properties: { name: 'River' } };
        const lines = segments(10, 170, 190, 0.1);
        expect(LineGapUtil.cut(lines, [nameOn(feature, GroundNameUtil.LINE_OFFSET_SHARE)]).lons.length).toBe(lines.lons.length);
        const cut = LineGapUtil.cut(lines, [nameOn(feature, 0)]);
        expect(cut.lons.length).toBeLessThan(lines.lons.length);
        // nothing left around the antimeridian
        for (let i = 0; i < cut.lons.length; i++) {
            expect(Math.abs(Math.abs(cut.lons[i]) - 180)).toBeGreaterThan(1);
        }
    });

});

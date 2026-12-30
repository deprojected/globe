import { GreatCircleUtil } from './GreatCircleUtil';
import { GroundPrintUtil, TGroundPrintContext } from './GroundPrintUtil';
import { ScaleBarUtil } from './ScaleBarUtil';

const toPlace = ([lon, lat]: [number, number]) => ({ lon, lat });

describe('ScaleBarUtil', () => {

    it.each([[-118, -48, 2000], [16, 48, 500], [179, 0, 5000], [0, 80, 1000]])('is as long along its parallel as it says (lon %d, lat %d, %d km)', (lon, lat, km) => {
        const { nx, places } = GroundPrintUtil.toGrid(ScaleBarUtil, { lon, lat, km });
        // drawn into the texture: where the outline starts and ends
        const rects: number[][] = [];
        const context = { clearRect: () => undefined, fillRect: () => undefined, fillText: () => undefined, strokeRect: (...rect: number[]) => rects.push(rect) } as unknown as TGroundPrintContext;
        ScaleBarUtil.draw(context, km, 'serif');
        const [, , w] = rects[0];
        const share = (w + context.lineWidth) / GroundPrintUtil.toTextureSize(ScaleBarUtil).width;
        const lonSpan = ((places[nx][0] - places[0][0]) % 360 + 360) % 360 * share;
        expect(lonSpan * Math.PI / 180 * GreatCircleUtil.EARTH_RADIUS_KM * Math.cos(lat * Math.PI / 180) / km).toBeCloseTo(1, 6);
    });

    it('runs along parallels, the middle of the bar on its own', () => {
        const { nx, ny, places } = GroundPrintUtil.toGrid(ScaleBarUtil, { lon: 175, lat: -48, km: 5000 });
        expect(places).toHaveLength((nx + 1) * (ny + 1));
        for (let j = 0; j <= ny; j++) {
            const row = places.slice(j * (nx + 1), (j + 1) * (nx + 1));
            row.forEach(([lon, lat]) => {
                expect(lat).toBe(row[0][1]);
                expect(Math.abs(lon)).toBeLessThanOrEqual(180);
            });
        }
        const rects: number[][] = [];
        const context = { clearRect: () => undefined, fillRect: () => undefined, fillText: () => undefined, strokeRect: (...rect: number[]) => rects.push(rect) } as unknown as TGroundPrintContext;
        ScaleBarUtil.draw(context, 5000, 'serif');
        const [, y, , h] = rects[0];
        const up = 1 - (y + h / 2) / GroundPrintUtil.toTextureSize(ScaleBarUtil).height;
        const [bottom, top] = [places[0][1], places[places.length - 1][1]];
        expect(bottom + (top - bottom) * up).toBeCloseTo(-48, 1);
    });

    it('stays away from the poles, the farther the longer it is', () => {
        expect(GroundPrintUtil.toLat(ScaleBarUtil, { lat: 48, km: 5000 })).toBe(48);
        expect(GroundPrintUtil.toLat(ScaleBarUtil, { lat: 90, km: 5000 })).toBeLessThan(GroundPrintUtil.toLat(ScaleBarUtil, { lat: 90, km: 200 }));
        expect(GroundPrintUtil.toLat(ScaleBarUtil, { lat: -90, km: 1000 })).toBe(-GroundPrintUtil.toLat(ScaleBarUtil, { lat: 90, km: 1000 }));
        ScaleBarUtil.LENGTHS_KM.forEach(km => GroundPrintUtil.toGrid(ScaleBarUtil, { lon: 0, lat: 90, km }).places.forEach(([, lat]) => expect(lat).toBeLessThan(90)));
    });

    it('lies around its place, its numbers to the north', () => {
        const { nx, ny, places } = GroundPrintUtil.toGrid(ScaleBarUtil, { lon: 10, lat: 50, km: 1000 });
        const bottom = toPlace(places[nx / 2 | 0]);
        const top = toPlace(places[ny * (nx + 1) + (nx / 2 | 0)]);
        expect(bottom.lat).toBeLessThan(50);
        expect(top.lat).toBeGreaterThan(50);
        expect(places[0][0]).toBeLessThan(10);
        expect(places[nx][0]).toBeGreaterThan(10);
    });

    it('labels its ends, and its middle where a piece ends there', () => {
        expect(ScaleBarUtil.toLabels(2000).map(({ text }) => text)).toEqual(['0', '1000', '2000 km']);
        expect(ScaleBarUtil.toLabels(2500).map(({ text }) => text)).toEqual(['0', '2500 km']);
        ScaleBarUtil.LENGTHS_KM.forEach(km => expect([250, 500]).toContain(km / ScaleBarUtil.toSegments(km)));
    });

    it('takes what is usable of a stored bar and look', () => {
        expect(GroundPrintUtil.sanitize(ScaleBarUtil, null)).toEqual(ScaleBarUtil.DEFAULT);
        expect(GroundPrintUtil.sanitize(ScaleBarUtil, { lon: 10, lat: 20, km: 1500 })).toEqual({ lon: 10, lat: 20 });
        expect(GroundPrintUtil.sanitize(ScaleBarUtil, { lon: 10, lat: 'x', km: 3 })).toEqual(ScaleBarUtil.DEFAULT);
        expect(GroundPrintUtil.sanitizeLook(ScaleBarUtil, undefined, ScaleBarUtil.DEFAULT_LOOK)).toEqual(ScaleBarUtil.DEFAULT_LOOK);
        expect(GroundPrintUtil.sanitizeLook(ScaleBarUtil, { shown: false, color: 0x102030, opacity: 7, km: 1500 }, ScaleBarUtil.DEFAULT_LOOK)).toEqual({ shown: false, color: 0x102030, opacity: 1, km: 1500 });
        expect(GroundPrintUtil.sanitizeLook(ScaleBarUtil, { km: 3 }, ScaleBarUtil.DEFAULT_LOOK).km).toBe(2000);
    });

});

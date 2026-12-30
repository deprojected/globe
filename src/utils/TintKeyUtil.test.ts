import { GreatCircleUtil } from './GreatCircleUtil';
import { GroundPrintUtil, TGroundPrintContext } from './GroundPrintUtil';
import { HypsometricUtil } from './HypsometricUtil';
import { SymbologyUtil } from './SymbologyUtil';
import { TintKeyUtil } from './TintKeyUtil';

const draw = () => {
    const boxes: { color: unknown, rect: number[] }[] = [];
    const texts: { text: string, x: number, y: number, color: unknown }[] = [];
    const context = {
        clearRect: () => undefined,
        strokeRect: () => undefined,
        fillRect(...rect: number[]) { boxes.push({ color: this.fillStyle, rect }); },
        fillText(text: string, x: number, y: number) { texts.push({ text, x, y, color: this.fillStyle }); },
    } as unknown as TGroundPrintContext;
    TintKeyUtil.draw(context, 5000, 'serif', '#123456');
    return { boxes, texts, line: context.lineWidth };
};

describe('TintKeyUtil', () => {

    it('has a box per class, the deepest at the foot, with a gap between them, within the texture', () => {
        const { boxes, line } = draw();
        const { width, height } = GroundPrintUtil.toTextureSize(TintKeyUtil);
        expect(boxes.map(({ color }) => color)).toEqual(HypsometricUtil.CLASSES.map(({ color }) => `#${color.toString(16).padStart(6, '0')}`));
        boxes.slice(1).forEach(({ rect: [, y, , h] }, index) => expect(boxes[index].rect[1] - y - h - line).toBeGreaterThan(10));
        const [x, y, w] = boxes[boxes.length - 1].rect;
        expect(y).toBeGreaterThan(0);
        expect(x + w).toBeLessThan(width);
        expect(boxes[0].rect[1] + boxes[0].rect[3]).toBeLessThan(height);
    });

    it('writes where two classes meet beside the gap between them', () => {
        const { boxes, texts } = draw();
        expect(texts.map(({ text }) => text)).toEqual(['−6000', '−4000', '−2000', '−200', '0', '200', '500', '1000', '2000', '3000', '5000 m']);
        texts.forEach(({ x, y, color }, index) => {
            const [left, top, w] = boxes[index].rect;
            const above = boxes[index + 1].rect;
            expect(color).toBe('#123456');
            expect(x).toBeGreaterThan(left + w);
            // the baseline is below the gap, the top of the digits above it
            expect(y).toBeGreaterThan(top);
            expect(y).toBeLessThan(top + boxes[index].rect[3] / 2);
            expect(y).toBeGreaterThan(above[1] + above[3]);
        });
    });

    it('has its sides along the same meridians from top to foot, its width true halfway up', () => {
        const km = 2500;
        const { nx, ny, places } = GroundPrintUtil.toGrid(TintKeyUtil, { lon: 175, lat: -20, km });
        const row = (j: number) => places.slice(j * (nx + 1), (j + 1) * (nx + 1)).map(([lon]) => lon);
        expect(row(ny)).toEqual(row(0));
        const lons = row(0);
        const lat = (places[0][1] + places[places.length - 1][1]) / 2;
        const { west, east } = TintKeyUtil.LAYOUT;
        const width = ((lons[nx] - lons[0]) % 360 + 360) % 360 * Math.PI / 180 * Math.cos(lat * Math.PI / 180) * GreatCircleUtil.EARTH_RADIUS_KM;
        expect(width / (km * (west + east))).toBeCloseTo(1, 6);
    });

    it('stays off the poles at every length', () => {
        TintKeyUtil.LENGTHS_KM.forEach(km => [-90, 90].forEach(lat => {
            const { places } = GroundPrintUtil.toGrid(TintKeyUtil, { lon: 0, lat, km });
            places.forEach(([, y]) => expect(Math.abs(y)).toBeLessThan(90));
            const lons = places.map(([lon]) => lon);
            expect(Math.max(...lons) - Math.min(...lons)).toBeLessThan(180.001);
        }));
    });

    it('has the top right corner of its topmost box at its place', () => {
        const { boxes, line } = draw();
        const { width, height } = GroundPrintUtil.toTextureSize(TintKeyUtil);
        const [x, y, w] = boxes[boxes.length - 1].rect;
        const { nx, ny, places } = GroundPrintUtil.toGrid(TintKeyUtil, { lon: 20, lat: 40, km: 1500 });
        const [bottom, top] = [places[0][1], places[places.length - 1][1]];
        expect(top - (top - bottom) * (y - line / 2) / height).toBeCloseTo(40, 1);
        // the right side of the boxes runs along the meridian
        [0, ny].forEach(j => {
            const [west, east] = [places[j * (nx + 1)][0], places[j * (nx + 1) + nx][0]];
            expect(west + (east - west) * (x + w + line / 2) / width).toBeCloseTo(20, 1);
        });
    });

    it('is printed in the color of the scale bar where a symbology was stored before there was a key', () => {
        expect(SymbologyUtil.sanitize({ scaleBar: { shown: false, color: 0x1b2246, opacity: 0.5 } }).tintKey).toEqual({ ...TintKeyUtil.DEFAULT_LOOK, color: 0x1b2246 });
        expect(SymbologyUtil.sanitize({ tintKey: { shown: false, color: 0xff0000, opacity: 0.3 } }).tintKey).toEqual({ shown: false, color: 0xff0000, opacity: 0.3, km: 1500 });
        expect(SymbologyUtil.sanitize({}).tintKey).toEqual(TintKeyUtil.DEFAULT_LOOK);
    });

});

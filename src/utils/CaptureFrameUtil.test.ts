import { FOV_MAX } from '../components/types/ILayerSettings';
import { CaptureFrameUtil } from './CaptureFrameUtil';

const WIDE = CaptureFrameUtil.toSize('16:10');
const UPRIGHT = CaptureFrameUtil.toSize('9:16');

describe('CaptureFrameUtil', () => {

    it('takes the full height of a wide view, cropped left and right', () => {
        expect(CaptureFrameUtil.getCaptureRect(2000, 800, WIDE)).toEqual({ x: 360, y: 0, w: 1280, h: 800 });
        expect(CaptureFrameUtil.getCaptureRect(1600, 1000, WIDE)).toEqual({ x: 0, y: 0, w: 1600, h: 1000 });
    });

    it('takes a band of the full width of a narrow view, cropped above and below', () => {
        // a phone held upright
        const rect = CaptureFrameUtil.getCaptureRect(390, 844, WIDE);
        expect(rect.x).toBe(0);
        expect(rect.w).toBe(390);
        expect(rect.h).toBeCloseTo(390 / 1.6, 9);
        expect(rect.y).toBeCloseTo((844 - 390 / 1.6) / 2, 9);
    });

    it('widens the camera so the band spans the field of view set, a wide view keeps it', () => {
        expect(CaptureFrameUtil.toCameraFov(40, 2, WIDE)).toBe(40);
        expect(CaptureFrameUtil.toCameraFov(40, 1.6, WIDE)).toBe(40);
        const aspect = 390 / 844;
        const fov = CaptureFrameUtil.toCameraFov(40, aspect, WIDE);
        // the band's share of the camera's height times the tangent of its half angle is that of the field of view set
        expect(Math.tan(fov * Math.PI / 360) * CaptureFrameUtil.toFrameShare(aspect, WIDE)).toBeCloseTo(Math.tan(20 * Math.PI / 180), 12);
        // the widest set still fits the band of a phone held upright
        expect(CaptureFrameUtil.toCameraFov(FOV_MAX, 412 / 915, WIDE)).toBeLessThan(CaptureFrameUtil.FOV_CAMERA_MAX);
        expect(CaptureFrameUtil.toCameraFov(100, 0.05, WIDE)).toBe(CaptureFrameUtil.FOV_CAMERA_MAX);
    });

    it('tells the share of the height the frame takes', () => {
        expect(CaptureFrameUtil.toFrameShare(2, WIDE)).toBe(1);
        expect(CaptureFrameUtil.toFrameShare(0.8, WIDE)).toBeCloseTo(0.5, 12);
        expect(CaptureFrameUtil.toFrameShare(Number.NaN, WIDE)).toBe(1);
    });

    it('spans the shorter side of an upright frame by the field of view set', () => {
        const rect = CaptureFrameUtil.getCaptureRect(1600, 1000, UPRIGHT);
        expect(rect).toEqual({ x: 518.75, y: 0, w: 562.5, h: 1000 });
        // the frame's width is what the field of view spans, on a wide view and in a band alike
        [1.6, 0.4].forEach(aspect => {
            const { w } = CaptureFrameUtil.getCaptureRect(aspect * 1000, 1000, UPRIGHT);
            expect(CaptureFrameUtil.toFrameShare(aspect, UPRIGHT)).toBeCloseTo(w / 1000, 12);
            const fov = CaptureFrameUtil.toCameraFov(40, aspect, UPRIGHT);
            expect(Math.tan(fov * Math.PI / 360) * w / 1000).toBeCloseTo(Math.tan(20 * Math.PI / 180), 12);
        });
    });

    it('lays every size out with a shorter side of 800, in even pixels', () => {
        CaptureFrameUtil.SIZES.forEach(size => {
            const layout = CaptureFrameUtil.toLayout(size);
            expect(Math.min(layout.width, layout.height)).toBeCloseTo(800, 9);
            expect(layout.width * layout.scale).toBeCloseTo(size.width, 9);
            expect([size.width % 2, size.height % 2]).toEqual([0, 0]);
        });
        expect(CaptureFrameUtil.toLayout(WIDE)).toEqual({ width: 1280, height: 800, scale: 1 });
    });

    it('raises the pixel ratio only where the canvas has fewer pixels than the output', () => {
        CaptureFrameUtil.SIZES.forEach(size => [[1482, 804], [390, 844], [1333, 777]].forEach(([w, h]) => {
            const rect = CaptureFrameUtil.getCaptureRect(w, h, size);
            const ratio = CaptureFrameUtil.toCaptureRatio(rect, size, 0.5)!;
            // the renderer rounds down
            expect([Math.floor(rect.w * ratio), Math.floor(rect.h * ratio)]).toEqual([size.width, size.height]);
            expect(CaptureFrameUtil.toCaptureRatio(rect, size, ratio)).toBeUndefined();
        }));
        expect(CaptureFrameUtil.toCaptureRatio({ w: 0, h: 0 }, WIDE, 1)).toBeUndefined();
    });

    it('takes the default for an unknown stored size', () => {
        expect(CaptureFrameUtil.toSize('')).toBe(WIDE);
        expect(CaptureFrameUtil.toSize('4:3')).toBe(WIDE);
    });

});

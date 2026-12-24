import { CaptureFrameUtil } from './CaptureFrameUtil';

describe('CaptureFrameUtil', () => {

    it('takes the full height of a wide view, cropped left and right', () => {
        expect(CaptureFrameUtil.getCaptureRect(2000, 800)).toEqual({ x: 360, y: 0, w: 1280, h: 800 });
        expect(CaptureFrameUtil.getCaptureRect(1600, 1000)).toEqual({ x: 0, y: 0, w: 1600, h: 1000 });
    });

    it('takes a band of the full width of a narrow view, cropped above and below', () => {
        // a phone held upright
        const rect = CaptureFrameUtil.getCaptureRect(390, 844);
        expect(rect.x).toBe(0);
        expect(rect.w).toBe(390);
        expect(rect.h).toBeCloseTo(390 / 1.6, 9);
        expect(rect.y).toBeCloseTo((844 - 390 / 1.6) / 2, 9);
    });

    it('widens the camera so the band spans the field of view set, a wide view keeps it', () => {
        expect(CaptureFrameUtil.toCameraFov(40, 2)).toBe(40);
        expect(CaptureFrameUtil.toCameraFov(40, 1.6)).toBe(40);
        const aspect = 390 / 844;
        const fov = CaptureFrameUtil.toCameraFov(40, aspect);
        // the band's share of the camera's height times the tangent of its half angle is that of the field of view set
        expect(Math.tan(fov * Math.PI / 360) * CaptureFrameUtil.toFrameShare(aspect)).toBeCloseTo(Math.tan(20 * Math.PI / 180), 12);
        expect(CaptureFrameUtil.toCameraFov(100, 0.05)).toBe(CaptureFrameUtil.FOV_CAMERA_MAX);
    });

    it('tells the share of the height the frame takes', () => {
        expect(CaptureFrameUtil.toFrameShare(2)).toBe(1);
        expect(CaptureFrameUtil.toFrameShare(0.8)).toBeCloseTo(0.5, 12);
        expect(CaptureFrameUtil.toFrameShare(Number.NaN)).toBe(1);
    });

});

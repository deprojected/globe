import { FrameInfoUtil, GLOBE_MIN_DEG_S } from './FrameInfoUtil';
import { KeyframeUtil } from './KeyframeUtil';
import { TVec3 } from './IKeyframe';

describe('FrameInfoUtil', () => {

    it('titles the frame EARTH while nothing is followed', () => {
        expect(FrameInfoUtil.toTitle({ instant: 0, degS: 0 })).toEqual({ title: 'EARTH', default: true });
        expect(FrameInfoUtil.toTitle({ instant: 0, degS: 180 })).toEqual({ title: 'EARTH', default: true });
    });

    it('titles the frame by the path being followed', () => {
        expect(FrameInfoUtil.toTitle({ instant: 0, degS: 180, flight: 'qf66' })).toEqual({ title: 'QF66', caption: 'FOLLOW', default: false });
    });

    it('names the shape of the surface by the curvature', () => {
        expect(FrameInfoUtil.toShape(0)).toBe('FLAT');
        expect(FrameInfoUtil.toShape(GLOBE_MIN_DEG_S - 0.1)).toBe('FLAT');
        expect(FrameInfoUtil.toShape(GLOBE_MIN_DEG_S)).toBe('GLOBE');
        expect(FrameInfoUtil.toShape(180)).toBe('GLOBE');
    });

    it('splits the time into date and time to the minute (utc)', () => {
        expect(FrameInfoUtil.toTime(Date.UTC(2026, 11, 10, 14, 30, 59))).toEqual({ date: '2026-12-10', time: '14:30' });
    });

    it('formats angles with a fixed number of digits', () => {
        expect(FrameInfoUtil.formatAngle(62.54, false)).toBe('062.5°');
        expect(FrameInfoUtil.formatAngle(180, false)).toBe('180.0°');
        expect(FrameInfoUtil.formatAngle(-34.21, true)).toBe('-034.2°');
        expect(FrameInfoUtil.formatAngle(5, true)).toBe('+005.0°');
        // no negative zero
        expect(FrameInfoUtil.formatAngle(-0.01, true)).toBe('+000.0°');
    });

    it.each<[TVec3]>([
        [[3, 2, 1]],
        [[-1, 0.5, -4]],
        [[0.2, -3, 0.1]],
        [[-2, -1, 2]],
    ])('takes the same angles from the camera direction as the view panel from position %j', position => {
        const target: TVec3 = [0.1, -0.2, 0.3];
        const orbit = KeyframeUtil.toOrbit(position, target);
        const view = FrameInfoUtil.toView({ x: target[0] - position[0], y: target[1] - position[1], z: target[2] - position[2] });
        expect(view.polar).toBeCloseTo(orbit[1], 9);
        expect(view.azimuth).toBeCloseTo(orbit[2], 9);
    });

});

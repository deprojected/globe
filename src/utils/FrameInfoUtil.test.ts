import { FrameInfoUtil, GLOBE_MIN_DEG_S } from './FrameInfoUtil';
import { KeyframeUtil } from './KeyframeUtil';
import { TVec3 } from './IKeyframe';

describe('FrameInfoUtil', () => {

    it('shows no title while none is entered, also while a path is followed', () => {
        expect(FrameInfoUtil.toTitle({ instant: 0, degS: 180 })).toBeUndefined();
        expect(FrameInfoUtil.toTitle({ instant: 0, degS: 180, title: '  ' })).toBeUndefined();
        expect(FrameInfoUtil.toTitle({ instant: 0, degS: 180, flight: 'QF66', pathDate: Date.UTC(2026, 9, 11) })).toBeUndefined();
    });

    it('titles the frame by the entered title and subtitle', () => {
        expect(FrameInfoUtil.toTitle({ instant: 0, degS: 180, title: 'blue marble' })).toEqual({ title: 'blue marble', date: undefined, caption: undefined });
        // a followed path adds its date, the subtitle is the caption
        expect(FrameInfoUtil.toTitle({ instant: 0, degS: 180, title: 'to Dallas', subtitle: 'follow', flight: 'QF7', pathDate: Date.UTC(2026, 9, 11, 23, 30) })).toEqual({ title: 'to Dallas', date: '2026-10-11', caption: 'follow' });
        // no caption without a subtitle, also while a path is followed
        expect(FrameInfoUtil.toTitle({ instant: 0, degS: 180, title: 'QF7', flight: 'QF7' })?.caption).toBeUndefined();
        // a subtitle alone is shown, without the date of a followed path
        expect(FrameInfoUtil.toTitle({ instant: 0, degS: 180, subtitle: 'sunrays', flight: 'QF7', pathDate: Date.UTC(2026, 9, 11) })).toEqual({ title: '', date: undefined, caption: 'sunrays' });
    });

    it('draws a date at the end of the title as the date', () => {
        expect(FrameInfoUtil.toTitle({ instant: 0, degS: 180, title: 'total solar eclipse 2026-08-12' })).toMatchObject({ title: 'total solar eclipse', date: '2026-08-12' });
        // the followed path's stored date takes precedence
        expect(FrameInfoUtil.toTitle({ instant: 0, degS: 180, title: 'total solar eclipse 2026-08-12', flight: 'total solar eclipse 2026-08-12', pathDate: Date.UTC(2026, 7, 12, 17, 46) })).toMatchObject({ title: 'total solar eclipse', date: '2026-08-12' });
        // no stored date without a followed path
        expect(FrameInfoUtil.toTitle({ instant: 0, degS: 180, title: 'QF66', pathDate: Date.UTC(2026, 9, 11) })?.date).toBeUndefined();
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

    it('shows less of the globe from closer by for a wider field of view', () => {
        const sights = [10, 40, 90, 120].map(FrameInfoUtil.toFovSight);
        for (let i = 1; i < sights.length; i++) {
            expect(sights[i].distance).toBeLessThan(sights[i - 1].distance);
            expect(sights[i].visible).toBeLessThan(sights[i - 1].visible);
        }
        // the edges of the view touch the globe: the camera is as far as the tangent's end
        sights.forEach(({ distance, visible }) => expect(Math.cos(visible) * distance).toBeCloseTo(1, 12));
        expect(sights[3].visible * 180 / Math.PI).toBeCloseTo(30, 9);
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

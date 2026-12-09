import { IGreatCircle } from '../components/types/IGreatCircle';
import { EclipseUtil } from './EclipseUtil';
import { FlightUtil, IFlightKeyframeOptions } from './FlightUtil';
import { PathUtil } from './PathUtil';

const CIRCLE: IGreatCircle = {
    id: 'circle',
    from: { text: 'Vienna', lon: 16.37, lat: 48.21 },
    to: { text: 'New York', lon: -74.0, lat: 40.71 },
    color: 0xffffff,
    visible: true,
    labelsVisible: true,
    length: 50,
};

const OPTIONS: IFlightKeyframeOptions = {
    intervalMinutes: 30,
    totalFrames: 100,
    degS: 0,
    cameraMode: 'behind',
    distance: 0.6,
    tilt: 45,
    currentView: { position: [0, 0, 3], target: [0, 0, 0] },
};

describe('PathUtil', () => {

    it('lists flights, great circles and eclipses as paths', () => {
        const eclipse = EclipseUtil.createItem(EclipseUtil.search(Date.UTC(2026, 7, 1), 1)[0]);
        const paths = PathUtil.toKeyPaths([], [CIRCLE], [eclipse]);
        expect(paths.map(p => [p.group, p.timed, p.fixedCamera])).toEqual([['great circles', false, false], ['eclipses', true, false]]);
    });

    it('keeps the instant of keys along a great circle and spreads them from end to end', () => {
        const track = PathUtil.toCircleTrack(CIRCLE);
        const instant = Date.UTC(2026, 5, 1, 12);
        const keys = FlightUtil.createKeyframes(track, { ...OPTIONS, segmentCount: 4, fixedInstant: instant });
        expect(keys.length).toBe(5);
        expect(keys.every(k => k.instant === instant)).toBe(true);
        expect(keys.every(k => k.pathId === 'circle' && k.flight === 'Vienna – New York')).toBe(true);
        const first = FlightUtil.sample(track, track.start);
        const last = FlightUtil.sample(track, track.end);
        expect([first.lon, first.lat]).toEqual([16.37, 48.21]);
        expect(last.lon).toBeCloseTo(-74.0, 6);
    });

    it('moves keys along a solar eclipse through its time, and keeps the camera of a lunar eclipse', () => {
        const [solar, lunar] = EclipseUtil.search(Date.UTC(2026, 7, 1), 2).map(e => EclipseUtil.createItem(e));
        const solarTrack = PathUtil.toEclipseTrack(solar);
        const solarKeys = FlightUtil.createKeyframes(solarTrack, OPTIONS);
        expect(solarKeys[0].instant).toBe(solarTrack.start);
        expect(solarKeys[solarKeys.length - 1].instant).toBe(solarTrack.end);
        const lunarKeys = FlightUtil.createKeyframes(PathUtil.toEclipseTrack(lunar), { ...OPTIONS, cameraMode: 'current' });
        expect(lunarKeys.every(k => k.position.join() === '0,0,3')).toBe(true);
        expect(lunarKeys[lunarKeys.length - 1].instant - lunarKeys[0].instant).toBeGreaterThan(4 * 3600000);
    });

});

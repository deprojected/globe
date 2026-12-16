import { IFlightTrack } from "../components/types/IFlightTrack";
import { EclipticTiltUtil } from "./EclipticTiltUtil";
import { FlightUtil } from "./FlightUtil";

const createFlight = (coordinates: [number, number, number][], times: number[]): IFlightTrack => ({
    id: 'test',
    fileName: 'test.kml',
    name: 'TEST1',
    coordinates,
    times,
    start: times[0],
    end: times[times.length - 1],
    color: 0xffffff,
});

describe('FlightUtil.instantAtDistance', () => {

    // along the equator: 10° in the first hour, 30° in the second hour
    const flight = createFlight([[0, 0, 0], [10, 0, 0], [40, 0, 0]], [0, 3600000, 7200000]);

    it('returns start and end at 0 and 1', () => {
        expect(FlightUtil.instantAtDistance(flight, 0)).toBe(0);
        expect(FlightUtil.instantAtDistance(flight, 1)).toBeCloseTo(7200000);
    });

    it('measures distance, not time', () => {
        // half of the 40° route is 20°, a third into the second segment
        expect(FlightUtil.instantAtDistance(flight, 0.5)).toBeCloseTo(3600000 + 3600000 / 3, 0);
        // the sample at that instant lies at 20° east
        expect(FlightUtil.sample(flight, FlightUtil.instantAtDistance(flight, 0.5)).lon).toBeCloseTo(20, 6);
    });

    it('clamps fractions outside 0..1', () => {
        expect(FlightUtil.instantAtDistance(flight, -1)).toBe(0);
        expect(FlightUtil.instantAtDistance(flight, 2)).toBeCloseTo(7200000);
    });

});

describe('FlightUtil.labelOf', () => {

    it('fills missing settings with the defaults', () => {
        const flight = { ...createFlight([[0, 0, 0], [1, 0, 0]], [0, 1]), label: { length: 135 } };
        expect(FlightUtil.labelOf(flight)).toEqual({ ...FlightUtil.DEFAULT_LABEL, length: 135 });
    });

});

describe('FlightUtil.createKeyframes on the tilted globe', () => {

    const start = Date.UTC(2026, 5, 21, 6);
    const flight = createFlight([[16, 48, 10000], [40, 50, 11000], [100, 40, 10000]], [start, start + 3 * 3600000, start + 9 * 3600000]);
    const options = { intervalMinutes: 60, totalFrames: 100, degS: 180, cameraMode: 'behind' as const, distance: 0.3, tilt: 45, currentView: { position: [0, 0, 5] as [number, number, number], target: [0, 0, 0] as [number, number, number] } };

    it('targets the marker turned with the globe at each key', () => {
        const keys = FlightUtil.createKeyframes(flight, options);
        keys.forEach(key => {
            const q = EclipticTiltUtil.toQuaternion(key.instant, key.degS);
            const marker = FlightUtil.toSceneFrame(flight, key.instant, key.degS, FlightUtil.ROUTE_OFF_H).position;
            const target = EclipticTiltUtil.toScene(marker.toArray() as [number, number, number], q);
            for (let c = 0; c < 3; c++) {
                expect(key.target[c]).toBeCloseTo(target[c], 9);
            }
            // the camera keeps its distance from the marker
            expect(Math.hypot(key.position[0] - key.target[0], key.position[1] - key.target[1], key.position[2] - key.target[2])).toBeCloseTo(options.distance, 9);
        });
        // the tilt actually moves the target on the full globe
        const first = FlightUtil.toSceneFrame(flight, keys[0].instant, 180, FlightUtil.ROUTE_OFF_H).position;
        expect(Math.abs(keys[0].target[1] - first.y)).toBeGreaterThan(0.01);
    });

    it('turns the camera with the rotating earth', () => {
        const keys = FlightUtil.createKeyframes(flight, { ...options, rotatingEarth: true });
        keys.forEach(key => {
            const q = EclipticTiltUtil.toQuaternion(key.instant, key.degS, true);
            const marker = FlightUtil.toSceneFrame(flight, key.instant, key.degS, FlightUtil.ROUTE_OFF_H).position;
            const target = EclipticTiltUtil.toScene(marker.toArray() as [number, number, number], q);
            for (let c = 0; c < 3; c++) {
                expect(key.target[c]).toBeCloseTo(target[c], 9);
            }
        });
    });

});

describe('FlightUtil.toGroundSpeed', () => {

    // along the equator: 10° in the first hour (~600 kt), 5° in the second hour (~300 kt)
    const flight = createFlight([[0, 0, 0], [10, 0, 0], [15, 0, 0]], [0, 3600000, 7200000]);
    const knotsPerDegree = 6371.0088 / 1.852 * Math.PI / 180;

    it('averages the distance over the time around the instant', () => {
        expect(FlightUtil.toGroundSpeed(flight, 1800000)).toBeCloseTo(10 * knotsPerDegree, 6);
        expect(FlightUtil.toGroundSpeed(flight, 5400000)).toBeCloseTo(5 * knotsPerDegree, 6);
        // across the change of the segments both are mixed
        expect(FlightUtil.toGroundSpeed(flight, 3600000)).toBeCloseTo(7.5 * knotsPerDegree, 6);
    });

    it('is measured within the flight near takeoff', () => {
        expect(FlightUtil.toGroundSpeed(flight, 1000)).toBeCloseTo(10 * knotsPerDegree, 6);
    });

    it('is undefined on the ground', () => {
        expect(FlightUtil.toGroundSpeed(flight, 0)).toBeUndefined();
        expect(FlightUtil.toGroundSpeed(flight, 7200000)).toBeUndefined();
    });

    it('is shown rounded in the label, without the date', () => {
        expect(FlightUtil.toLabelText(flight)).toBe('TEST1');
        expect(FlightUtil.toLabelSuffix(flight, 1800000)).toBe('600kt');
        expect(FlightUtil.toLabelSuffix(flight, -1)).toBeUndefined();
        expect(FlightUtil.toListText(flight)).toBe('TEST1 1970-01-01');
    });

});

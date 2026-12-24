import { IKeyframe } from "./IKeyframe";
import { IFlightTrack } from "../components/types/IFlightTrack";
import { EclipticTiltUtil } from "./EclipticTiltUtil";
import { FlightUtil } from "./FlightUtil";
import { GeoUtil } from "./GeoUtil";
import { WindUtil } from "./WindUtil";

const createFlight = (coordinates: [number, number, number][], times: number[]): IFlightTrack => ({
    id: 'test',
    fileName: 'test.kml',
    name: 'TEST1',
    coordinates,
    times,
    start: times[0],
    end: times[times.length - 1],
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

describe('FlightUtil.createKeyframes on the tilted globe', () => {

    const start = Date.UTC(2026, 5, 21, 6);
    const flight = createFlight([[16, 48, 10000], [40, 50, 11000], [100, 40, 10000]], [start, start + 3 * 3600000, start + 9 * 3600000]);
    const options = { intervalMinutes: 60, totalFrames: 100, degS: 180, cameraMode: 'behind' as const, distance: 0.3, tilt: 45, currentView: { position: [0, 0, 5] as [number, number, number], target: [0, 0, 0] as [number, number, number] }, reliefHeight: 1, fov: 40 };

    it('targets the marker turned with the globe at each key', () => {
        const keys = FlightUtil.createKeyframes(flight, options);
        keys.forEach(key => {
            const q = EclipticTiltUtil.toQuaternion(key.instant, key.degS);
            const marker = FlightUtil.toSceneFrame(flight, key.instant, key.degS, FlightUtil.ROUTE_OFF_H, 1).position;
            const target = EclipticTiltUtil.toScene(marker.toArray() as [number, number, number], q);
            for (let c = 0; c < 3; c++) {
                expect(key.target[c]).toBeCloseTo(target[c], 9);
            }
            // the camera keeps its distance from the marker
            expect(Math.hypot(key.position[0] - key.target[0], key.position[1] - key.target[1], key.position[2] - key.target[2])).toBeCloseTo(options.distance, 9);
        });
        // the tilt actually moves the target on the full globe
        const first = FlightUtil.toSceneFrame(flight, keys[0].instant, 180, FlightUtil.ROUTE_OFF_H, 1).position;
        expect(Math.abs(keys[0].target[1] - first.y)).toBeGreaterThan(0.01);
    });

    it('turns the camera with the rotating earth', () => {
        const keys = FlightUtil.createKeyframes(flight, { ...options, rotatingEarth: true });
        keys.forEach(key => {
            const q = EclipticTiltUtil.toQuaternion(key.instant, key.degS, true);
            const marker = FlightUtil.toSceneFrame(flight, key.instant, key.degS, FlightUtil.ROUTE_OFF_H, 1).position;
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

describe('FlightUtil.createKeyframes from the side', () => {

    // northwards along the meridian 0 on the globe
    const flight = createFlight([[0, 0, 0], [0, 10, 0], [0, 20, 0]], [0, 3600000, 7200000]);
    const options = { intervalMinutes: 60, totalFrames: 10, degS: 180, cameraMode: 'behind' as const, distance: 0.3, tilt: 60, currentView: { position: [0, 0, 5] as [number, number, number], target: [0, 0, 0] as [number, number, number] }, reliefHeight: 1, fov: 40 };

    const toGeo = (key: IKeyframe) => EclipticTiltUtil.toScene(key.target, EclipticTiltUtil.toQuaternion(key.instant, key.degS).invert());

    it('moves the center to the right of the track, the camera with it', () => {
        const straight = FlightUtil.createKeyframes(flight, options)[1];
        const aside = FlightUtil.createKeyframes(flight, { ...options, side: 30 })[1];
        // the center lies 30° east of the marker (at 10° north on the meridian 0), along the great circle at right angles to the track
        const rad = Math.PI / 180;
        const lat = Math.asin(Math.sin(10 * rad) * Math.cos(30 * rad)) / rad;
        const lon = Math.atan2(Math.sin(30 * rad), Math.cos(30 * rad) * Math.cos(10 * rad)) / rad;
        const east = FlightUtil.toScenePosition({ lon, lat, alt: 0 }, 180, FlightUtil.ROUTE_OFF_H, 1);
        const center = toGeo(aside);
        expect(Math.hypot(center[0] - east.x, center[1] - east.y, center[2] - east.z)).toBeLessThan(1e-6);
        // the camera keeps its distance to the center
        const distance = (key: IKeyframe) => Math.hypot(...key.position.map((v, i) => v - key.target[i]));
        expect(distance(aside)).toBeCloseTo(distance(straight), 6);
    });

    it('keeps the camera of a side angle of 0', () => {
        const keys = FlightUtil.createKeyframes(flight, { ...options, side: 0 });
        const plain = FlightUtil.createKeyframes(flight, options);
        keys.forEach((key, i) => expect(key.position).toEqual(plain[i].position));
    });

});

describe('FlightUtil.createKeyframes from the side in a turn', () => {

    // east along the equator for 4 hours, then a sharp turn north for 4 hours, a key every 10 minutes
    const flight = createFlight([[0, 0, 0], [30, 0, 0], [30, 30, 0]], [0, 4 * 3600000, 8 * 3600000]);
    const options = { intervalMinutes: 10, totalFrames: 100, degS: 180, cameraMode: 'behind' as const, distance: 0.3, tilt: 60, side: 45, currentView: { position: [0, 0, 5] as [number, number, number], target: [0, 0, 0] as [number, number, number] }, reliefHeight: 1, fov: 40 };

    it('spreads the swing of the center over a long time', () => {
        const keys = FlightUtil.createKeyframes(flight, options);
        const steps = keys.slice(1).map((key, i) => Math.hypot(...key.target.map((v, j) => v - keys[i].target[j])));
        // what the center moves more than the marker, the swing of the turn, no step takes more than an eighth of it (it would take about half with the heading of the camera following from behind)
        const base = Math.min(...steps);
        const swing = steps.map(step => step - base);
        const total = swing.reduce((sum, v) => sum + v, 0);
        expect(Math.max(...swing)).toBeLessThan(total / 8);
    });

});

describe('FlightUtil.toAltitudeH', () => {

    const terrainTop = GeoUtil.toTerrainHeight(1) - GeoUtil.toTerrainHeight(GeoUtil.TERRAIN_SEA_LEVEL_VALUE);

    it('puts a cruising flight above the drawn mountains at full relief, on the scale of the terrain', () => {
        expect(FlightUtil.toAltitudeH(11000, 1)).toBeGreaterThan(terrainTop);
        expect(FlightUtil.toAltitudeH(11000, 1)).toBeCloseTo(terrainTop * 11000 / WindUtil.TERRAIN_TOP_M, 6);
        // the same scale as the wind: a flight at the altitude of 250 hPa lies on its shell, plus the routes' lift
        expect(FlightUtil.ROUTE_OFF_H + FlightUtil.toAltitudeH(WindUtil.toAltitude(250), 1)).toBeCloseTo(WindUtil.toOffH(250, 1) + FlightUtil.ROUTE_OFF_H, 6);
    });

    it('keeps the scale of the routes while the relief is low, and the ground at 0', () => {
        expect(FlightUtil.toAltitudeH(11000, 0)).toBeCloseTo(0.011, 9);
        expect(FlightUtil.toAltitudeH(11000, 0.15)).toBeCloseTo(0.011, 9);
        expect(FlightUtil.toAltitudeH(11000, 0.8)).toBeGreaterThan(0.011);
        expect(FlightUtil.toAltitudeH(0, 1)).toBe(0);
    });

    it('places the marker higher as the relief grows', () => {
        const start = Date.UTC(2026, 5, 21, 6);
        const flight = createFlight([[16, 48, 11000], [20, 48, 11000]], [start, start + 3600000]);
        const low = FlightUtil.toSceneFrame(flight, start + 1800000, 180, FlightUtil.ROUTE_OFF_H, 0).position.length();
        const high = FlightUtil.toSceneFrame(flight, start + 1800000, 180, FlightUtil.ROUTE_OFF_H, 1).position.length();
        expect(high).toBeGreaterThan(low);
    });

});

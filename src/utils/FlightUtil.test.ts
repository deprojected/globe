import { IFlightTrack } from "../components/types/IFlightTrack";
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

    it('spreads the labels of flights with the same number along the route, in order of departure', () => {
        const day = 86400000;
        const create = (id: string, name: string, start: number) => ({ ...createFlight([[0, 0, 0], [1, 0, 0]], [start, start + 3600000]), id, name });
        const second = create('b', 'TEST1', day);
        const first = create('a', 'TEST1', 0);
        const third = create('c', 'TEST1', 2 * day);
        const other = create('d', 'OTHER', day);
        const flights = [second, other, third, first];
        expect([first, second, third].map(f => FlightUtil.labelOf(f, flights).position)).toEqual([25, 50, 75]);
        expect(FlightUtil.labelOf(other, flights).position).toBe(50);
    });

    it('keeps a position that was set', () => {
        const a = { ...createFlight([[0, 0, 0], [1, 0, 0]], [0, 1]), id: 'a', label: { position: 10 } };
        const b = { ...createFlight([[0, 0, 0], [1, 0, 0]], [5, 6]), id: 'b' };
        expect(FlightUtil.labelOf(a, [a, b]).position).toBe(10);
        expect(FlightUtil.labelOf(b, [a, b]).position).toBe(67);
    });

});

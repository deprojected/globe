import { describe, expect, it } from 'vitest';
import { SampleFlightUtil } from './SampleFlightUtil';

describe('SampleFlightUtil', () => {

    const flight = SampleFlightUtil.create(0xffffff);

    it('starts in Vienna and ends in Tokyo', () => {
        const [lonA, latA] = flight.coordinates[0];
        const [lonB, latB] = flight.coordinates[flight.coordinates.length - 1];
        expect(lonA).toBeCloseTo(16.5697, 3);
        expect(latA).toBeCloseTo(48.1103, 3);
        expect(lonB).toBeCloseTo(139.7798, 3);
        expect(latB).toBeCloseTo(35.5523, 3);
    });

    it('has parallel, ascending times and a plausible duration', () => {
        expect(flight.times.length).toBe(flight.coordinates.length);
        expect(flight.times.every((t, i) => i === 0 || t > flight.times[i - 1])).toBe(true);
        expect(flight.start).toBe(flight.times[0]);
        expect(flight.end).toBe(flight.times[flight.times.length - 1]);
        const hours = (flight.end - flight.start) / 3600000;
        expect(hours).toBeGreaterThan(9);
        expect(hours).toBeLessThan(12);
    });

    it('climbs to cruise altitude and lands at ground level', () => {
        const altitudes = flight.coordinates.map(c => c[2]);
        expect(altitudes[0]).toBe(0);
        expect(altitudes[altitudes.length - 1]).toBe(0);
        expect(Math.max(...altitudes)).toBe(11000);
    });

    it('moves slower near the airports than at cruise', () => {
        const stepKm = (i: number) => {
            const [lonA, latA] = flight.coordinates[i];
            const [lonB, latB] = flight.coordinates[i + 1];
            return Math.hypot((lonB - lonA) * Math.cos(latA * Math.PI / 180), latB - latA) * 111.2;
        };
        const middle = Math.floor(flight.coordinates.length / 2);
        expect(stepKm(0)).toBeLessThan(stepKm(middle) / 2);
        expect(stepKm(flight.coordinates.length - 2)).toBeLessThan(stepKm(middle) / 2);
        // about 880 km/h at one point per minute
        expect(stepKm(middle)).toBeGreaterThan(13);
        expect(stepKm(middle)).toBeLessThan(16);
    });

    it('stays on the great circle', () => {
        // the midpoint of the route lies at the middle of the great circle
        const [lon, lat] = SampleFlightUtil.interpolate(0.5);
        expect(lat).toBeGreaterThan(48);
        expect(lon).toBeGreaterThan(70);
        expect(lon).toBeLessThan(90);
    });

});

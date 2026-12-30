import { DateLineUtil } from './DateLineUtil';

const line = (DateLineUtil.toFeatures()[0].geometry as GeoJSON.LineString).coordinates.map(([lon, lat]) => [(lon + 360) % 360, lat]);

/**
 * true for a place on the asian side, a day ahead: going east from it the line is crossed an odd number of times
 */
const isAhead = (lon: number, lat: number): boolean => {
    const x = (lon + 360) % 360;
    return line.slice(1).filter(([x1, y1], i) => {
        const [x0, y0] = line[i];
        return (y0 > lat) !== (y1 > lat) && x0 + (x1 - x0) * (lat - y0) / (y1 - y0) > x;
    }).length % 2 === 1;
};

describe('DateLineUtil', () => {

    it('runs from pole to pole, never more than half a turn at once', () => {
        expect(line[0]).toEqual([180, 90]);
        expect(line[line.length - 1]).toEqual([180, -90]);
        expect(line.slice(1).every(([x], i) => Math.abs(x - line[i][0]) < 180)).toBe(true);
    });

    it.each([
        ['Big Diomede', -169.06, 65.78], ['Wrangel Island', -179.4, 71.2], ['Uelen', -169.81, 66.16], ['Provideniya', -173.2, 64.42], ['Kamchatka', 160, 56],
        ['Wake Island', 166.6, 19.3], ['Funafuti', 179.2, -8.5], ['Fiji', -179.9, -16.8], ['Tarawa', 173, 1.4], ['Kanton', -171.7, -2.8], ['Kiritimati', -157.4, 1.87], ['Caroline Island', -150.2, -9.95],
        ['Tokelau', -171.8, -9.2], ['Apia', -171.76, -13.83], ['Tonga', -175.2, -21.1], ['Chatham Islands', -176.5, -44],
    ])('has %s on the side a day ahead', (_name, lon, lat) => expect(isAhead(lon, lat)).toBe(true));

    it.each([
        ['Little Diomede', -168.92, 65.75], ['Saint Lawrence Island', -171.75, 63.78], ['Attu', 172.9, 52.9], ['Midway', -177.4, 28.2], ['Baker Island', -176.5, 0.2], ['Jarvis Island', -160, -0.37], ['Palmyra', -162.1, 5.9],
        ['Honolulu', -157.9, 21.3], ['Pago Pago', -170.7, -14.28], ['Niue', -169.9, -19.05], ['Rarotonga', -159.8, -21.2], ['Papeete', -149.6, -17.5], ['Marquesas', -139.5, -9.4],
    ])('has %s on the side a day behind', (_name, lon, lat) => expect(isAhead(lon, lat)).toBe(false));

});

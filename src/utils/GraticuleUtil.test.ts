import { GraticuleUtil } from './GraticuleUtil';

describe('GraticuleUtil', () => {

    const features = GraticuleUtil.toFeatures(15, 5);
    const lines = features.map(f => ({ type: f.properties.type, coordinates: (f.geometry as GeoJSON.LineString).coordinates }));

    it('types every line by the grid it belongs to', () => {
        expect(new Set(lines.map(l => l.type))).toEqual(new Set(['15°', '5°']));
    });

    it('draws meridians every 5°, primary within 75° of the equator, secondary up to 85°', () => {
        const meridians = lines.filter(l => l.coordinates[0][0] === l.coordinates[1][0]);
        // 72 meridians, the 24 primary ones in three parts
        expect(meridians).toHaveLength(48 + 24 * 3);
        const primary = meridians.filter(l => l.type === '15°');
        expect(primary).toHaveLength(24);
        primary.forEach(l => expect(l.coordinates.map(c => c[1])).toEqual([-75, 75]));
        meridians.filter(l => l.coordinates[0][0] === 5).forEach(l => expect(l.coordinates.map(c => c[1])).toEqual([-85, 85]));
    });

    it('draws parallels every 5° up to 85° as closed circles, primary every 15° up to 75°', () => {
        const parallels = lines.filter(l => l.coordinates[0][1] === l.coordinates[1][1]);
        expect(parallels).toHaveLength(35);
        parallels.forEach(l => expect([l.coordinates[0][0], l.coordinates[l.coordinates.length - 1][0]]).toEqual([-180, 180]));
        expect(parallels.filter(l => l.type === '15°').map(l => l.coordinates[0][1])).toEqual([-75, -60, -45, -30, -15, 0, 15, 30, 45, 60, 75]);
    });

});

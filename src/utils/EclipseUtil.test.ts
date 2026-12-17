import { EclipseUtil } from './EclipseUtil';

const MINUTE = 60000;

describe('EclipseUtil', () => {

    it('finds the eclipses of 2026 with their kind and peak', () => {
        const eclipses = EclipseUtil.search(Date.UTC(2026, 0, 1), 4);
        expect(eclipses.map(e => EclipseUtil.toLabel(e))).toEqual(['annular solar', 'total lunar', 'total solar', 'partial lunar']);
        // greatest eclipses as published by NASA (Espenak)
        expect(Math.abs(eclipses[0].peak - Date.UTC(2026, 1, 17, 12, 12))).toBeLessThan(5 * MINUTE);
        expect(Math.abs(eclipses[1].peak - Date.UTC(2026, 2, 3, 11, 33))).toBeLessThan(5 * MINUTE);
        expect(Math.abs(eclipses[2].peak - Date.UTC(2026, 7, 12, 17, 46))).toBeLessThan(5 * MINUTE);
        expect(Math.abs(eclipses[3].peak - Date.UTC(2026, 7, 28, 4, 13))).toBeLessThan(5 * MINUTE);
    });

    it('places the greatest total eclipse of 2026-08-12 near Iceland', () => {
        const total = EclipseUtil.search(Date.UTC(2026, 7, 1), 1)[0];
        expect(total.kind).toBe('total');
        expect(total.lat!).toBeGreaterThan(60);
        expect(total.lat!).toBeLessThan(70);
        expect(total.lon!).toBeGreaterThan(-30);
        expect(total.lon!).toBeLessThan(-20);
    });

    it('lists the total and annular solar eclipses and all lunar eclipses of 2026 and 2027', () => {
        const eclipses = EclipseUtil.list(Date.UTC(2026, 0, 1), Date.UTC(2028, 0, 1));
        // the partial solar eclipse of 2027-07-22 is missing, as there is no path to draw
        expect(eclipses.map(e => `${EclipseUtil.toLabel(e)} ${new Date(e.peak).toISOString().substring(0, 10)}`)).toEqual([
            'annular solar 2026-02-17',
            'total lunar 2026-03-03',
            'total solar 2026-08-12',
            'partial lunar 2026-08-28',
            'annular solar 2027-02-06',
            'penumbral lunar 2027-02-20',
            'penumbral lunar 2027-07-18',
            'total solar 2027-08-02',
            'penumbral lunar 2027-08-17',
        ]);
    });

    it('tracks the place where the moon stands overhead during the total lunar eclipse of 2026-03-03', () => {
        const eclipse = EclipseUtil.search(Date.UTC(2026, 2, 1), 1)[0];
        const track = EclipseUtil.toLunarTrack({ id: 'x', ...eclipse });
        // the penumbral phase lasts about 5.7 hours (NASA)
        expect((track.end - track.start) / 3600000).toBeGreaterThan(5.4);
        expect((track.end - track.start) / 3600000).toBeLessThan(6);
        expect(track.name).toBe('total lunar eclipse 2026-03-03');
        // at the peak (11:33 UTC) the moon stands over the pacific, east of the date line, near 7 N
        const [lon, lat] = EclipseUtil.toSublunarPoint(eclipse.peak);
        expect(lon).toBeGreaterThan(-180);
        expect(lon).toBeLessThan(-160);
        expect(lat).toBeGreaterThan(4);
        expect(lat).toBeLessThan(10);
    });

    it('adds eclipses shown, keeping only what they are and whether they are shown when stored', () => {
        const [annular] = EclipseUtil.search(Date.UTC(2026, 0, 1), 1);
        const item = EclipseUtil.createItem(annular);
        expect(Object.keys(item).sort()).toEqual(['body', 'id', 'kind', 'peak', 'visible']);
        expect(item.visible).toBe(true);
    });

});

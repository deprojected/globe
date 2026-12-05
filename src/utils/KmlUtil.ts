import { IFlightTrack } from "../components/types/IFlightTrack";
import { ObjectUtil } from "./ObjectUtil";

const NS_KML = 'http://www.opengis.net/kml/2.2';
const NS_GX = 'http://www.google.com/kml/ext/2.2';

/**
 * parsing of FlightAware style kml files (a placemark holding a gx:Track with <when> and <gx:coord> per point)
 *
 * @author deprojected
 * @since 05.12.2026
 */
export class KmlUtil {

    /**
     * parse kml text into a flight track
     * @throws Error if the document holds no usable gx:Track
     */
    static parseFlight(text: string, fileName: string, color: number): IFlightTrack {

        const doc = new DOMParser().parseFromString(text, 'text/xml');
        if (doc.getElementsByTagName('parsererror').length > 0) {
            throw new Error('not a valid xml document');
        }

        const track = doc.getElementsByTagNameNS(NS_GX, 'Track')[0];
        if (!track) {
            throw new Error('no gx:Track found (not a FlightAware style kml?)');
        }

        const whens = Array.from(track.getElementsByTagNameNS(NS_KML, 'when'));
        const coords = Array.from(track.getElementsByTagNameNS(NS_GX, 'coord'));

        // pair times and coordinates, dropping unparseable entries
        const points: { time: number, coord: [number, number, number] }[] = [];
        const count = Math.min(whens.length, coords.length);
        for (let i = 0; i < count; i++) {
            const time = Date.parse(whens[i].textContent?.trim() ?? '');
            const [lon, lat, alt] = (coords[i].textContent ?? '').trim().split(/\s+/).map(Number);
            if (Number.isFinite(time) && Number.isFinite(lon) && Number.isFinite(lat)) {
                points.push({ time, coord: [lon, lat, Number.isFinite(alt) ? alt : 0] });
            }
        }
        if (points.length < 2) {
            throw new Error('track has less than 2 timed points');
        }
        points.sort((a, b) => a.time - b.time);

        // name and route from the placemark holding the track, i.e. "DAL40" and "YSSY - KLAX"
        const placemark = track.parentElement;
        const childText = (parent: Element | null, tag: string) => {
            const child = parent ? Array.from(parent.children).find(c => c.localName === tag) : undefined;
            return child?.textContent?.trim() || undefined;
        };

        return {
            id: ObjectUtil.createId(),
            fileName,
            name: childText(placemark, 'name') ?? fileName.replace(/\.kml$/i, ''),
            route: childText(placemark, 'description'),
            coordinates: points.map(p => p.coord),
            times: points.map(p => p.time),
            start: points[0].time,
            end: points[points.length - 1].time,
            color,
        };

    }

}

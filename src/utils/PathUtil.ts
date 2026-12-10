import { IEclipseItem } from "../components/types/IEclipseItem";
import { IFlightTrack, ITrack } from "../components/types/IFlightTrack";
import { IGreatCircle } from "../components/types/IGreatCircle";
import { EclipsePathUtil } from "./EclipsePathUtil";
import { EclipseUtil } from "./EclipseUtil";
import { GreatCircleUtil } from "./GreatCircleUtil";

/**
 * a path in the layers panel keys can be generated along (see FlightUtil.createKeyframes)
 */
export interface IKeyPath {
    id: string;
    group: 'flights' | 'great circles' | 'eclipses';
    /**
     * the text in the keyframe panel's dropdown
     */
    label: string;
    /**
     * false where the path has no times of its own (a great circle): its keys keep the current instant, only the camera moves
     */
    timed: boolean;
    /**
     * the path's date (a flight's departure, an eclipse's greatest moment), stored in its keys and shown in the title of the frame info, none for a great circle
     */
    date?: number;
    /**
     * true where there is nothing on the ground for the camera to follow (a lunar eclipse): its keys keep the current view, only the time moves
     */
    fixedCamera: boolean;
    /**
     * the track, computed when keys are generated (an eclipse's path takes a while)
     */
    toTrack: () => ITrack;
}

/**
 * synthetic time per degree along a path without times of its own, so its keys spread evenly along it
 */
const UNTIMED_MS_PER_DEG = 60000;

const formatDate = (instant: number): string => new Date(instant).toISOString().substring(0, 16).replace('T', ' ');

/**
 * the paths of the layers panel as tracks to generate keys along: flights, great circles and eclipses
 *
 * @author deprojected
 * @since 09.12.2026
 */
export class PathUtil {

    static toKeyPaths(flights: IFlightTrack[], circles: IGreatCircle[], eclipses: IEclipseItem[]): IKeyPath[] {
        return [
            ...flights.map<IKeyPath>(flight => ({
                id: flight.id,
                group: 'flights',
                label: `${flight.name} ${flight.route ?? ''} (${formatDate(flight.start)})`,
                timed: true,
                date: flight.start,
                fixedCamera: false,
                toTrack: () => flight,
            })),
            ...circles.map<IKeyPath>(circle => ({
                id: circle.id,
                group: 'great circles',
                label: `${circle.from.text} – ${circle.to.text}`,
                timed: false,
                fixedCamera: false,
                toTrack: () => PathUtil.toCircleTrack(circle),
            })),
            ...eclipses.map<IKeyPath>(eclipse => ({
                id: eclipse.id,
                group: 'eclipses',
                label: `${EclipseUtil.toLabel(eclipse)} (${formatDate(eclipse.peak)})`,
                timed: true,
                date: eclipse.peak,
                fixedCamera: eclipse.body === 'lunar',
                toTrack: () => PathUtil.toEclipseTrack(eclipse),
            })),
        ];
    }

    /**
     * the short way between the ends of a great circle, with synthetic times growing with the distance
     */
    static toCircleTrack(circle: IGreatCircle): ITrack {
        const points = GreatCircleUtil.toPath(circle.from, circle.to).arc.flat();
        const times = [0];
        for (let i = 1; i < points.length; i++) {
            times.push(times[i - 1] + GreatCircleUtil.toAngleDeg({ lon: points[i - 1][0], lat: points[i - 1][1] }, { lon: points[i][0], lat: points[i][1] }) * UNTIMED_MS_PER_DEG);
        }
        return {
            id: circle.id,
            name: `${circle.from.text} – ${circle.to.text}`,
            coordinates: points.map(([lon, lat]) => [lon, lat, 0]),
            times,
            start: 0,
            end: times[times.length - 1],
        };
    }

    /**
     * the center line of a solar eclipse, the track of the place below the moon of a lunar eclipse
     */
    static toEclipseTrack(eclipse: IEclipseItem): ITrack {
        return eclipse.body === 'solar'
            ? EclipsePathUtil.toTrack(eclipse.id, EclipseUtil.toTitle(eclipse), eclipse.peak)
            : EclipseUtil.toLunarTrack(eclipse);
    }

}

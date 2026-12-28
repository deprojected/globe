import { Position } from "geojson";
import { IBuffer } from "../components/types/IBuffer";
import { TGeoJsonLayerGeometry } from "../components/types/IGeoJsonLayer";
import { AreaLabelUtil } from "./AreaLabelUtil";
import { BufferUtil } from "./BufferUtil";
import { GreatCircleUtil } from "./GreatCircleUtil";
import { GroundNameUtil, INameCandidate, INameText } from "./GroundNameUtil";

/**
 * the labels worked out last per source, with what they were made for: they are placed again whenever a name of any layer changes
 */
const candidateCache = new WeakMap<TGeoJsonLayerGeometry, { key: string, candidates: INameCandidate[] }>();

const anchorCache = new WeakMap<TGeoJsonLayerGeometry, Position>();

/**
 * labels of the geodetic buffers: the radii on the ground, each on its ring, which leaves a gap for it like the lines of layers do for names on them (see LineGapUtil), and the place of the name
 *
 * @author deprojected
 * @since 27.12.2026
 */
export class BufferLabelUtil {

    /**
     * the id of these labels among those of the layers (see useGroundNames)
     */
    static readonly NAMES_ID = 'buffers';
    /**
     * the letters are no higher than this share of the radius, and of the way to the next ring, so they stay clear of the feature and the other rings
     */
    static readonly SIZE_SHARE = 0.6;

    /**
     * the largest letters for each radius, in km
     */
    static toSizes(radiiKm: number[], size: number): number[] {
        // the feature is at 0, between the rings inside and outside of it
        const lines = [0, ...radiiKm];
        return radiiKm.map(radiusKm => {
            const room = Math.min(...lines.filter(other => other !== radiusKm).map(other => Math.abs(other - radiusKm)));
            return Math.min(size, room * BufferLabelUtil.SIZE_SHARE);
        });
    }

    /**
     * where the rings are labelled: where the first radius was clicked, otherwise at the northern or southern end of the innermost ring, where the text is level, the one farther from the poles
     */
    static toLabelAt(buffer: IBuffer): Position | undefined {
        if (buffer.labelAt) {
            return buffer.labelAt;
        }
        const places = buffer.radiiKm.map(radiusKm => BufferUtil.toOutline(buffer.source, radiusKm).flat()).find(({ length }) => length > 0);
        if (!places) {
            return undefined;
        }
        const north = places.reduce((a, b) => b[1] > a[1] ? b : a);
        const south = places.reduce((a, b) => b[1] < a[1] ? b : a);
        return Math.abs(north[1]) <= Math.abs(south[1]) ? north : south;
    }

    /**
     * the radii of the visible buffers, each with the places it could go on its ring (see GroundNameUtil.toRingCandidate)
     * @param look changes when measure does, i.e. the font
     */
    static toCandidates(buffers: IBuffer[], size: number, measure: (text: string) => INameText | undefined, look: string): INameCandidate[] {
        return buffers.filter(({ visible }) => visible).flatMap(buffer => {
            const { source, radiiKm, labelAt } = buffer;
            const key = JSON.stringify([radiiKm, labelAt, size, look]);
            const cached = candidateCache.get(source);
            if (cached?.key === key) {
                return cached.candidates;
            }
            const at = BufferLabelUtil.toLabelAt(buffer);
            const sizes = BufferLabelUtil.toSizes(radiiKm, size);
            const candidates = at ? radiiKm.flatMap((radiusKm, i) => {
                const text = measure(BufferUtil.formatRadius(radiusKm));
                const candidate = text && GroundNameUtil.toRingCandidate(BufferUtil.toOutline(source, radiusKm), at, text, sizes[i]);
                return candidate ? [candidate] : [];
            }) : [];
            candidateCache.set(source, { key, candidates });
            return candidates;
        });
    }

    /**
     * where the name of a buffer goes: on a point, half way along the longest part of a line, deep inside the largest polygon (as the names of areas, see AreaLabelUtil)
     */
    static toNameAnchor(source: TGeoJsonLayerGeometry): Position {
        const cached = anchorCache.get(source);
        if (cached) {
            return cached;
        }
        const anchor = toAnchor(source);
        anchorCache.set(source, anchor);
        return anchor;
    }

}

const toAnchor = (source: TGeoJsonLayerGeometry): Position => {
    switch (source.type) {
        case 'Point':
            return source.coordinates;
        case 'MultiPoint':
            return source.coordinates[0];
        case 'LineString':
        case 'MultiLineString': {
            const lines = source.type === 'LineString' ? [source.coordinates] : source.coordinates;
            const measured = lines.map(line => {
                const reached = [0];
                for (let i = 1; i < line.length; i++) {
                    reached.push(reached[i - 1] + GreatCircleUtil.toDistanceKm({ lon: line[i - 1][0], lat: line[i - 1][1] }, { lon: line[i][0], lat: line[i][1] }));
                }
                return { line, reached, length: reached[reached.length - 1] };
            });
            const { line, reached, length } = measured.reduce((a, b) => b.length > a.length ? b : a);
            const i = Math.max(1, reached.findIndex(way => way >= length / 2));
            const share = reached[i] > reached[i - 1] ? (length / 2 - reached[i - 1]) / (reached[i] - reached[i - 1]) : 0;
            const [[lonA, latA], [lonB, latB]] = [line[i - 1], line[i] ?? line[i - 1]];
            const dLon = ((lonB - lonA) % 360 + 540) % 360 - 180;
            return [((lonA + dLon * share + 540) % 360 + 360) % 360 - 180, latA + (latB - latA) * share];
        }
        default: {
            const anchor = AreaLabelUtil.toAnchor({ geometry: source, properties: {} });
            const [lon, lat] = anchor ? [anchor.lon, anchor.lat] : source.type === 'Polygon' ? source.coordinates[0][0] : source.coordinates[0][0][0];
            return [((lon + 540) % 360 + 360) % 360 - 180, lat];
        }
    }
};

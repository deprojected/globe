import { Position } from "geojson";
import { IBuffer } from "../components/types/IBuffer";
import { IGeoJsonLayer, IGeoJsonLayerFeature } from "../components/types/IGeoJsonLayer";
import { IGreatCircle, IGreatCircleEnd } from "../components/types/IGreatCircle";
import { ISymbology } from "../components/types/ISymbology";
import { ITriangle } from "../components/types/ITriangle";
import { BufferUtil } from "./BufferUtil";
import { GeoJsonLayerUtil } from "./GeoJsonLayerUtil";
import { GreatCircleUtil, TLonLat } from "./GreatCircleUtil";
import { GroundLabelUtil } from "./GroundLabelUtil";
import { TriangleUtil } from "./TriangleUtil";

/**
 * the content that is not a geojson layer, but can be snapped to
 */
export interface ISnapContent {
    circles: IGreatCircle[];
    triangles: ITriangle[];
    buffers: IBuffer[];
    symbology: Pick<ISymbology, 'circle' | 'triangle' | 'buffer'>;
}

/**
 * kept per item, it is replaced when it changes, by what of it is drawn
 */
const kept = new WeakMap<object, Map<string, IGeoJsonLayer>>();

const keep = (item: object, key: string, make: () => IGeoJsonLayer): IGeoJsonLayer => {
    const layers = kept.get(item) ?? new Map<string, IGeoJsonLayer>();
    kept.set(item, layers);
    const layer = layers.get(key) ?? make();
    layers.set(key, layer);
    return layer;
};

/**
 * an end or a corner, one without a name has its coordinates or its letter for a text
 */
const toPlace = ({ text, lon, lat }: IGreatCircleEnd, fallback: string): IGeoJsonLayerFeature => {
    const name = text.trim() || fallback;
    return { geometry: { type: 'Point', coordinates: [lon, lat] }, properties: { name }, ...(name === fallback || name === GroundLabelUtil.formatCoordinates(lon, lat) ? { unnamed: true } : {}) };
};

/**
 * lines whose positions are steps, none of them is a vertex to snap to
 */
const toLines = (runs: TLonLat[][], name: string): IGeoJsonLayerFeature => ({ geometry: { type: 'MultiLineString', coordinates: runs as Position[][] }, properties: { name }, vertices: [] });

const toLayer = (name: string, features: IGeoJsonLayerFeature[]): IGeoJsonLayer => GeoJsonLayerUtil.create(name, features, 0xffffff, 'line');

/**
 * great circles, triangles and buffers as layers for SnapUtil, never drawn: their lines as they are drawn, the ends of circles and the corners of triangles as points
 *
 * @author deprojected
 * @since 29.12.2026
 */
export class SnapContentUtil {

    static toLayers({ circles, triangles, buffers, symbology }: ISnapContent): IGeoJsonLayer[] {
        const { circle: circleLook, triangle: triangleLook, buffer: bufferLook } = symbology;
        const layers: IGeoJsonLayer[] = [];
        if (circleLook.route.opacity > 0) {
            circles.filter(c => c.visible).forEach(circle => layers.push(keep(circle, '', () => {
                const { from, to } = circle;
                const name = `${from.text} – ${to.text}`;
                const { arc, rest } = GreatCircleUtil.toPath(from, to);
                return toLayer(name, [toPlace(from, 'start'), toPlace(to, 'end'), toLines([...arc, ...rest], name)]);
            })));
        }
        if (triangleLook.route.opacity > 0) {
            const { restShown } = triangleLook;
            triangles.filter(t => t.visible).forEach(triangle => layers.push(keep(triangle, `${restShown}`, () => {
                const { corners } = triangle;
                const nameOf = (index: number) => corners[index].text.trim() || TriangleUtil.toCornerName(index);
                return toLayer('triangle', [
                    ...corners.map((corner, i) => toPlace(corner, TriangleUtil.toCornerName(i))),
                    ...TriangleUtil.toSides(triangle).map(([a, b]) => {
                        const { arc, rest } = GreatCircleUtil.toPath(corners[a], corners[b]);
                        return toLines(restShown ? [...arc, ...rest] : arc, `${nameOf(a)} – ${nameOf(b)}`);
                    }),
                ]);
            })));
        }
        buffers.filter(b => b.visible).forEach(buffer => {
            const { source, radiiKm, name } = buffer;
            if (bufferLook.route.opacity > 0) {
                layers.push(keep(buffer, 'rings', () => toLayer(name, radiiKm.map(radiusKm => toLines(BufferUtil.toOutline(source, radiusKm), `${name} · ${BufferUtil.formatRadius(radiusKm)}`)))));
            }
            // drawn also when its own layer is hidden
            if (bufferLook.featureShown && bufferLook.featureLine.opacity > 0) {
                layers.push(keep(buffer, 'feature', () => toLayer(name, [{ geometry: source, properties: { name } }])));
            }
        });
        return layers;
    }

}

import { Position } from "geojson";
import { IBuffer } from "../components/types/IBuffer";
import { IGeoJsonLayer, IGeoJsonLayerFeature } from "../components/types/IGeoJsonLayer";
import { ITriangle } from "../components/types/ITriangle";
import { BufferUtil } from "./BufferUtil";
import { DrawingUtil } from "./DrawingUtil";
import { GeoJsonLayerGeometryUtil } from "./GeoJsonLayerGeometryUtil";
import { PolygonToolUtil, TParts } from "./PolygonToolUtil";
import { TriangleUtil } from "./TriangleUtil";

/**
 * a polygon on the globe a tool can take, as it is when it is picked
 */
export interface IToolSource {
    /**
     * tells it from the others at the same place
     */
    key: string;
    name: string;
    /**
     * what it belongs to, the name of its layer or the kind of content
     */
    origin: string;
    toParts: () => TParts;
}

export interface IToolContent {
    geoJsonLayers: IGeoJsonLayer[];
    triangles: ITriangle[];
    buffers: IBuffer[];
}

/**
 * the polygons of a feature for finding it quickly while the mouse moves: unwrapped rings, and the latitudes they span
 */
interface IArea {
    rings: [number, number][][];
    south: number;
    north: number;
}
const areas = new WeakMap<IGeoJsonLayerFeature, IArea[]>();

const toAreas = (feature: IGeoJsonLayerFeature): IArea[] => {
    const known = areas.get(feature);
    if (known) {
        return known;
    }
    const { geometry } = feature;
    const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.type === 'MultiPolygon' ? geometry.coordinates : [];
    const result = polygons.map((polygon): IArea => {
        const rings = polygon.map(ring => GeoJsonLayerGeometryUtil.toRing(ring).ring).filter(ring => ring.length >= 3);
        const lats = rings.flat().map(([, lat]) => lat);
        return { rings, south: lats.reduce((a, b) => Math.min(a, b), 90), north: lats.reduce((a, b) => Math.max(a, b), -90) };
    });
    areas.set(feature, result);
    return result;
};

const isInArea = ({ rings, south, north }: IArea, lon: number, lat: number): boolean => lat >= south && lat <= north && [0, -360, 360].some(shift => {
    let inside = false;
    for (const ring of rings) {
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
            const [lonI, latI] = ring[i];
            const [lonJ, latJ] = ring[j];
            if ((latI > lat) !== (latJ > lat) && lon + shift < (lonJ - lonI) * (lat - latI) / (latJ - latI) + lonI) {
                inside = !inside;
            }
        }
    }
    return inside;
});

const isIn = (feature: IGeoJsonLayerFeature, lon: number, lat: number): boolean => toAreas(feature).some(area => isInArea(area, lon, lat));

/**
 * the triangles of a strip as features, their sides great circles
 */
const faces = new WeakMap<ITriangle, IGeoJsonLayerFeature[]>();
const toFaces = (triangle: ITriangle): IGeoJsonLayerFeature[] => {
    const known = faces.get(triangle) ?? TriangleUtil.toFaceCorners(triangle).map((corners, i) => DrawingUtil.toFeature({
        id: `${triangle.id}-${i}`, kind: 'polygon', name: '', group: 'triangle', edges: 'shortest', positions: corners.map(({ lon, lat }): Position => [lon, lat]),
    }));
    faces.set(triangle, known);
    return known;
};

const nameOf = (layer: IGeoJsonLayer, feature: IGeoJsonLayerFeature): string => {
    const value = layer.labelField ? feature.properties[layer.labelField] : undefined;
    return value === null || value === undefined || String(value).trim() === '' ? layer.fileName : String(value);
};

/**
 * the polygons the tools can take: those of the layers shown, drawn ones among them, the buffers, each ring with all inside of it, and the triangles
 *
 * @author deprojected
 * @since 29.12.2026
 */
export class ToolSourceUtil {

    /**
     * all polygons at a place, the most likely one first: drawn ones, buffers from the smallest on, triangles, then the layers in list order
     */
    static find({ geoJsonLayers, triangles, buffers }: IToolContent, lon: number, lat: number): IToolSource[] {
        const ofLayers = (drawn: boolean) => geoJsonLayers.filter(l => l.visible && !!l.drawn === drawn).flatMap(layer => layer.features.flatMap((feature, i): IToolSource[] => isIn(feature, lon, lat) ? [{
            key: `${layer.id}:${i}`, name: nameOf(layer, feature), origin: layer.fileName, toParts: () => PolygonToolUtil.toParts(feature.geometry),
        }] : []));
        const ofBuffers = buffers.filter(b => b.visible).flatMap(({ id, name, source, radiiKm }) => {
            const distanceKm = BufferUtil.toRadiusKm(source, lon, lat);
            return radiiKm.filter(radiusKm => distanceKm <= radiusKm).map(radiusKm => ({
                radiusKm,
                source: { key: `${id}:${radiusKm}`, name: `${name} ${BufferUtil.formatRadius(radiusKm)}`, origin: 'buffer', toParts: () => PolygonToolUtil.toBufferParts(source, radiusKm) },
            }));
        }).sort((a, b) => a.radiusKm - b.radiusKm).map(b => b.source);
        const ofTriangles = triangles.filter(t => t.visible && toFaces(t).some(face => isIn(face, lon, lat))).map((triangle): IToolSource => ({
            key: triangle.id, name: TriangleUtil.toListText(triangle), origin: 'triangle', toParts: () => PolygonToolUtil.toUnion(toFaces(triangle).map(face => PolygonToolUtil.toParts(face.geometry))),
        }));
        return [...ofLayers(true), ...ofBuffers, ...ofTriangles, ...ofLayers(false)];
    }

}

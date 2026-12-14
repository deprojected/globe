import { useMemo } from "react";
import { IGeoJsonLayer, IGeoJsonLayerFeature, ILabelRank, TGeoJsonLayerKind } from "../components/types/IGeoJsonLayer";
import { AreaLabelUtil, IAreaAnchor } from "./AreaLabelUtil";
import { GeoJsonLayerUtil } from "./GeoJsonLayerUtil";
import { GroundNameTextUtil } from "./GroundNameTextUtil";
import { GroundNameUtil, INameCandidate, IPlacedName, TCoverage } from "./GroundNameUtil";

/**
 * where the names of polygons go, per features (the costly part, kept while only the style changes)
 */
const anchorCache = new WeakMap<IGeoJsonLayerFeature[], IAreaAnchor[][]>();
/**
 * the candidates per features, by kind, label field and size
 */
const candidateCache = new WeakMap<IGeoJsonLayerFeature[], Map<string, INameCandidate[]>>();
/**
 * a number per features, so a change of features changes the key of the placement
 */
const featureIds = new WeakMap<IGeoJsonLayerFeature[], number>();
let nextFeatureId = 0;

const featureIdOf = (features: IGeoJsonLayerFeature[]): number => {
    let id = featureIds.get(features);
    if (id === undefined) {
        id = nextFeatureId++;
        featureIds.set(features, id);
    }
    return id;
};

/**
 * the coverage of the polygon layers last shown, by the key of their features
 */
let coverageCache: { key: string, coverage: TCoverage } | undefined;

/**
 * where the visible polygon layers are (see GroundNameUtil.toCoverage), with its key, undefined if none is visible
 */
const coverageOf = (layers: IGeoJsonLayer[]): { key: string, coverage: TCoverage } | undefined => {
    const polygonLayers = layers.filter(layer => layer.visible && GeoJsonLayerUtil.kindOf(layer) === 'polygon' && layer.features.length > 0);
    if (polygonLayers.length === 0) {
        return undefined;
    }
    const key = polygonLayers.map(layer => featureIdOf(layer.features)).join(',');
    if (coverageCache?.key !== key) {
        coverageCache = { key, coverage: GroundNameUtil.toCoverage(polygonLayers.flatMap(layer => layer.features)) };
    }
    return coverageCache;
};

/**
 * @param coverage where the polygons are, for the names of lines (see GroundNameUtil.toLineCandidates)
 */
const rankKeyOf = (rank: ILabelRank | undefined): string => rank ? `${rank.field}${rank.descending ? '↓' : '↑'}` : '';

const candidatesOf = (features: IGeoJsonLayerFeature[], kind: TGeoJsonLayerKind, labelField: string, size: number, offset: number, rank: ILabelRank | undefined, coverage: { key: string, coverage: TCoverage } | undefined): INameCandidate[] => {
    let byKey = candidateCache.get(features);
    if (!byKey) {
        byKey = new Map();
        candidateCache.set(features, byKey);
    }
    const key = `${kind}|${labelField}|${size}|${rankKeyOf(rank)}${kind === 'line' ? `|${offset}|${coverage?.key ?? ''}` : ''}`;
    let candidates = byKey.get(key);
    if (!candidates) {
        const measure = GroundNameTextUtil.measure;
        if (kind === 'point') {
            candidates = GroundNameUtil.toPointCandidates(features, labelField, size, measure, rank);
        } else if (kind === 'line') {
            candidates = GroundNameUtil.toLineCandidates(features, labelField, size, measure, coverage?.coverage, rank, offset);
        } else {
            let anchors = anchorCache.get(features);
            if (!anchors) {
                anchors = AreaLabelUtil.toAnchorSets(features);
                anchorCache.set(features, anchors);
            }
            candidates = GroundNameUtil.toAreaCandidates(features, anchors, labelField, size, measure);
        }
        byKey.set(key, candidates);
    }
    return candidates;
};

/**
 * true if a layer shows its names on the ground
 */
export const showsGroundNames = (layer: IGeoJsonLayer): boolean => layer.visible && layer.areaLabels.shown && !!layer.labelField && layer.features.length > 0;

/**
 * the names on the ground of all layers, placed together so they do not overlap (see GroundNameUtil.place), by layer id
 * the names of large areas first, then the layers in list order: points, then lines, then polygons (see GeoJsonLayerUtil.sortByKind)
 * placed again only when what is shown changes (layers shown, their features, label fields, ranks and sizes, the visible polygon layers under the names of lines), not when the names are only restyled
 */
export const useGroundNames = (layers: IGeoJsonLayer[] | undefined): Map<string, IPlacedName[]> => {
    const shown = (layers ?? []).filter(showsGroundNames);
    const showsLines = shown.some(layer => GeoJsonLayerUtil.kindOf(layer) === 'line');
    const polygonKey = showsLines ? (layers ?? []).filter(layer => layer.visible && GeoJsonLayerUtil.kindOf(layer) === 'polygon').map(layer => featureIdOf(layer.features)).join(',') : '';
    const key = shown.map(layer => `${layer.id}:${GeoJsonLayerUtil.kindOf(layer)}:${layer.labelField}:${layer.areaLabels.size}:${layer.areaLabels.offset}:${rankKeyOf(layer.labelRank)}:${featureIdOf(layer.features)}`).join('|') + `|polygons:${polygonKey}`;
    return useMemo(() => {
        const coverage = showsLines ? coverageOf(layers ?? []) : undefined;
        const candidates = shown.map(layer => candidatesOf(layer.features, GeoJsonLayerUtil.kindOf(layer), layer.labelField!, layer.areaLabels.size, layer.areaLabels.offset, layer.labelRank, coverage));
        const placed = GroundNameUtil.place(candidates);
        return new Map(shown.map((layer, index) => [layer.id, placed[index]]));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key]);
};

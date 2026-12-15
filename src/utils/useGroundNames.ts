import { useEffect, useMemo, useState } from "react";
import { RasterUtil } from "../raster/RasterUtil";
import { AssetUtil } from "./AssetUtil";
import { IGeoJsonLayer, IGeoJsonLayerFeature, ILabelRank, TGeoJsonLayerKind } from "../components/types/IGeoJsonLayer";
import { AreaLabelUtil, IAreaAnchor } from "./AreaLabelUtil";
import { GeoJsonLayerUtil } from "./GeoJsonLayerUtil";
import { GroundNameTextUtil } from "./GroundNameTextUtil";
import { MgrsUtil } from "./MgrsUtil";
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
 * where the land is, by the elevation raster, once it is loaded (see GroundNameUtil.toLandCoverage)
 */
let landCoverage: TCoverage | undefined;

const rankKeyOf = (rank: ILabelRank | undefined): string => rank ? `${rank.field}${rank.descending ? '↓' : '↑'}` : '';

/**
 * @param land where the land is, for the names of lines (see GroundNameUtil.toLineCandidates), undefined until the raster is loaded
 */
const candidatesOf = (features: IGeoJsonLayerFeature[], kind: TGeoJsonLayerKind, labelField: string, size: number, offset: number, rank: ILabelRank | undefined, land: TCoverage | undefined): INameCandidate[] => {
    let byKey = candidateCache.get(features);
    if (!byKey) {
        byKey = new Map();
        candidateCache.set(features, byKey);
    }
    const key = `${kind}|${labelField}|${size}|${rankKeyOf(rank)}${kind === 'line' ? `|${offset}|${land ? 'land' : ''}` : ''}`;
    let candidates = byKey.get(key);
    if (!candidates) {
        const measure = GroundNameTextUtil.measure;
        if (kind === 'point') {
            candidates = GroundNameUtil.toPointCandidates(features, labelField, size, measure, rank);
        } else if (kind === 'line') {
            candidates = GroundNameUtil.toLineCandidates(features, labelField, size, measure, land, rank, offset);
        } else {
            let anchors = anchorCache.get(features);
            if (!anchors) {
                anchors = AreaLabelUtil.toAnchorSets(features);
                anchorCache.set(features, anchors);
            }
            candidates = GroundNameUtil.toAreaCandidates(features, anchors, labelField, size, measure, MgrsUtil.toAreaCandidateOptions(features));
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
 * placed again only when what is shown changes (layers shown, their features, label fields, ranks, sizes and offsets, the land once the raster is loaded), not when the names are only restyled
 * the names of lines go over the sea where they can, by the elevation raster (placed without it until it is loaded)
 */
export const useGroundNames = (layers: IGeoJsonLayer[] | undefined): Map<string, IPlacedName[]> => {
    const shown = (layers ?? []).filter(showsGroundNames);
    const showsLines = shown.some(layer => GeoJsonLayerUtil.kindOf(layer) === 'line');
    const [land, setLand] = useState<TCoverage | undefined>(() => landCoverage);
    useEffect(() => {
        if (!showsLines || land) {
            return;
        }
        let cancelled = false;
        RasterUtil.getRasterData(AssetUtil.url('images/elev_merge.jpg')).then(rasterData => {
            landCoverage ??= GroundNameUtil.toLandCoverage(rasterData);
            if (!cancelled) {
                setLand(() => landCoverage);
            }
        }).catch(error => console.error('failed to load the elevation for the names of lines', error));
        return () => {
            cancelled = true;
        };
    }, [showsLines, land]);
    const key = shown.map(layer => `${layer.id}:${GeoJsonLayerUtil.kindOf(layer)}:${layer.labelField}:${layer.areaLabels.size}:${layer.areaLabels.offset}:${rankKeyOf(layer.labelRank)}:${featureIdOf(layer.features)}`).join('|') + `|land:${showsLines && land ? 1 : 0}`;
    return useMemo(() => {
        const candidates = shown.map(layer => candidatesOf(layer.features, GeoJsonLayerUtil.kindOf(layer), layer.labelField!, layer.areaLabels.size, layer.areaLabels.offset, layer.labelRank, land));
        const placed = GroundNameUtil.place(candidates);
        return new Map(shown.map((layer, index) => [layer.id, placed[index]]));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key]);
};

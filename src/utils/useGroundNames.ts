import { useEffect, useMemo, useState } from "react";
import { RasterUtil } from "../raster/RasterUtil";
import { AssetUtil } from "./AssetUtil";
import { IBuffer } from "../components/types/IBuffer";
import { IAreaLabelSymbol, IGeoJsonLayer, IGeoJsonLayerFeature, ILabelRank, TGeoJsonLayerKind } from "../components/types/IGeoJsonLayer";
import { AreaLabelUtil, IAreaAnchor } from "./AreaLabelUtil";
import { BufferLabelUtil } from "./BufferLabelUtil";
import { GeoJsonLayerUtil } from "./GeoJsonLayerUtil";
import { GroundNameTextUtil } from "./GroundNameTextUtil";
import { TFontStyle, TTextFont, useHudFont } from "./FontUtil";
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
const candidatesOf = (features: IGeoJsonLayerFeature[], kind: TGeoJsonLayerKind, labelField: string, size: number, offset: number, rank: ILabelRank | undefined, land: TCoverage | undefined, font: TTextFont, fontStyle: TFontStyle, fontLoaded: boolean): INameCandidate[] => {
    let byKey = candidateCache.get(features);
    if (!byKey) {
        byKey = new Map();
        candidateCache.set(features, byKey);
    }
    // the names are measured in their font and style, the font of the frame info again once it is loaded
    const key = `${kind}|${labelField}|${size}|${rankKeyOf(rank)}|${font}|${fontStyle}${font === 'hud' && !fontLoaded ? '…' : ''}${kind === 'line' ? `|${offset}|${land ? 'land' : ''}` : ''}`;
    let candidates = byKey.get(key);
    if (!candidates) {
        const measure = (kind: TGeoJsonLayerKind, name: string) => GroundNameTextUtil.measure(kind, name, font, fontStyle);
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
 * the radii of the geodetic buffers too, by BufferLabelUtil.NAMES_ID, before all others
 * the names of large areas first, then the layers in list order: points, then lines, then polygons (see GeoJsonLayerUtil.sortByKind), the numbers of the contours and depth lines after all others
 * placed again only when what is shown changes (layers shown, their features, label fields, ranks, sizes, offsets, fonts and styles, the land once the raster is loaded, the font of the frame info once it is loaded), not when the names are only restyled
 * the names of lines go over the sea where they can, by the elevation raster (placed without it until it is loaded)
 */
export const useGroundNames = (layers: IGeoJsonLayer[] | undefined, buffers: IBuffer[] | undefined, radiusText: IAreaLabelSymbol): Map<string, IPlacedName[]> => {
    const isLast = ({ builtIn }: IGeoJsonLayer) => builtIn && GeoJsonLayerUtil.BUILT_IN[builtIn].namesLast ? 1 : 0;
    const shown = (layers ?? []).filter(showsGroundNames).sort((a, b) => isLast(a) - isLast(b));
    const labelled = radiusText.shown ? (buffers ?? []).filter(({ visible }) => visible) : [];
    const fontLoaded = useHudFont();
    const waitsForFont = !fontLoaded && (shown.some(layer => layer.areaLabels.font === 'hud') || labelled.length > 0 && radiusText.font === 'hud');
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
    const key = shown.map(layer => `${layer.id}:${GeoJsonLayerUtil.kindOf(layer)}:${layer.labelField}:${layer.areaLabels.size}:${layer.areaLabels.offset}:${layer.areaLabels.font}:${layer.areaLabels.fontStyle}:${rankKeyOf(layer.labelRank)}:${featureIdOf(layer.features)}`).join('|') + `|land:${showsLines && land ? 1 : 0}|font:${waitsForFont ? 0 : 1}|buffers:${labelled.map(({ id, radiiKm }) => `${id}:${radiiKm.join(',')}`).join(';')}:${radiusText.size}:${radiusText.font}:${radiusText.fontStyle}`;
    return useMemo(() => {
        const candidates = shown.map(layer => candidatesOf(layer.features, GeoJsonLayerUtil.kindOf(layer), layer.labelField!, layer.areaLabels.size, layer.areaLabels.offset, layer.labelRank, land, layer.areaLabels.font, layer.areaLabels.fontStyle, fontLoaded));
        const radii = BufferLabelUtil.toCandidates(labelled, radiusText.size, text => GroundNameTextUtil.measure('line', text, radiusText.font, radiusText.fontStyle), `${radiusText.font}|${radiusText.fontStyle}|${waitsForFont}`);
        const [placedRadii, ...placed] = GroundNameUtil.place([radii, ...candidates]);
        return new Map([[BufferLabelUtil.NAMES_ID, placedRadii], ...shown.map((layer, index): [string, IPlacedName[]] => [layer.id, placed[index]])]);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key]);
};

import { Dispatch, SetStateAction, useEffect, useRef } from "react";
import { IDrawing } from "../components/types/IDrawing";
import { IGeoJsonLayer } from "../components/types/IGeoJsonLayer";
import { DrawingUtil } from "./DrawingUtil";
import { TGeoJsonLayerStyle } from "./GeoJsonLayerUtil";

/**
 * keeps the layers of the drawn groups in line with the elements drawn (see DrawingUtil.toLayers): the elements hold the shapes and the names of the groups, the layers their look and whether they are shown
 *
 * @author deprojected
 * @since 28.12.2026
 */
export const useDrawnLayers = (drawings: IDrawing[], setGeoJsonLayers: Dispatch<SetStateAction<IGeoJsonLayer[]>>) => {
    const previousRef = useRef<IDrawing[]>([]);
    // the looks of groups that are gone, for one of the same name in this session
    const looksRef = useRef(new Map<string, TGeoJsonLayerStyle>());
    useEffect(() => {
        const previous = previousRef.current;
        previousRef.current = drawings;
        setGeoJsonLayers(layers => DrawingUtil.toLayers(layers, previous, drawings, looksRef.current));
        // the setter keeps its identity
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [drawings]);
};

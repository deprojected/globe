import { useEffect, useState } from "react";
import { IRasterData } from "../raster/IRasterData";
import { RasterUtil } from "../raster/RasterUtil";
import { AssetUtil } from "./AssetUtil";
import { GroundLabelUtil } from "./GroundLabelUtil";

/**
 * the elevation raster the layers' points and lines are placed on (loaded once, shared), undefined until loaded
 * for things drawn on the ground: labels, great circles
 *
 * @author deprojected
 * @since 08.12.2026
 */
export function useElevationRaster(): IRasterData | undefined {
    const [rasterData, setRasterData] = useState<IRasterData>();
    useEffect(() => {
        let cancelled = false;
        RasterUtil.getRasterData(AssetUtil.url(GroundLabelUtil.ELEVATION_PATH)).then(data => {
            if (!cancelled) {
                setRasterData(data);
            }
        }).catch(e => console.warn('elevation not loaded', e));
        return () => {
            cancelled = true;
        };
    }, []);
    return rasterData;
}

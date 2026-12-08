import { useEffect, useMemo, useState } from "react";
import { IRasterData } from "../raster/IRasterData";
import { RasterUtil } from "../raster/RasterUtil";
import { AssetUtil } from "../utils/AssetUtil";
import { GeoUtil } from "../utils/GeoUtil";
import { GroundLabelUtil } from "../utils/GroundLabelUtil";
import LeaderLabelComponent from "./LeaderLabelComponent";
import { IGroundLabel } from "./types/IGroundLabel";

export interface IGroundLabelProps {
    label: IGroundLabel;
    degS: number;
}

/**
 * label placed on the ground, a dot at its position and a leader line to the text
 *
 * @author deprojected
 * @since 06.12.2026
 */
function GroundLabelComponent(props: IGroundLabelProps) {

    const { label, degS } = props;
    const { lon, lat } = label;

    // the anchor sits on the terrain, where the layers' points and lines are
    const [rasterData, setRasterData] = useState<IRasterData>();
    useEffect(() => {
        let cancelled = false;
        RasterUtil.getRasterData(AssetUtil.url(GroundLabelUtil.ELEVATION_PATH)).then(data => {
            if (!cancelled) {
                setRasterData(data);
            }
        }).catch(e => console.warn('elevation for labels not loaded', e));
        return () => {
            cancelled = true;
        };
    }, []);

    const { anchor, up } = useMemo(() => {
        const sphereCapGeo = GeoUtil.toSphereCapGeo(degS, GroundLabelUtil.toOffH(lon, lat, rasterData));
        return {
            anchor: GeoUtil.degToSphereCapPos(lon - 180, lat, sphereCapGeo),
            up: GeoUtil.degToSphereCapNrm(lon - 180, lat, sphereCapGeo).normalize(),
        };
    }, [lon, lat, degS, rasterData]);

    return (
        <LeaderLabelComponent
            anchor={anchor}
            up={up}
            text={label.text}
            color={GroundLabelUtil.COLOR}
            visible={label.visible && label.text.trim().length > 0}
            length={label.length}
            dot={true}
        />
    );

}

export default GroundLabelComponent;

import { useMemo } from "react";
import { GeoUtil } from "../utils/GeoUtil";
import { GroundLabelUtil } from "../utils/GroundLabelUtil";
import { useElevationRaster } from "../utils/useElevationRaster";
import LeaderLabelComponent from "./LeaderLabelComponent";
import { IGroundLabel } from "./types/IGroundLabel";

export interface IGroundLabelProps {
    label: IGroundLabel;
    degS: number;
    /**
     * share of the terrain's relief, see GeoUtil.toTerrainHeight
     */
    reliefHeight: number;
}

/**
 * label placed on the ground, a dot at its position and a leader line to the text
 *
 * @author deprojected
 * @since 06.12.2026
 */
function GroundLabelComponent(props: IGroundLabelProps) {

    const { label, degS, reliefHeight } = props;
    const { lon, lat } = label;

    // the anchor sits on the terrain, where the layers' points and lines are
    const rasterData = useElevationRaster();

    const { anchor, up } = useMemo(() => {
        const sphereCapGeo = GeoUtil.toSphereCapGeo(degS, GroundLabelUtil.toOffH(lon, lat, rasterData, reliefHeight));
        return {
            anchor: GeoUtil.degToSphereCapPos(lon - 180, lat, sphereCapGeo),
            up: GeoUtil.degToSphereCapNrm(lon - 180, lat, sphereCapGeo).normalize(),
        };
    }, [lon, lat, degS, rasterData, reliefHeight]);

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

import { Line } from "@react-three/drei";
import { useMemo } from "react";
import { Vector3 } from "three";
import { FlightUtil } from "../utils/FlightUtil";
import { GeoUtil } from "../utils/GeoUtil";
import { GreatCircleUtil, TLonLat } from "../utils/GreatCircleUtil";
import { GroundLabelUtil } from "../utils/GroundLabelUtil";
import { useElevationRaster } from "../utils/useElevationRaster";
import { LineStencilUtil } from "../utils/LineStencilUtil";
import GroundLabelComponent from "./GroundLabelComponent";
import { IGreatCircle } from "./types/IGreatCircle";
import { IGroundLabel } from "./types/IGroundLabel";
import { ILabelSymbols } from "./types/ILabelSymbol";

export interface IGreatCircleProps {
    circle: IGreatCircle;
    /**
     * the symbols of both labels, resolved (see LabelSymbolUtil.resolve)
     */
    labelSymbols: ILabelSymbols;
    /**
     * stencil value of the lines, so they are blended once per pixel (see LineStencilUtil)
     */
    stencilRef: number;
    degS: number;
    /**
     * share of the terrain's relief, see GeoUtil.toTerrainHeight
     */
    reliefHeight: number;
}

/**
 * after the water's sun glint (2), like flight routes: lines write depth, the additive glint drawn after them would be missing under them and they would show dark on it
 */
const LINE_RENDER_ORDER = 3;
/**
 * width of the part between the ends, in pixels, as flight routes
 */
const ARC_WIDTH = 3;
/**
 * width of the rest of the circle, in pixels
 */
const REST_WIDTH = 1;

/**
 * a great circle on the ground: the short way between its ends like a flight route, the rest of the circle as a thin line in the same color, a label at each end
 * the line follows the terrain at the height of the labels' anchors (see GroundLabelUtil.toOffH), so it meets the dots of the labels
 *
 * @author deprojected
 * @since 08.12.2026
 */
function GreatCircleComponent(props: IGreatCircleProps) {

    const { circle, labelSymbols, stencilRef, degS, reliefHeight } = props;
    const stencil = LineStencilUtil.toProps(stencilRef);
    const { from, to, color, visible, labelsVisible, length } = circle;

    const rasterData = useElevationRaster();

    const { arc, rest } = useMemo(() => {
        const baseGeo = GeoUtil.toSphereCapGeo(degS, 0);
        const sphereCapGeo = { ...baseGeo };
        const toPoints = (run: TLonLat[]): Vector3[] => run.map(([lon, lat]) => {
            sphereCapGeo.scale = (baseGeo.radius + GroundLabelUtil.toOffH(lon, lat, rasterData, reliefHeight)) / baseGeo.radius;
            return GeoUtil.degToSphereCapPos(lon - 180, lat, sphereCapGeo);
        });
        const path = GreatCircleUtil.toPath(from, to);
        return { arc: path.arc.map(toPoints), rest: path.rest.map(toPoints) };
    }, [from, to, degS, rasterData, reliefHeight]);

    const labels = useMemo<IGroundLabel[]>(() => [from, to].map((end, index) => ({
        id: `${circle.id}-${index}`,
        text: end.text,
        lon: end.lon,
        lat: end.lat,
        visible: visible && labelsVisible && labelSymbols.visible,
        length,
    })), [circle.id, from, to, visible, labelsVisible, labelSymbols.visible, length]);

    return (
        <group frustumCulled={false}>
            <group visible={visible}>
                {arc.map((points, index) => (
                    <Line key={`arc-${index}`} points={points} color={color} opacity={FlightUtil.ROUTE_OPACITY} transparent={true} lineWidth={ARC_WIDTH} renderOrder={LINE_RENDER_ORDER} {...stencil} />
                ))}
                {rest.map((points, index) => (
                    <Line key={`rest-${index}`} points={points} color={color} opacity={FlightUtil.ROUTE_OPACITY} transparent={true} lineWidth={REST_WIDTH} renderOrder={LINE_RENDER_ORDER} {...stencil} />
                ))}
            </group>
            {labels.map(label => <GroundLabelComponent key={label.id} label={label} symbols={labelSymbols} degS={degS} reliefHeight={reliefHeight} />)}
        </group>
    );

}

export default GreatCircleComponent;

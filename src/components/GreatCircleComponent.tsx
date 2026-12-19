import { Line } from "@react-three/drei";
import { useMemo } from "react";
import { GreatCircleUtil, TLonLat } from "../utils/GreatCircleUtil";
import { useElevationRaster } from "../utils/useElevationRaster";
import { LineStencilUtil } from "../utils/LineStencilUtil";
import { SceneSelectUtil } from "../utils/SceneSelectUtil";
import GroundLabelComponent from "./GroundLabelComponent";
import { IGreatCircle } from "./types/IGreatCircle";
import { IGroundLabel } from "./types/IGroundLabel";
import { ILabelSymbols } from "./types/ILabelSymbol";
import { IRouteSymbol } from "./types/IRouteSymbol";

export interface IGreatCircleProps {
    circle: IGreatCircle;
    /**
     * the symbols of both labels, resolved (see LabelSymbolUtil.resolve)
     */
    labelSymbols: ILabelSymbols;
    /**
     * the labels at both ends shown (while the item is)
     */
    labelShown: boolean;
    /**
     * length of the leader lines in output pixels, seen from the side (it points away from the surface)
     */
    labelLength: number;
    /**
     * stencil value of the lines, so they are blended once per pixel (see LineStencilUtil)
     */
    stencilRef: number;
    /**
     * the symbol of the line, resolved (see RouteSymbolUtil.resolve)
     */
    routeSymbol: IRouteSymbol;
    degS: number;
    /**
     * share of the terrain's relief, see GeoUtil.toTerrainHeight
     */
    reliefHeight: number;
    /**
     * called on a click on it, which selects it in the content panel (see SceneSelectUtil), none while nothing can be selected
     */
    onSelect?: () => void;
}

/**
 * a great circle on the ground: the short way between its ends like a flight route, the rest of the circle as a thin line in the same color, a label at each end
 * the line follows the terrain at the height of the labels' anchors (see GroundLabelUtil.toOffH), so it meets the dots of the labels
 *
 * @author deprojected
 * @since 08.12.2026
 */
function GreatCircleComponent(props: IGreatCircleProps) {

    const { circle, labelSymbols, labelShown, labelLength, stencilRef, routeSymbol, degS, reliefHeight, onSelect } = props;
    const selectHandlers = useMemo(() => SceneSelectUtil.toHandlers(onSelect), [onSelect]);
    const dash = routeSymbol.dashed ? { dashed: true, dashScale: 100, dashSize: 1 } : {};
    const stencil = LineStencilUtil.toProps(stencilRef);
    const { from, to, visible } = circle;

    const rasterData = useElevationRaster();

    const { arc, rest } = useMemo(() => {
        const toPoints = (run: TLonLat[]) => GreatCircleUtil.toScenePoints(run, degS, rasterData, reliefHeight);
        const path = GreatCircleUtil.toPath(from, to);
        return { arc: path.arc.map(toPoints), rest: path.rest.map(toPoints) };
    }, [from, to, degS, rasterData, reliefHeight]);

    const labels = useMemo<IGroundLabel[]>(() => [from, to].map((end, index) => ({
        id: `${circle.id}-${index}`,
        text: end.text,
        lon: end.lon,
        lat: end.lat,
        visible: visible && labelShown,
    })), [circle.id, from, to, visible, labelShown]);

    return (
        <group frustumCulled={false}>
            <group visible={visible}>
                {arc.map((points, index) => (
                    <Line key={`arc-${index}`} points={points} color={routeSymbol.color} opacity={routeSymbol.opacity} transparent={true} lineWidth={routeSymbol.width} {...dash} renderOrder={GreatCircleUtil.LINE_RENDER_ORDER} {...stencil} {...selectHandlers} />
                ))}
                {rest.map((points, index) => (
                    <Line key={`rest-${index}`} points={points} color={routeSymbol.color} opacity={routeSymbol.opacity} transparent={true} lineWidth={Math.max(0.5, routeSymbol.width * GreatCircleUtil.REST_WIDTH_SHARE)} {...dash} renderOrder={GreatCircleUtil.LINE_RENDER_ORDER} {...stencil} {...selectHandlers} />
                ))}
            </group>
            {labels.map(label => <GroundLabelComponent key={label.id} label={label} symbols={labelSymbols} length={labelLength} degS={degS} reliefHeight={reliefHeight} onSelect={onSelect} />)}
        </group>
    );

}

export default GreatCircleComponent;

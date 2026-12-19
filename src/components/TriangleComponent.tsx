import { Line } from "@react-three/drei";
import { useMemo } from "react";
import { GreatCircleUtil, TLonLat } from "../utils/GreatCircleUtil";
import { LineStencilUtil } from "../utils/LineStencilUtil";
import { SceneSelectUtil } from "../utils/SceneSelectUtil";
import { TriangleUtil } from "../utils/TriangleUtil";
import { useElevationRaster } from "../utils/useElevationRaster";
import GroundLabelComponent from "./GroundLabelComponent";
import { IGroundLabel } from "./types/IGroundLabel";
import { ILabelSymbols } from "./types/ILabelSymbol";
import { IRouteSymbol } from "./types/IRouteSymbol";
import { ITriangle } from "./types/ITriangle";

export interface ITriangleProps {
    triangle: ITriangle;
    /**
     * the symbols of the labels, resolved (see LabelSymbolUtil.resolve)
     */
    labelSymbols: ILabelSymbols;
    /**
     * the labels at the corners (text and angle) and in the middle (excess) shown (while the item is)
     */
    labelShown: boolean;
    /**
     * length of the leader lines in output pixels, seen from the side (it points away from the surface)
     */
    labelLength: number;
    /**
     * the rest of the great circles the sides lie on drawn too
     */
    restShown: boolean;
    /**
     * stencil value of the lines, so they are blended once per pixel (see LineStencilUtil)
     */
    stencilRef: number;
    /**
     * the symbol of the sides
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
 * a spherical triangle on the ground: its sides like great circles (see GreatCircleComponent), a label with the angle at each corner and one with the spherical excess in the middle
 *
 * @author deprojected
 * @since 19.12.2026
 */
function TriangleComponent(props: ITriangleProps) {

    const { triangle, labelSymbols, labelShown, labelLength, restShown, stencilRef, routeSymbol, degS, reliefHeight, onSelect } = props;
    const { id, corners, visible } = triangle;
    const selectHandlers = useMemo(() => SceneSelectUtil.toHandlers(onSelect), [onSelect]);
    const dash = routeSymbol.dashed ? { dashed: true, dashScale: 100, dashSize: 1 } : {};
    const stencil = LineStencilUtil.toProps(stencilRef);

    const rasterData = useElevationRaster();

    const { sides, rests } = useMemo(() => {
        const paths = corners.map((corner, index) => GreatCircleUtil.toPath(corner, corners[(index + 1) % 3]));
        const toPoints = (run: TLonLat[]) => GreatCircleUtil.toScenePoints(run, degS, rasterData, reliefHeight);
        return {
            sides: paths.flatMap(path => path.arc.map(toPoints)),
            rests: restShown ? paths.flatMap(path => path.rest.map(toPoints)) : [],
        };
    }, [corners, restShown, degS, rasterData, reliefHeight]);

    const labels = useMemo<IGroundLabel[]>(() => {
        const { angles } = TriangleUtil.toMeasures(corners);
        return corners.map((corner, index) => ({
            id: `${id}-${index}`,
            text: [corner.text.trim(), `${angles[index].toFixed(1)}°`].filter(text => text.length > 0).join(' · '),
            lon: corner.lon,
            lat: corner.lat,
            visible: visible && labelShown,
        }));
    }, [id, corners, visible, labelShown]);

    const centerLabel = useMemo<IGroundLabel>(() => {
        const [lon, lat] = TriangleUtil.toCenter(corners);
        return { id: `${id}-excess`, text: `excess ${TriangleUtil.formatExcess(TriangleUtil.toMeasures(corners).excess)}`, lon, lat, visible: visible && labelShown };
    }, [id, corners, visible, labelShown]);
    // no dot, it would look like a fourth place
    const centerSymbols = useMemo<ILabelSymbols>(() => ({ ...labelSymbols, leader: { ...labelSymbols.leader, dotSize: 0 } }), [labelSymbols]);

    return (
        <group frustumCulled={false}>
            <group visible={visible}>
                {sides.map((points, index) => (
                    <Line key={`side-${index}`} points={points} color={routeSymbol.color} opacity={routeSymbol.opacity} transparent={true} lineWidth={routeSymbol.width} {...dash} renderOrder={GreatCircleUtil.LINE_RENDER_ORDER} {...stencil} {...selectHandlers} />
                ))}
                {rests.map((points, index) => (
                    <Line key={`rest-${index}`} points={points} color={routeSymbol.color} opacity={routeSymbol.opacity} transparent={true} lineWidth={Math.max(0.5, routeSymbol.width * GreatCircleUtil.REST_WIDTH_SHARE)} {...dash} renderOrder={GreatCircleUtil.LINE_RENDER_ORDER} {...stencil} {...selectHandlers} />
                ))}
            </group>
            {labels.map(label => <GroundLabelComponent key={label.id} label={label} symbols={labelSymbols} length={labelLength} degS={degS} reliefHeight={reliefHeight} onSelect={onSelect} />)}
            <GroundLabelComponent label={centerLabel} symbols={centerSymbols} length={labelLength} degS={degS} reliefHeight={reliefHeight} onSelect={onSelect} />
        </group>
    );

}

export default TriangleComponent;

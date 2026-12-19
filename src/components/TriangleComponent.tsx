import { Line } from "@react-three/drei";
import { useMemo } from "react";
import { GreatCircleUtil, TLonLat } from "../utils/GreatCircleUtil";
import { LineStencilUtil } from "../utils/LineStencilUtil";
import { SceneSelectUtil } from "../utils/SceneSelectUtil";
import { TriangleUtil } from "../utils/TriangleUtil";
import { useElevationRaster } from "../utils/useElevationRaster";
import GroundLabelComponent from "./GroundLabelComponent";
import { IGreatCircleEnd } from "./types/IGreatCircle";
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
     * the labels of the places at the corners shown (while the item is)
     */
    labelShown: boolean;
    /**
     * per corner, false where another triangle labels the same place already (see TriangleUtil.toLabelled)
     */
    labelled: boolean[];
    /**
     * the angles, each with an arc, and the excess in the middle shown (while the item is)
     */
    angleShown: boolean;
    /**
     * font size of the angles and the excess in output pixels, otherwise they look like the labels
     */
    angleSize: number;
    /**
     * place in the list of triangles, the size of the arcs varies with it, so they stay apart where triangles overlap
     */
    index: number;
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
 * width of the arcs at the angles, as a share of that of the sides
 */
const ARC_WIDTH_SHARE = 0.5;

/**
 * a spherical triangle on the ground: its sides like great circles (see GreatCircleComponent), a label at each corner, an arc with the angle inside of it, and the spherical excess in the middle
 *
 * @author deprojected
 * @since 19.12.2026
 */
function TriangleComponent(props: ITriangleProps) {

    const { triangle, labelSymbols, labelShown, labelLength, labelled, angleShown, angleSize, restShown, index, stencilRef, routeSymbol, degS, reliefHeight, onSelect } = props;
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

    // the places, labelled like those of great circles
    const labels = useMemo<IGroundLabel[]>(() => corners.map((corner, i) => ({
        id: `${id}-${i}`,
        text: corner.text,
        lon: corner.lon,
        lat: corner.lat,
        visible: visible && labelShown && labelled[i],
    })), [id, corners, visible, labelShown, labelled]);

    // the numbers: the angles at their arcs, the excess in the middle
    const marks = useMemo(() => TriangleUtil.toAngleMarks(corners, index), [corners, index]);
    const arcs = useMemo(() => angleShown ? marks.flatMap(mark => mark.arc.map(run => GreatCircleUtil.toScenePoints(run, degS, rasterData, reliefHeight))) : [], [marks, angleShown, degS, rasterData, reliefHeight]);
    const numbers = useMemo<{ label: IGroundLabel, clearOf: IGreatCircleEnd, beyond: boolean }[]>(() => {
        const { angles, excess } = TriangleUtil.toMeasures(corners);
        const toNumber = (key: string, text: string, [lon, lat]: TLonLat, clearOf: IGreatCircleEnd, beyond: boolean) => ({ label: { id: `${id}-${key}`, text, lon, lat, visible: visible && angleShown }, clearOf, beyond });
        return [
            ...corners.map((corner, i) => toNumber(`angle-${i}`, `${angles[i].toFixed(1)}°`, marks[i].middle, corner, true)),
            toNumber('excess', `excess ${TriangleUtil.formatExcess(excess)}`, TriangleUtil.toCenter(corners), TriangleUtil.toCornerNearCenter(corners), false),
        ];
    }, [id, corners, marks, visible, angleShown]);
    const numberSymbols = useMemo<ILabelSymbols>(() => ({ ...labelSymbols, text: { ...labelSymbols.text, size: angleSize } }), [labelSymbols, angleSize]);

    return (
        <group frustumCulled={false}>
            <group visible={visible}>
                {sides.map((points, index) => (
                    <Line key={`side-${index}`} points={points} color={routeSymbol.color} opacity={routeSymbol.opacity} transparent={true} lineWidth={routeSymbol.width} {...dash} renderOrder={GreatCircleUtil.LINE_RENDER_ORDER} {...stencil} {...selectHandlers} />
                ))}
                {arcs.map((points, i) => (
                    <Line key={`arc-${i}`} points={points} color={routeSymbol.color} opacity={routeSymbol.opacity} transparent={true} lineWidth={Math.max(1, routeSymbol.width * ARC_WIDTH_SHARE)} renderOrder={GreatCircleUtil.LINE_RENDER_ORDER} {...stencil} {...selectHandlers} />
                ))}
                {rests.map((points, index) => (
                    <Line key={`rest-${index}`} points={points} color={routeSymbol.color} opacity={routeSymbol.opacity} transparent={true} lineWidth={Math.max(0.5, routeSymbol.width * GreatCircleUtil.REST_WIDTH_SHARE)} {...dash} renderOrder={GreatCircleUtil.LINE_RENDER_ORDER} {...stencil} {...selectHandlers} />
                ))}
            </group>
            {labels.map(label => <GroundLabelComponent key={label.id} label={label} symbols={labelSymbols} length={labelLength} degS={degS} reliefHeight={reliefHeight} onSelect={onSelect} />)}
            {numbers.map(({ label, clearOf, beyond }) => <GroundLabelComponent key={label.id} label={label} clearOf={clearOf} beyond={beyond} centered={true} symbols={numberSymbols} length={0} degS={degS} reliefHeight={reliefHeight} onSelect={onSelect} />)}
        </group>
    );

}

export default TriangleComponent;

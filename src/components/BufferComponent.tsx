import { Line } from "@react-three/drei";
import { useMemo } from "react";
import { BufferLabelUtil } from "../utils/BufferLabelUtil";
import { BufferUtil } from "../utils/BufferUtil";
import { GreatCircleUtil } from "../utils/GreatCircleUtil";
import { IPlacedName } from "../utils/GroundNameUtil";
import { LineGapUtil } from "../utils/LineGapUtil";
import { LineStencilUtil } from "../utils/LineStencilUtil";
import { SceneSelectUtil } from "../utils/SceneSelectUtil";
import { useElevationRaster } from "../utils/useElevationRaster";
import GroundLabelComponent from "./GroundLabelComponent";
import { IBuffer } from "./types/IBuffer";
import { TGeoJsonLayerGeometry } from "./types/IGeoJsonLayer";
import { IGroundLabel } from "./types/IGroundLabel";
import { ILabelSymbols } from "./types/ILabelSymbol";
import { IRouteSymbol } from "./types/IRouteSymbol";

interface IBufferLookProps {
    /**
     * stencil value of the lines, so they are blended once per pixel (see LineStencilUtil)
     */
    stencilRef: number;
    routeSymbol: IRouteSymbol;
    /**
     * the radii of all buffers on the ground (see BufferLabelUtil), the rings leave gaps for them
     */
    radiusNames?: IPlacedName[];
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

export interface IBufferProps extends IBufferLookProps {
    buffer: IBuffer;
    /**
     * the symbols of the label with the name, resolved (see LabelSymbolUtil.resolve)
     */
    labelSymbols: ILabelSymbols;
    labelShown: boolean;
    /**
     * length of the leader line in output pixels, seen from the side (it points away from the surface)
     */
    labelLength: number;
}

/**
 * the outline at one radius, a component of its own, so the others are not worked out again when a radius changes (it can take a second around a large country)
 */
function BufferRing(props: IBufferLookProps & { source: TGeoJsonLayerGeometry, radiusKm: number }) {

    const { source, radiusKm, stencilRef, routeSymbol, radiusNames, degS, reliefHeight, onSelect } = props;
    const selectHandlers = useMemo(() => SceneSelectUtil.toHandlers(onSelect), [onSelect]);
    const dash = routeSymbol.dashed ? { dashed: true, dashScale: 100, dashSize: 1 } : {};
    const rasterData = useElevationRaster();

    const rings = useMemo(() => BufferUtil.toOutline(source, radiusKm).flatMap(ring => LineGapUtil.cutPath(ring, radiusNames)), [source, radiusKm, radiusNames]);
    const lines = useMemo(() => rings.map(ring => GreatCircleUtil.toScenePoints(ring, degS, rasterData, reliefHeight)), [rings, degS, rasterData, reliefHeight]);

    return lines.map((points, index) => (
        <Line key={index} points={points} color={routeSymbol.color} opacity={routeSymbol.opacity} transparent={true} lineWidth={routeSymbol.width} {...dash} renderOrder={GreatCircleUtil.LINE_RENDER_ORDER} {...LineStencilUtil.toProps(stencilRef)} {...selectHandlers} />
    ));

}

/**
 * a geodetic buffer on the ground: the outline of everything within its radii of its source (see BufferUtil), following the terrain, on the water like a great circle, and a label with its name on the source
 *
 * @author deprojected
 * @since 27.12.2026
 */
function BufferComponent(props: IBufferProps) {

    const { buffer, labelSymbols, labelShown, labelLength, ...look } = props;
    const { id, name, source } = buffer;

    const label = useMemo<IGroundLabel | undefined>(() => {
        if (!labelShown || name.trim() === '') {
            return undefined;
        }
        const [lon, lat] = BufferLabelUtil.toNameAnchor(source);
        return { id, text: name, lon, lat, visible: true };
    }, [id, name, source, labelShown]);

    return (
        <group frustumCulled={false}>
            {buffer.radiiKm.map(radiusKm => <BufferRing key={radiusKm} source={buffer.source} radiusKm={radiusKm} {...look} />)}
            {label ? <GroundLabelComponent label={label} symbols={labelSymbols} length={labelLength} degS={look.degS} reliefHeight={look.reliefHeight} onSelect={look.onSelect} /> : null}
        </group>
    );

}

export default BufferComponent;

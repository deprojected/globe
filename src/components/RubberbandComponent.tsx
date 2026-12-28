import { useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";
import { BufferUtil } from "../utils/BufferUtil";
import { GreatCircleUtil, TLonLat } from "../utils/GreatCircleUtil";
import { LineStencilUtil } from "../utils/LineStencilUtil";
import { PointTextureUtil } from "../utils/PointTextureUtil";
import { IRubberband } from "../utils/RubberbandUtil";
import { useElevationRaster } from "../utils/useElevationRaster";
import { IRouteSymbol } from "./types/IRouteSymbol";

/**
 * width of the rubberband as a share of the line's, thinner so it reads as a preview and hides less of the place under the mouse
 */
const WIDTH_SHARE = 0.5;
/**
 * diameter of the dots of the vertices, in pixels
 */
const DOT_SIZE = 9;

export interface IRubberbandProps {
    rubberband: IRubberband;
    /**
     * the symbol of the line that is being placed, the rubberband takes its color and opacity, and a share of its width
     */
    routeSymbol: IRouteSymbol;
    degS: number;
    /**
     * share of the terrain's relief, see GeoUtil.toTerrainHeight
     */
    reliefHeight: number;
}

/**
 * the lines to the mouse while a great circle, a triangle or a buffer is placed or a line or polygon is drawn (see RubberbandUtil), where the lines placed would run, always dashed
 * one object whose geometry is replaced and disposed as the mouse moves (drei's lines leave the geometries they replace to the garbage collector)
 *
 * @author deprojected
 * @since 25.12.2026
 */
function RubberbandComponent(props: IRubberbandProps) {

    const { rubberband, routeSymbol, degS, reliefHeight } = props;
    const { color, opacity, width } = routeSymbol;

    const { invalidate } = useThree();
    const rasterData = useElevationRaster();

    const [line] = useState(() => {
        const object = new LineSegments2(new LineSegmentsGeometry(), new LineMaterial({
            transparent: true,
            dashed: true,
            dashScale: 100,
            ...LineStencilUtil.toProps(LineStencilUtil.RUBBERBAND_REF),
        }));
        object.frustumCulled = false;
        object.renderOrder = GreatCircleUtil.LINE_RENDER_ORDER;
        return object;
    });

    const positions = useMemo(() => {
        const values: number[] = [];
        const addRun = (run: TLonLat[]) => {
            const points = GreatCircleUtil.toScenePoints(run, degS, rasterData, reliefHeight);
            for (let i = 1; i < points.length; i++) {
                values.push(points[i - 1].x, points[i - 1].y, points[i - 1].z, points[i].x, points[i].y, points[i].z);
            }
        };
        rubberband.lines.forEach(([a, b]) => GreatCircleUtil.toPath(a, b).arc.forEach(addRun));
        rubberband.rings?.forEach(ring => addRun(BufferUtil.toDense(ring)));
        return new Float32Array(values);
    }, [rubberband, degS, rasterData, reliefHeight]);

    const { dots } = rubberband;
    const dotPositions = useMemo(
        () => dots ? new Float32Array(GreatCircleUtil.toScenePoints(dots, degS, rasterData, reliefHeight).flatMap(p => [p.x, p.y, p.z])) : undefined,
        [dots, degS, rasterData, reliefHeight]
    );

    // before the frame is drawn, so the line does not lag behind the mouse
    useLayoutEffect(() => {
        // nothing but the first vertex yet, an empty geometry has no bounds
        line.visible = positions.length > 0;
        if (positions.length === 0) {
            invalidate();
            return;
        }
        const geometry = new LineSegmentsGeometry();
        geometry.setPositions(positions);
        line.geometry = geometry;
        line.computeLineDistances();
        invalidate();
        return () => geometry.dispose();
    }, [line, positions, invalidate]);

    useLayoutEffect(() => {
        line.material.color.set(color);
        line.material.opacity = opacity;
        line.material.linewidth = width * WIDTH_SHARE;
        invalidate();
    }, [line, color, opacity, width, invalidate]);

    useEffect(() => () => line.material.dispose(), [line]);

    return (
        <>
            <primitive object={line} />
            {dotPositions ? (
                <points frustumCulled={false} renderOrder={GreatCircleUtil.LINE_RENDER_ORDER}>
                    {/* a new buffer for other places, its size can not change */}
                    <bufferGeometry key={dotPositions.length}>
                        <bufferAttribute key={`${degS}|${reliefHeight}|${!!rasterData}|${dots?.join()}`} attach="attributes-position" args={[dotPositions, 3]} />
                    </bufferGeometry>
                    <pointsMaterial map={PointTextureUtil.get()} color={color} size={DOT_SIZE} sizeAttenuation={false} transparent={true} depthWrite={false} alphaTest={0.05} />
                </points>
            ) : null}
        </>
    );

}

export default RubberbandComponent;

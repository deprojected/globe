import { useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";
import { BufferUtil } from "../utils/BufferUtil";
import { GreatCircleUtil, TLonLat } from "../utils/GreatCircleUtil";
import { LineStencilUtil } from "../utils/LineStencilUtil";
import { IRubberband } from "../utils/RubberbandUtil";
import { useElevationRaster } from "../utils/useElevationRaster";
import { IRouteSymbol } from "./types/IRouteSymbol";

/**
 * width of the rubberband as a share of the line's, thinner so it reads as a preview and hides less of the place under the mouse
 */
const WIDTH_SHARE = 0.5;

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
 * the lines to the mouse while a great circle, a triangle or a buffer is placed (see RubberbandUtil), where the lines placed would run, always dashed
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

    // before the frame is drawn, so the line does not lag behind the mouse
    useLayoutEffect(() => {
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

    return <primitive object={line} />;

}

export default RubberbandComponent;

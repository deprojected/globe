import { invalidate, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useState } from "react";
import { InterleavedBufferAttribute, NotEqualStencilFunc, ReplaceStencilOp } from "three";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";
import { DayNightColorUtil } from "../utils/DayNightColorUtil";
import { GeoUtil } from "../utils/GeoUtil";
import { IGraticuleProps } from "./types/IGraticuleProps";

/**
 * angular length of one line segment in degrees, small enough for the parallels and meridians to look like clean curves
 */
const STEP_DEG = 0.5;

/**
 * brightness of the default night color relative to the day color
 */
const DEFAULT_NIGHT_FACTOR = 0.10;

/**
 * stencil value marking pixels already covered by a graticule line, so every pixel is blended exactly once per frame (requires stencil: true on the canvas)
 * different from the values used by the TerminatorComponent (1) and the GeoJsonComponent (2)
 */
const STENCIL_REF = 3;

/**
 * merged line data, every two consecutive vertices form one segment
 */
interface ISegmentData {
    /**
     * xyz scene position per vertex
     */
    positions: Float32Array;
    /**
     * xyz unit vector of the geographic location per vertex, used for the day / night test
     */
    geoVectors: Float32Array;
    /**
     * brightness per vertex, 1 for the primary grid, secondaryFactor for the secondary grid
     */
    weights: Float32Array;
    /**
     * rgb color per vertex, written in place when the instant changes
     */
    colors: Float32Array;
}

/**
 * true if value is a whole multiple of incr (within floating point tolerance)
 */
const isMultiple = (value: number, incr: number): boolean => {
    const ratio = value / incr;
    return Math.abs(ratio - Math.round(ratio)) < 1e-6;
}

/**
 * functional react component rendering a primary and a secondary graticule as a single line object, colored by day and night
 * the lines do not follow the terrain, they are placed at a fixed height (offH) to keep a clean circular shape
 *
 * @author deprojected
 * @since 26.08.2023
 */
function GraticuleComponent(props: IGraticuleProps) {

    const { instant, degS, offH, opacity, color, nightColor } = props;
    const gridIncrPrimary = props.gridIncrPrimary ?? 15;
    const gridIncrSecondary = props.gridIncrSecondary ?? 5;
    const secondaryFactor = props.secondaryFactor ?? 0.5;

    const size = useThree(state => state.size);

    const [segmentData, setSegmentData] = useState<ISegmentData>();

    // a single object for both grids, built once, geometry is swapped when the data is rebuilt
    const lineMaterial = useMemo(() => new LineMaterial({
        color: 0xffffff,
        vertexColors: true,
        linewidth: 1.0,
        stencilWrite: true,
        stencilRef: STENCIL_REF,
        stencilFunc: NotEqualStencilFunc,
        stencilZPass: ReplaceStencilOp
    }), []);
    const lineSegments = useMemo(() => {
        const _lineSegments = new LineSegments2(new LineSegmentsGeometry(), lineMaterial);
        _lineSegments.frustumCulled = false;
        // after the transparent globe meshes, clouds (4) included, so the grid stays on top
        _lineSegments.renderOrder = 5;
        return _lineSegments;
    }, [lineMaterial]);

    /**
     * build both grids into one set of segments
     * every line is drawn once, at primary brightness where it belongs to the primary grid, at secondary brightness elsewhere
     * as in the previous version, meridians end gridIncr short of the poles (75° primary, 85° secondary)
     */
    const buildSegmentData = (): ISegmentData => {

        const sphereCapGeo = GeoUtil.toSphereCapGeo(degS, offH);

        const maxLatP = 90 - gridIncrPrimary;
        const maxLatS = 90 - gridIncrSecondary;

        const positions: number[] = [];
        const geoVectors: number[] = [];
        const weights: number[] = [];

        // real lon/lat, placed at mesh longitude lon - 180 (same convention as the GeoJsonComponent)
        const addVertex = (degLon: number, degLat: number, weight: number) => {
            const position = GeoUtil.degToSphereCapPos(degLon - 180, degLat, sphereCapGeo);
            const geoVector = DayNightColorUtil.toUnitVector(degLon, degLat);
            positions.push(position.x, position.y, position.z);
            geoVectors.push(geoVector.x, geoVector.y, geoVector.z);
            weights.push(weight);
        };
        const addSegment = (degLonA: number, degLatA: number, degLonB: number, degLatB: number, weight: number) => {
            addVertex(degLonA, degLatA, weight);
            addVertex(degLonB, degLatB, weight);
        };

        // meridians, every secondary longitude, primary where the longitude is a primary multiple and within the primary latitude range
        const lonCount = Math.round(360 / gridIncrSecondary);
        const latStepCount = Math.round(2 * maxLatS / STEP_DEG);
        for (let lonIndex = 0; lonIndex < lonCount; lonIndex++) {
            const degLon = -180 + lonIndex * gridIncrSecondary;
            const isPrimaryLon = isMultiple(degLon, gridIncrPrimary);
            for (let stepIndex = 0; stepIndex < latStepCount; stepIndex++) {
                const degLatA = -maxLatS + stepIndex * STEP_DEG;
                const degLatB = -maxLatS + (stepIndex + 1) * STEP_DEG;
                const isPrimary = isPrimaryLon && Math.max(Math.abs(degLatA), Math.abs(degLatB)) <= maxLatP + 1e-6;
                addSegment(degLon, degLatA, degLon, degLatB, isPrimary ? 1 : secondaryFactor);
            }
        }

        // parallels, every secondary latitude, closed circles
        const latCount = Math.round(2 * maxLatS / gridIncrSecondary);
        const lonStepCount = Math.round(360 / STEP_DEG);
        for (let latIndex = 0; latIndex <= latCount; latIndex++) {
            const degLat = -maxLatS + latIndex * gridIncrSecondary;
            const isPrimary = isMultiple(degLat, gridIncrPrimary) && Math.abs(degLat) <= maxLatP + 1e-6;
            for (let stepIndex = 0; stepIndex < lonStepCount; stepIndex++) {
                const degLonA = -180 + stepIndex * STEP_DEG;
                const degLonB = -180 + (stepIndex + 1) * STEP_DEG;
                addSegment(degLonA, degLat, degLonB, degLat, isPrimary ? 1 : secondaryFactor);
            }
        }

        return {
            positions: new Float32Array(positions),
            geoVectors: new Float32Array(geoVectors),
            weights: new Float32Array(weights),
            colors: new Float32Array(positions.length)
        };

    }

    /**
     * write day / night colors into the color buffer of the current geometry
     */
    const recolor = () => {

        if (!segmentData) {
            return;
        }

        DayNightColorUtil.applyColors(instant, segmentData.geoVectors, segmentData.colors, color ?? 0xffffff, nightColor, DEFAULT_NIGHT_FACTOR, segmentData.weights);

        // setColors keeps the given Float32Array, so the instance color buffer only needs to be flagged for upload
        const instanceColorStart = lineSegments.geometry.getAttribute('instanceColorStart') as InterleavedBufferAttribute;
        if (instanceColorStart) {
            instanceColorStart.data.needsUpdate = true;
        }

        invalidate();

    }

    // rebuild the lines when the placement or the grid layout changes (runs on mount as well)
    useEffect(() => {

        console.debug('⚙ building graticule component (degS, offH, gridIncrPrimary, gridIncrSecondary)', degS, offH, gridIncrPrimary, gridIncrSecondary);

        setSegmentData(buildSegmentData());

        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [degS, offH, gridIncrPrimary, gridIncrSecondary, secondaryFactor]);

    // swap in a new geometry when the data has been rebuilt
    useEffect(() => {

        if (!segmentData) {
            return;
        }

        const geometry = new LineSegmentsGeometry();
        geometry.setPositions(segmentData.positions);
        geometry.setColors(segmentData.colors);

        const prevGeometry = lineSegments.geometry;
        lineSegments.geometry = geometry;
        prevGeometry.dispose();

        recolor();

        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [segmentData]);

    // update the colors only, when time or colors change
    useEffect(() => {

        recolor();

        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [instant, color, nightColor]);

    // material properties
    useEffect(() => {

        lineMaterial.opacity = opacity;
        lineMaterial.transparent = opacity < 1;
        lineMaterial.resolution.set(size.width, size.height);
        lineMaterial.needsUpdate = true;
        invalidate();

    }, [opacity, size, lineMaterial]);

    // dispose on unmount
    useEffect(() => {
        return () => {
            lineSegments.geometry.dispose();
            lineMaterial.dispose();
        };
    }, [lineSegments, lineMaterial]);

    return (
        <primitive object={lineSegments} />
    );

}

export default GraticuleComponent;

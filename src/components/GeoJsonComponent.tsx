import { invalidate, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useState } from "react";
import { InterleavedBufferAttribute, NotEqualStencilFunc, ReplaceStencilOp, Vector3 } from "three";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";
import { IRasterData } from "../raster/IRasterData";
import { RasterUtil } from "../raster/RasterUtil";
import { DayNightColorUtil } from "../utils/DayNightColorUtil";
import { GeoUtil } from "../utils/GeoUtil";
import { JsonLoader } from "../utils/JsonLoader";
import { IGeoJsonProps } from "./types/IGeoJsonProps";
import { AssetUtil } from "../utils/AssetUtil";

/**
 * brightness of the default night color relative to the day color
 */
const DEFAULT_NIGHT_FACTOR = 0.10;

/**
 * stencil value marking pixels already covered by a line of this component
 * neighbouring segments overlap on screen at their joints (and short segments overlap entirely), so a transparent pixel would be blended several times and the lines look unevenly bright
 * with the stencil test every pixel is blended exactly once per frame (requires stencil: true on the canvas)
 * different from the value used by the TerminatorComponent, so the two do not block each other
 */
const STENCIL_REF = 2;

/**
 * dimming by water depth (waterDim), the brightness kept is WATER_DIM_MIN + (1 - WATER_DIM_MIN) * exp(-depth / WATER_DIM_DEPTH)
 * the depth is in scene units of the (exaggerated) terrain, the deep ocean floor is about 0.0195 below sea level, one raster step about 0.00014
 * WATER_DIM_DEPTH: depth where the dimmable part has dropped to about a third (about 30 raster steps, past the continental shelves)
 * WATER_DIM_MIN: brightness kept in the deep ocean, the cables stay visible there
 */
const WATER_DIM_DEPTH = 0.004;
const WATER_DIM_MIN = 0.10;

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
     * rgb color per vertex, written in place when the instant changes
     */
    colors: Float32Array;
    /**
     * brightness factor per vertex (water depth dimming), undefined when not dimmed
     */
    weights?: Float32Array;
}

/**
 * functional react component rendering the lines of a geojson file on the terrain, colored by day and night
 * lines in the sea lie on the seafloor, with waterDim they are dimmed by the depth of the water above them
 *
 * @author deprojected
 * @since 26.08.2023
 */
function GeoJsonComponent(props: IGeoJsonProps) {

    const { url, instant, opacity, degS, offH, color, nightColor, waterDim, lineWidth } = props;

    const size = useThree(state => state.size);

    const [segmentData, setSegmentData] = useState<ISegmentData>();

    // a single object for all lines, built once, geometry is swapped when the data is rebuilt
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
        // draw after the globe's land (1) and night (2) meshes, which are transparent too
        // otherwise semi-transparent lines blend with the empty background first and the globe then fails the depth test behind them, leaving the lines dark
        // before clouds (4) and graticule (5), so those still render over the lines
        _lineSegments.renderOrder = 3;
        return _lineSegments;
    }, [lineMaterial]);

    /**
     * raster value at a vertex of the globe's land mesh, sampled the way the GPU samples the displacement map (texel centers, linear filtering, clamp to edge)
     * @param degLonM longitude in mesh space (0..360, which is real longitude + 180)
     * @param degLat latitude
     */
    const toVertexValue = (degLonM: number, degLat: number, rasterData: IRasterData): number => {
        const x = degLonM / 360 * rasterData.width - 0.5;
        const y = (90 - degLat) / 180 * rasterData.height - 0.5;
        return RasterUtil.getRasterValue(
            rasterData,
            Math.min(Math.max(x, 0), rasterData.width - 1),
            Math.min(Math.max(y, 0), rasterData.height - 1)
        );
    }

    /**
     * raster value of the rendered globe surface at the given lon/lat
     * the globe only reads the displacement map at its mesh vertices and is flat in between, so this interpolates within the same triangle the globe renders at that location (see SphereCapComponent for the triangle layout)
     */
    const toSurfaceValue = (degLon: number, degLat: number, rasterData: IRasterData): number => {

        const degLonIncr = 360 / GeoUtil.TERRAIN_SEGMENTS_LON;
        const degLatIncr = 180 / GeoUtil.TERRAIN_SEGMENTS_LAT;

        const degLonM = (((degLon + 180) % 360) + 360) % 360;
        const col = Math.min(Math.floor(degLonM / degLonIncr), GeoUtil.TERRAIN_SEGMENTS_LON - 1);
        const row = Math.min(Math.max(Math.floor((90 - degLat) / degLatIncr), 0), GeoUtil.TERRAIN_SEGMENTS_LAT - 1);

        // cell corners (A = west / north, B = east / south)
        const lonA = col * degLonIncr;
        const lonB = lonA + degLonIncr;
        const latA = 90 - row * degLatIncr;
        const latB = latA - degLatIncr;

        // fractional position inside the cell
        const fx = (degLonM - lonA) / degLonIncr;
        const fy = (latA - degLat) / degLatIncr;

        // the cell is split along the diagonal from (lonA, latA) to (lonB, latB)
        const vAA = toVertexValue(lonA, latA, rasterData);
        const vBB = toVertexValue(lonB, latB, rasterData);
        if (fx >= fy) {
            const vBA = toVertexValue(lonB, latA, rasterData);
            return vAA + (vBA - vAA) * fx + (vBB - vBA) * fy;
        } else {
            const vAB = toVertexValue(lonA, latB, rasterData);
            return vAA + (vAB - vAA) * fy + (vBB - vAB) * fx;
        }

    }

    /**
     * brightness kept at a raster value, 1 above sea level, less the deeper the water (see WATER_DIM_DEPTH)
     */
    const toWaterDimWeight = (rasterValue: number): number => {
        const depth = Math.max(0, GeoUtil.TERRAIN_SEA_LEVEL_VALUE - rasterValue) * GeoUtil.TERRAIN_DISPLACEMENT_SCALE;
        return WATER_DIM_MIN + (1 - WATER_DIM_MIN) * Math.exp(-depth / WATER_DIM_DEPTH);
    }

    /**
     * position on the sphere cap for the given raster value at the given lon/lat (the terrain height at that location)
     */
    const toTerrainPoint = (degLon: number, degLat: number, rasterValue: number): Vector3 => {
        const sphereCapGeo = GeoUtil.toSphereCapGeo(degS, offH + rasterValue * GeoUtil.TERRAIN_DISPLACEMENT_SCALE); // same scale as the globe's displacement
        return GeoUtil.degToSphereCapPos(degLon - 180, degLat, sphereCapGeo);
    }

    /**
     * unit vector for the given lon/lat, used for great circle interpolation and the day / night test
     */
    const toUnitVector = (coordinate: [number, number]): Vector3 => DayNightColorUtil.toUnitVector(coordinate[0], coordinate[1]);

    /**
     * unit vectors for a continuous line
     * every source coordinate is kept, longer edges are subdivided along the great circle at roughly raster resolution, so the line follows the terrain between coordinates as well
     */
    const toLineVectors = (coordinates: [number, number][], rasterData: IRasterData): Vector3[] => {

        // angular size of one raster pixel
        const radStep = 2 * Math.PI / rasterData.width;

        const _lineVectors: Vector3[] = [toUnitVector(coordinates[0])];

        for (let coordIndex = 1; coordIndex < coordinates.length; coordIndex++) {

            const vPrev = _lineVectors[_lineVectors.length - 1];
            const vCurr = toUnitVector(coordinates[coordIndex]);
            const radPrevCurr = vPrev.angleTo(vCurr);

            // intermediate points along the great circle (none if the edge is shorter than one raster pixel)
            const segmentCount = Math.ceil(radPrevCurr / radStep);
            if (segmentCount > 1) {
                const axis = vPrev.clone().cross(vCurr).normalize();
                const radDelta = radPrevCurr / segmentCount;
                for (let i = 1; i < segmentCount; i++) {
                    _lineVectors.push(vPrev.clone().applyAxisAngle(axis, radDelta * i));
                }
            }

            _lineVectors.push(vCurr);

        }
        return _lineVectors;

    }

    /**
     * load the geojson, build all lines on the terrain and merge them into one set of segments
     */
    const buildSegmentData = async (): Promise<ISegmentData> => {

        // loaded in parallel, so both downloads show in the load progress from the start
        const [geojson, rasterData] = await Promise.all([
            new JsonLoader().load(url),
            RasterUtil.getRasterData(AssetUtil.url('images/elev_merge.jpg')),
        ]);

        const positions: number[] = [];
        const geoVectors: number[] = [];
        const weights: number[] = [];
        const unhandledTypes = new Set<string>();

        // one polyline per coordinate sequence (LineString, or a single ring of a Polygon), added as segments (start, end, start, end, ...)
        // separate lines stay unconnected, because each segment only joins its own two points
        const addLine = (coordinates: [number, number][]) => {

            if (!coordinates || coordinates.length < 2) {
                return;
            }

            const lineVectors = toLineVectors(coordinates, rasterData);
            const lineLonLats = lineVectors.map(v => [Math.atan2(v.z, v.x) * GeoUtil.RAD_TO_GRAD, Math.asin(v.y) * GeoUtil.RAD_TO_GRAD]);
            const lineValues = lineLonLats.map(([degLon, degLat]) => toSurfaceValue(degLon, degLat, rasterData));
            const linePoints = lineLonLats.map(([degLon, degLat], i) => toTerrainPoint(degLon, degLat, lineValues[i]));

            for (let i = 1; i < linePoints.length; i++) {
                for (const j of [i - 1, i]) {
                    positions.push(linePoints[j].x, linePoints[j].y, linePoints[j].z);
                    geoVectors.push(lineVectors[j].x, lineVectors[j].y, lineVectors[j].z);
                    weights.push(toWaterDimWeight(lineValues[j]));
                }
            }

        };

        for (const feature of geojson.features) {

            const geometry = feature.geometry;
            if (!geometry) {
                continue;
            }

            switch (geometry.type) {
                case 'LineString':
                    addLine(geometry.coordinates);
                    break;
                case 'MultiLineString':
                case 'Polygon':
                    geometry.coordinates.forEach(addLine);
                    break;
                case 'MultiPolygon':
                    geometry.coordinates.forEach((polygon: [number, number][][]) => polygon.forEach(addLine));
                    break;
                default:
                    unhandledTypes.add(geometry.type);
            }

        }

        if (unhandledTypes.size > 0) {
            console.warn('GeoJsonComponent: unhandled geometry types', url, Array.from(unhandledTypes));
        }

        return {
            positions: new Float32Array(positions),
            geoVectors: new Float32Array(geoVectors),
            colors: new Float32Array(positions.length),
            weights: waterDim ? new Float32Array(weights) : undefined
        };

    }

    /**
     * write day / night colors into the color buffer of the current geometry (see DayNightColorUtil)
     */
    const recolor = () => {

        if (!segmentData) {
            return;
        }

        DayNightColorUtil.applyColors(instant, segmentData.geoVectors, segmentData.colors, color ?? 0x3344ff, nightColor, DEFAULT_NIGHT_FACTOR, segmentData.weights);

        // setColors keeps the given Float32Array, so the instance color buffer only needs to be flagged for upload
        const instanceColorStart = lineSegments.geometry.getAttribute('instanceColorStart') as InterleavedBufferAttribute;
        if (instanceColorStart) {
            instanceColorStart.data.needsUpdate = true;
        }

        invalidate();

    }

    // rebuild the lines when the source or the terrain placement changes
    useEffect(() => {

        console.debug('⚙ building geojson component (url, degS, offH, waterDim)', url, degS, offH, waterDim);

        let cancelled = false;
        buildSegmentData().then(_segmentData => {
            if (!cancelled) {
                setSegmentData(_segmentData);
            }
        }).catch(error => {
            // a failed download is already listed by the loading indicator
            console.error(`failed to build ${url}`, error);
        });

        return () => {
            cancelled = true;
        };

        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [url, degS, offH, waterDim]);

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

        lineMaterial.linewidth = lineWidth ?? 1.0;
        lineMaterial.opacity = opacity;
        lineMaterial.transparent = opacity < 1;
        lineMaterial.resolution.set(size.width, size.height);
        lineMaterial.needsUpdate = true;
        invalidate();

    }, [opacity, lineWidth, size, lineMaterial]);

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

export default GeoJsonComponent

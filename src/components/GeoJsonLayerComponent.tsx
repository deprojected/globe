import { invalidate, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useState } from "react";
import { BufferAttribute, BufferGeometry, CanvasTexture, Color, InterleavedBufferAttribute, NotEqualStencilFunc, Points, PointsMaterial, ReplaceStencilOp, Texture, Vector3 } from "three";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";
import { RasterUtil } from "../raster/RasterUtil";
import { AssetUtil } from "../utils/AssetUtil";
import { DayNightColorUtil } from "../utils/DayNightColorUtil";
import { GeoJsonLayerGeometryUtil, IGeoJsonLayerGeometry, IGeoJsonVertexData } from "../utils/GeoJsonLayerGeometryUtil";
import { GeoJsonLayerUtil } from "../utils/GeoJsonLayerUtil";
import { GeoUtil } from "../utils/GeoUtil";
import { TerrainUtil } from "../utils/TerrainUtil";
import { IGeoJsonLayer } from "./types/IGeoJsonLayer";

export interface IGeoJsonLayerProps {
    layer: IGeoJsonLayer;
    instant: number;
    degS: number;
    /**
     * stencil value of this layer's lines, different per layer, so the lines of one layer do not hide those of another
     */
    stencilRef: number;
    /**
     * added to the render orders of lines and points (a fraction of their step), so layers higher in the list are drawn over those below
     */
    orderOffset: number;
    /**
     * share of the terrain's relief, see GeoUtil.toTerrainHeight
     */
    reliefHeight: number;
    /**
     * false without day and night, the lines and points are then not darkened on the night side (see ILayerSettings.dayNight)
     */
    dayNight: boolean;
}

/**
 * heights above the terrain surface (the globe's land mesh is at -0.01949 before displacement, one elevation step is about 0.00014)
 * lines float a little above the terrain (about 0.0015, 10 steps), so they stay clear of the surface also where the terrain is steep, points above the lines
 * polygon fills are not geometry, they are drawn onto the ground itself (see GroundFillUtil)
 */
const LINE_OFF_H = -0.0180;
const POINT_OFF_H = -0.0177;

/**
 * brightness kept on the night side when nightDim is on
 */
const NIGHT_FACTOR = 0.25;

/**
 * polygon outlines are their fill color mixed towards white by this share, as displayed (sRGB)
 * an outline in the fill's own color would vanish on an opaque fill, whatever the line opacity
 */
const OUTLINE_LIGHTEN = 0.5;
const WHITE = new Color(0xffffff);

/**
 * the outline color for a fill color (both linear, as vertex colors are)
 */
const toOutlineColor = (color: Color): Color => {
    const srgb = color.clone().convertLinearToSRGB().lerp(WHITE, OUTLINE_LIGHTEN);
    return srgb.convertSRGBToLinear();
};

/**
 * render orders: after the globe's land (1), water (2) and atmosphere shell (2.5), like the terminator and routes (3), before clouds (4)
 * the lines use the layer's rendering (3.1 by default, 5 for the graticule, after the clouds), see GeoJsonLayerUtil.renderingOf
 */
const RENDER_ORDER_POINTS = 3.2;

/**
 * dashes and gaps of dashed lines in degrees of arc on the ground (about 55 and 35 km), so they keep their length on the ground when the curvature changes
 * the tropics get about 410 dashes, the polar circles about 180
 */
const DASH_DEG = 1.0;
const GAP_DEG = 0.6;

/**
 * scene length of one degree of arc on the ground at the given curvature (the same along any direction, as the cap keeps the sphere's area)
 */
const toSceneUnitsPerDeg = (degS: number): number => {
    const areaF = GeoUtil.toAreaFactor(Math.abs(degS));
    return (Number.isFinite(areaF) ? areaF : 1) * Math.PI / 180;
};

/**
 * per vertex buffers of one kind of geometry, positions are rewritten when the curvature changes, colors when time or symbology change
 */
interface IVertexBuffers<T extends IGeoJsonVertexData> {
    data: T;
    /**
     * brightness factor per vertex by the depth of the water above it (see TerrainUtil.toWaterDimWeight), 1 on land
     */
    weights: Float32Array;
    /**
     * 1 for vertices of polygon outlines, which take the lighter outline color of their feature (see OUTLINE_LIGHTEN)
     */
    outlines?: Uint8Array;
    geoVectors: Float32Array;
    baseColors: Float32Array;
    colors: Float32Array;
}

const toVertexBuffers = <T extends IGeoJsonVertexData>(data: T, waterDim: boolean): IVertexBuffers<T> => {
    const count = data.lons.length;
    const geoVectors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
        const v = DayNightColorUtil.toUnitVector(data.lons[i], data.lats[i]);
        geoVectors[i * 3] = v.x;
        geoVectors[i * 3 + 1] = v.y;
        geoVectors[i * 3 + 2] = v.z;
    }
    const outlines = 'outlines' in data ? data.outlines as Uint8Array : undefined;
    const weights = new Float32Array(count);
    for (let i = 0; i < count; i++) {
        weights[i] = waterDim ? TerrainUtil.toWaterDimWeight(data.values[i]) : 1;
    }
    return { data, weights, outlines, geoVectors, baseColors: new Float32Array(count * 3), colors: new Float32Array(count * 3) };
};

/**
 * scene positions of the vertices on the terrain, at the given height above it
 * @param followTerrain false to place the vertices at the given height above sea level instead (see IGeoJsonLayerRendering)
 */
const toPositions = (data: IGeoJsonVertexData, degS: number, offH: number, followTerrain: boolean, reliefHeight: number): Float32Array => {
    const count = data.lons.length;
    const positions = new Float32Array(count * 3);
    // the cap geometry depends on the height through its scale only
    const sphereCapGeo = GeoUtil.toSphereCapGeo(degS, 0);
    const vertexGeo = { ...sphereCapGeo };
    const target = new Vector3();
    for (let i = 0; i < count; i++) {
        const value = followTerrain ? data.values[i] : GeoUtil.TERRAIN_SEA_LEVEL_VALUE;
        vertexGeo.scale = (sphereCapGeo.radius + offH + GeoUtil.toTerrainHeight(value, reliefHeight)) / sphereCapGeo.radius;
        GeoUtil.degToSphereCapPos(data.lons[i] - 180, data.lats[i], vertexGeo, target);
        positions[i * 3] = target.x;
        positions[i * 3 + 1] = target.y;
        positions[i * 3 + 2] = target.z;
    }
    return positions;
};

/**
 * round point symbol with a darker rim, tinted by the vertex color
 */
let pointTexture: Texture | undefined;
const getPointTexture = (): Texture => {
    if (!pointTexture) {
        const size = 64;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const context = canvas.getContext('2d')!;
        context.beginPath();
        context.arc(size / 2, size / 2, size / 2 - 1, 0, Math.PI * 2);
        context.fillStyle = '#333333';
        context.fill();
        context.beginPath();
        context.arc(size / 2, size / 2, size / 2 - 7, 0, Math.PI * 2);
        context.fillStyle = '#ffffff';
        context.fill();
        pointTexture = new CanvasTexture(canvas);
    }
    return pointTexture;
};

/**
 * functional react component rendering a geojson file uploaded through the layers panel
 * polygon outlines, lines and points, following the rendered terrain (see GeoJsonLayerGeometryUtil), the polygon fills are drawn onto the ground by the globe (see GroundFillUtil)
 * colors come from the layer's symbology (a single color or unique values of a field), dimmed by the depth of the water above them, optionally darkened on the night side
 *
 * @author deprojected
 * @since 07.12.2026
 */
function GeoJsonLayerComponent(props: IGeoJsonLayerProps) {

    const { layer, instant, degS, stencilRef, orderOffset, reliefHeight, dayNight } = props;
    const rendering = useMemo(() => GeoJsonLayerUtil.renderingOf(layer.builtIn), [layer.builtIn]);
    const { features, field, scheme, reversed, period, overrides, color, lineOpacity, pointOpacity, lineWidth, dashed, pointSize, nightDim } = layer;

    const size = useThree(state => state.size);

    const [geometry, setGeometry] = useState<IGeoJsonLayerGeometry>();

    // build the geometry on the terrain when the features change
    useEffect(() => {
        let cancelled = false;
        RasterUtil.getRasterData(AssetUtil.url('images/elev_merge.jpg')).then(rasterData => {
            if (cancelled) {
                return;
            }
            const start = performance.now();
            const _geometry = GeoJsonLayerGeometryUtil.build(features, rasterData);
            console.debug(`⚙ geojson layer ${layer.fileName}: ${_geometry.lines.lons.length / 2} segments, ${_geometry.points.lons.length} points in ${(performance.now() - start).toFixed(0)} ms`);
            setGeometry(_geometry);
        }).catch(error => {
            // a failed download is already listed by the loading indicator
            console.error(`failed to build geojson layer ${layer.fileName}`, error);
        });
        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [features]);

    const buffers = useMemo(() => geometry ? {
        lines: toVertexBuffers(geometry.lines, rendering.waterDim),
        points: toVertexBuffers(geometry.points, rendering.waterDim),
    } : undefined, [geometry, rendering]);

    // objects and materials, built once, geometries are swapped
    const lineMaterial = useMemo(() => new LineMaterial({
        color: 0xffffff,
        vertexColors: true,
        linewidth: 1.0,
        // every pixel blended once, even where segments overlap at their joints (short segments overlap entirely), so transparent lines look evenly bright (requires stencil: true on the canvas)
        stencilWrite: true,
        stencilFunc: NotEqualStencilFunc,
        stencilZPass: ReplaceStencilOp,
    }), []);
    const pointMaterial = useMemo(() => new PointsMaterial({
        vertexColors: true,
        map: getPointTexture(),
        sizeAttenuation: false,
        transparent: true,
        depthWrite: false,
        alphaTest: 0.05,
    }), []);

    const objects = useMemo(() => {
        const lineSegments = new LineSegments2(new LineSegmentsGeometry(), lineMaterial);
        const points = new Points(new BufferGeometry(), pointMaterial);
        [lineSegments, points].forEach(o => {
            o.frustumCulled = false;
            o.visible = false;
        });
        return { lineSegments, points };
    }, [lineMaterial, pointMaterial]);

    // the place in the list decides the order among layers of the same render order
    useEffect(() => {
        objects.lineSegments.renderOrder = rendering.lineRenderOrder + orderOffset;
        objects.points.renderOrder = RENDER_ORDER_POINTS + orderOffset;
        invalidate();
    }, [objects, rendering, orderOffset]);

    /**
     * write the colors of all vertices: the symbology's color of its feature, darkened at night if enabled
     */
    const featureColors = useMemo(
        () => GeoJsonLayerUtil.featureColors(layer).map(c => new Color(c)),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [features, field, scheme, reversed, period, overrides, color]
    );
    const outlineColors = useMemo(() => featureColors.map(toOutlineColor), [featureColors]);

    const writeBaseColors = () => {
        if (!buffers) {
            return;
        }
        [buffers.lines, buffers.points].forEach(({ data, weights, outlines, baseColors }) => {
            for (let i = 0; i < data.features.length; i++) {
                const c = (outlines?.[i] ? outlineColors : featureColors)[data.features[i]];
                const w = weights[i];
                baseColors[i * 3] = c.r * w;
                baseColors[i * 3 + 1] = c.g * w;
                baseColors[i * 3 + 2] = c.b * w;
            }
        });
    };

    const recolor = () => {

        if (!buffers) {
            return;
        }
        [buffers.lines, buffers.points].forEach(({ geoVectors, baseColors, colors }) => {
            if (nightDim && dayNight) {
                DayNightColorUtil.applyVertexColors(instant, geoVectors, baseColors, colors, NIGHT_FACTOR);
            } else {
                colors.set(baseColors);
            }
        });

        // the geometries keep the color arrays, they only need to be flagged for upload
        const instanceColorStart = objects.lineSegments.geometry.getAttribute('instanceColorStart') as InterleavedBufferAttribute;
        if (instanceColorStart) {
            instanceColorStart.data.needsUpdate = true;
        }
        const pointColor = objects.points.geometry.getAttribute('color');
        if (pointColor) {
            pointColor.needsUpdate = true;
        }
        invalidate();

    };

    // new geometries when the data or the curvature changes
    useEffect(() => {

        if (!buffers) {
            return;
        }

        const lineGeometry = new LineSegmentsGeometry();
        if (buffers.lines.data.lons.length > 0) {
            lineGeometry.setPositions(toPositions(buffers.lines.data, degS, LINE_OFF_H, rendering.followTerrain, reliefHeight));
            lineGeometry.setColors(buffers.lines.colors);
        }

        const pointGeometry = new BufferGeometry();
        pointGeometry.setAttribute('position', new BufferAttribute(toPositions(buffers.points.data, degS, POINT_OFF_H, rendering.followTerrain, reliefHeight), 3));
        pointGeometry.setAttribute('color', new BufferAttribute(buffers.points.colors, 3));

        const previous = [objects.lineSegments.geometry, objects.points.geometry];
        objects.lineSegments.geometry = lineGeometry;
        objects.points.geometry = pointGeometry;
        previous.forEach(g => g.dispose());
        // distances along the lines for the dashes, running on across segments (and features), cheap enough to keep also while solid
        if (buffers.lines.data.lons.length > 0) {
            objects.lineSegments.computeLineDistances();
        }

        writeBaseColors();
        recolor();

        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [buffers, degS, reliefHeight]);

    // colors only, when time or symbology change
    useEffect(() => {
        writeBaseColors();
        recolor();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [featureColors]);
    useEffect(() => {
        recolor();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [instant, nightDim, dayNight]);

    // material properties and visibility (nothing drawn while fully transparent or empty)
    useEffect(() => {

        lineMaterial.opacity = lineOpacity;
        lineMaterial.transparent = lineOpacity < 1;
        lineMaterial.linewidth = lineWidth;
        lineMaterial.dashed = dashed;
        lineMaterial.dashSize = DASH_DEG * toSceneUnitsPerDeg(degS);
        lineMaterial.gapSize = GAP_DEG * toSceneUnitsPerDeg(degS);
        lineMaterial.stencilRef = stencilRef;
        lineMaterial.resolution.set(size.width, size.height);
        lineMaterial.needsUpdate = true;
        pointMaterial.opacity = pointOpacity;
        pointMaterial.size = pointSize;
        pointMaterial.needsUpdate = true;

        objects.lineSegments.visible = lineOpacity > 0 && !!buffers && buffers.lines.data.lons.length > 0;
        objects.points.visible = pointOpacity > 0 && !!buffers && buffers.points.data.lons.length > 0;

        invalidate();

    }, [lineOpacity, pointOpacity, lineWidth, dashed, degS, pointSize, stencilRef, size, buffers, objects, lineMaterial, pointMaterial]);

    // dispose on unmount
    useEffect(() => {
        return () => {
            objects.lineSegments.geometry.dispose();
            objects.points.geometry.dispose();
            lineMaterial.dispose();
            pointMaterial.dispose();
        };
    }, [objects, lineMaterial, pointMaterial]);

    return (
        <group>
            <primitive object={objects.lineSegments} />
            <primitive object={objects.points} />
        </group>
    );

}

export default GeoJsonLayerComponent;

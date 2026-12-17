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
import { IPlacedName } from "../utils/GroundNameUtil";
import { LineGapUtil } from "../utils/LineGapUtil";
import { SceneWorkUtil } from "../utils/SceneWorkUtil";
import { TerrainUtil } from "../utils/TerrainUtil";
import { IGeoJsonLayer, TSymbol } from "./types/IGeoJsonLayer";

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
    /**
     * the layer's names on the ground, its lines and polygon outlines leave a gap under them (see LineGapUtil)
     */
    names?: IPlacedName[];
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
    const weights = new Float32Array(count);
    for (let i = 0; i < count; i++) {
        weights[i] = waterDim ? TerrainUtil.toWaterDimWeight(data.values[i]) : 1;
    }
    return { data, weights, geoVectors, baseColors: new Float32Array(count * 3), colors: new Float32Array(count * 3) };
};

/**
 * the vertices of the features in one group (see toGrouping), the two vertices of a line segment belong to the same feature, so segments stay whole
 */
const filterVertexData = (data: IGeoJsonVertexData, groupOf: Int32Array, group: number): IGeoJsonVertexData => {
    const indices: number[] = [];
    for (let i = 0; i < data.features.length; i++) {
        if (groupOf[data.features[i]] === group) {
            indices.push(i);
        }
    }
    return {
        lons: Float64Array.from(indices, i => data.lons[i]),
        lats: Float64Array.from(indices, i => data.lats[i]),
        values: Float32Array.from(indices, i => data.values[i]),
        features: Uint32Array.from(indices, i => data.features[i]),
    };
};

/**
 * what a feature is drawn with: a point symbol (size), a line symbol or a polygon's outline (width, dashed), with the layer's opacity
 */
interface IStroke {
    color: number;
    opacity: number;
    width: number;
    dashed: boolean;
    size: number;
}

const toStroke = (symbol: TSymbol): IStroke => {
    switch (symbol.type) {
        case 'point':
            return { color: symbol.color, opacity: symbol.opacity, width: 0, dashed: false, size: symbol.size };
        case 'line':
            return { ...symbol, size: 0 };
        case 'fill':
            return { ...symbol.outline, size: 0 };
    }
};

/**
 * features drawn alike, apart from their colors (which are per vertex), are drawn together, each group with a material of its own
 * features that are fully transparent are in no group (-1)
 */
interface IGrouping {
    /**
     * the stroke of every group (its color is not used)
     */
    groups: IStroke[];
    /**
     * the group of every feature
     */
    groupOf: Int32Array;
    /**
     * the groups of all features as text, equal for equal groupings, whatever the groups' strokes
     */
    signature: string;
}

const toGrouping = (strokes: IStroke[]): IGrouping => {
    const keys = new Map<string, number>();
    const groups: IStroke[] = [];
    const groupOf = new Int32Array(strokes.length);
    strokes.forEach((stroke, feature) => {
        if (stroke.opacity <= 0) {
            groupOf[feature] = -1;
            return;
        }
        const key = `${stroke.opacity}|${stroke.width}|${stroke.dashed}|${stroke.size}`;
        let group = keys.get(key);
        if (group === undefined) {
            group = groups.length;
            keys.set(key, group);
            groups.push(stroke);
        }
        groupOf[feature] = group;
    });
    return { groups, groupOf, signature: groupOf.join(',') };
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
 * functional react component rendering a geojson file uploaded through the content panel
 * polygon outlines, lines or points (a layer holds one kind), following the rendered terrain (see GeoJsonLayerGeometryUtil), the polygon fills are drawn onto the ground by the globe (see GroundFillUtil)
 * every feature is drawn with its symbol (see GeoJsonLayerUtil.featureSymbols), features with equal width, dashes, size and opacity are drawn together
 * colors are dimmed by the depth of the water above them, optionally darkened on the night side
 *
 * @author deprojected
 * @since 07.12.2026
 */
function GeoJsonLayerComponent(props: IGeoJsonLayerProps) {

    const { layer, instant, degS, stencilRef, orderOffset, reliefHeight, dayNight, names } = props;
    const rendering = useMemo(() => GeoJsonLayerUtil.renderingOf(layer.builtIn), [layer.builtIn]);
    const { features, symbol, field, scheme, reversed, period, overrides, opacity, nightDim } = layer;
    const isPoint = symbol.type === 'point';

    const size = useThree(state => state.size);

    const [geometry, setGeometry] = useState<IGeoJsonLayerGeometry>();

    // build the geometry on the terrain when the features change
    useEffect(() => {
        let cancelled = false;
        // a rendered frame waits for the geometry (see SceneWorkUtil)
        const done = SceneWorkUtil.begin();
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
        }).finally(done);
        return () => {
            cancelled = true;
            done();
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [features]);

    /**
     * the stroke of every feature, and its color (linear, as vertex colors are)
     */
    const strokes = useMemo(
        () => GeoJsonLayerUtil.featureSymbols(layer).map(toStroke),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [features, symbol, field, scheme, reversed, period, overrides, opacity]
    );
    const featureColors = useMemo(() => strokes.map(s => new Color(s.color)), [strokes]);

    const grouping = useMemo(() => toGrouping(strokes), [strokes]);
    // which feature is in which group, kept while only the groups' strokes change (i.e. a width), so the geometry is not rebuilt then
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const partition = useMemo(() => grouping, [grouping.signature]);

    // the lines and polygon outlines with gaps under the layer's names
    const lines = useMemo(() => geometry && LineGapUtil.cut(geometry.lines, names), [geometry, names]);
    const vertexData = isPoint ? geometry?.points : lines;
    const buffers = useMemo(
        () => vertexData ? partition.groups.map((_, group) => toVertexBuffers(filterVertexData(vertexData, partition.groupOf, group), rendering.waterDim)) : [],
        [vertexData, partition, rendering]
    );

    // an object and material per group, geometries are swapped when the curvature changes
    const objects = useMemo(() => buffers.map(() => {
        const object = isPoint
            ? new Points(new BufferGeometry(), new PointsMaterial({
                vertexColors: true,
                map: getPointTexture(),
                sizeAttenuation: false,
                transparent: true,
                depthWrite: false,
                alphaTest: 0.05,
            }))
            : new LineSegments2(new LineSegmentsGeometry(), new LineMaterial({
                color: 0xffffff,
                vertexColors: true,
                linewidth: 1.0,
                // every pixel blended once, even where segments overlap at their joints (short segments overlap entirely), so transparent lines look evenly bright (requires stencil: true on the canvas)
                // the groups of a layer share the stencil value, where they overlap the group drawn first shows
                stencilWrite: true,
                stencilFunc: NotEqualStencilFunc,
                stencilZPass: ReplaceStencilOp,
            }));
        object.frustumCulled = false;
        object.visible = false;
        return object;
    }), [buffers, isPoint]);

    // dispose when replaced or unmounted
    useEffect(() => {
        return () => {
            objects.forEach(object => {
                object.geometry.dispose();
                object.material.dispose();
            });
        };
    }, [objects]);

    // the place in the list decides the order among layers of the same render order
    useEffect(() => {
        objects.forEach(object => object.renderOrder = (isPoint ? RENDER_ORDER_POINTS : rendering.lineRenderOrder) + orderOffset);
        invalidate();
    }, [objects, isPoint, rendering, orderOffset]);

    /**
     * write the colors of all vertices: the color of its feature's symbol, dimmed by the water above it
     */
    const writeBaseColors = () => {
        buffers.forEach(({ data, weights, baseColors }) => {
            for (let i = 0; i < data.features.length; i++) {
                const c = featureColors[data.features[i]];
                const w = weights[i];
                baseColors[i * 3] = c.r * w;
                baseColors[i * 3 + 1] = c.g * w;
                baseColors[i * 3 + 2] = c.b * w;
            }
        });
    };

    /**
     * the colors drawn, darkened at night if enabled
     */
    const recolor = () => {

        buffers.forEach(({ geoVectors, baseColors, colors }) => {
            if (nightDim && dayNight) {
                DayNightColorUtil.applyVertexColors(instant, geoVectors, baseColors, colors, NIGHT_FACTOR);
            } else {
                colors.set(baseColors);
            }
        });

        // the geometries keep the color arrays, they only need to be flagged for upload
        objects.forEach(object => {
            if (object instanceof Points) {
                const color = object.geometry.getAttribute('color');
                if (color) {
                    color.needsUpdate = true;
                }
            } else {
                const instanceColorStart = object.geometry.getAttribute('instanceColorStart') as InterleavedBufferAttribute;
                if (instanceColorStart) {
                    instanceColorStart.data.needsUpdate = true;
                }
            }
        });
        invalidate();

    };

    // new geometries when the data or the curvature changes
    useEffect(() => {

        objects.forEach((object, group) => {
            const { data, colors } = buffers[group];
            const previous = object.geometry;
            if (object instanceof Points) {
                const pointGeometry = new BufferGeometry();
                pointGeometry.setAttribute('position', new BufferAttribute(toPositions(data, degS, POINT_OFF_H, rendering.followTerrain, reliefHeight), 3));
                pointGeometry.setAttribute('color', new BufferAttribute(colors, 3));
                object.geometry = pointGeometry;
            } else {
                const lineGeometry = new LineSegmentsGeometry();
                if (data.lons.length > 0) {
                    lineGeometry.setPositions(toPositions(data, degS, LINE_OFF_H, rendering.followTerrain, reliefHeight));
                    lineGeometry.setColors(colors);
                }
                object.geometry = lineGeometry;
                // distances along the lines for the dashes, running on across segments (and features), cheap enough to keep also while solid
                if (data.lons.length > 0) {
                    object.computeLineDistances();
                }
            }
            previous.dispose();
        });

        writeBaseColors();
        recolor();

        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [objects, degS, reliefHeight]);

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

    // material properties of every group (from the current strokes, the partition into groups is the same) and visibility (nothing drawn while empty)
    useEffect(() => {

        objects.forEach((object, group) => {
            const stroke = grouping.groups[group];
            if (!stroke) {
                return;
            }
            if (object instanceof Points) {
                object.material.opacity = stroke.opacity;
                object.material.size = stroke.size;
                object.material.needsUpdate = true;
            } else {
                const material = object.material;
                material.opacity = stroke.opacity;
                material.transparent = stroke.opacity < 1;
                material.linewidth = stroke.width;
                material.dashed = stroke.dashed;
                material.dashSize = DASH_DEG * toSceneUnitsPerDeg(degS);
                material.gapSize = GAP_DEG * toSceneUnitsPerDeg(degS);
                material.stencilRef = stencilRef;
                material.resolution.set(size.width, size.height);
                material.needsUpdate = true;
            }
            object.visible = buffers[group].data.lons.length > 0;
        });
        invalidate();

    }, [grouping, degS, stencilRef, size, buffers, objects]);

    return (
        <group>
            {objects.map(object => <primitive key={object.uuid} object={object} />)}
        </group>
    );

}

export default GeoJsonLayerComponent;

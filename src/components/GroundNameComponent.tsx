import { invalidate, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useState } from "react";
import { BufferAttribute, BufferGeometry, CanvasTexture, Color, DoubleSide, LinearMipmapLinearFilter, Mesh, MeshBasicMaterial, Vector3 } from "three";
import { IRasterData } from "../raster/IRasterData";
import { RasterUtil } from "../raster/RasterUtil";
import { AssetUtil } from "../utils/AssetUtil";
import { DayNightColorUtil } from "../utils/DayNightColorUtil";
import { GeoJsonLayerUtil } from "../utils/GeoJsonLayerUtil";
import { GeoUtil } from "../utils/GeoUtil";
import { GroundNameTextUtil } from "../utils/GroundNameTextUtil";
import { IPlacedName } from "../utils/GroundNameUtil";
import { TerrainUtil } from "../utils/TerrainUtil";
import { IGeoJsonLayer, TGeoJsonLayerKind } from "./types/IGeoJsonLayer";

export interface IGroundNameProps {
    /**
     * a layer, or how else the names look (see SceneComponent for the radii of the buffers)
     */
    layer: Pick<IGeoJsonLayer, 'fileName' | 'areaLabels' | 'opacity' | 'nightDim' | 'builtIn' | 'drawn'>;
    kind: TGeoJsonLayerKind;
    /**
     * on the water instead of on the seafloor, as great circles and buffers are, that of the layer by default (see GeoJsonLayerUtil.renderingOf)
     */
    onWater?: boolean;
    /**
     * that of the lines the names belong to, those of the layer by default
     */
    lineRenderOrder?: number;
    /**
     * the layer's names that are shown, placed together with those of the other layers (see useGroundNames), undefined for none
     */
    names: IPlacedName[] | undefined;
    instant: number;
    degS: number;
    /**
     * added to the render order, like the layer's lines (see GeoJsonLayerComponent)
     */
    orderOffset: number;
    reliefHeight: number;
    dayNight: boolean;
}

/**
 * height above the terrain surface, a little below the layer's lines and points (see GeoJsonLayerComponent), so they are drawn over the names where they cross
 */
const LABEL_OFF_H = -0.0182;
/**
 * after the layer's lines (see GeoJsonLayerUtil.renderingOf), before its points
 */
const RENDER_ORDER_STEP = 0.05;
/**
 * brightness kept on the night side when the layer's nightDim is on, as for its lines
 */
const NIGHT_FACTOR = 0.25;

/**
 * the vertices of all names: geographic positions and grid values of the terrain, the rest per curvature and time
 */
interface INameMesh {
    lons: Float64Array;
    lats: Float64Array;
    values: Float32Array;
    uvs: Float32Array;
    indices: Uint32Array;
    geoVectors: Float32Array;
}

/**
 * the names' grids in one mesh, textured from where each name is drawn in the texture
 * @param followTerrain false to keep the names at sea level (see IGeoJsonLayerRendering)
 * @param onWater no lower than sea level
 */
const toNameMesh = (names: IPlacedName[], drawn: Map<IPlacedName['text'], { x: number, y: number }>, textureHeight: number, rasterData: IRasterData, followTerrain: boolean, onWater: boolean): INameMesh => {
    const lons: number[] = [];
    const lats: number[] = [];
    const values: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const width = GroundNameTextUtil.TEXTURE_WIDTH;
    for (const name of names) {
        const at = drawn.get(name.text);
        if (!at) {
            continue;
        }
        const { nx, ny } = name.grid;
        const { w, h } = name.text;
        const first = lons.length;
        for (let j = 0; j <= ny; j++) {
            // t: 0 at the bottom of the block, 1 at its top
            const t = j / ny;
            for (let i = 0; i <= nx; i++) {
                const lon = name.grid.lons[j * (nx + 1) + i];
                const lat = name.grid.lats[j * (nx + 1) + i];
                lons.push(lon);
                lats.push(lat);
                const wrapped = ((((lon + 180) % 360) + 360) % 360) - 180;
                const value = followTerrain ? TerrainUtil.toSurfaceValueUV(TerrainUtil.toU(wrapped), TerrainUtil.toV(Math.max(-90, Math.min(90, lat))), rasterData) : GeoUtil.TERRAIN_SEA_LEVEL_VALUE;
                values.push(onWater ? Math.max(value, GeoUtil.TERRAIN_SEA_LEVEL_VALUE) : value);
                // the canvas runs down, the texture's v up (flipY)
                uvs.push((at.x + i / nx * w) / width, 1 - (at.y + (1 - t) * h) / textureHeight);
            }
        }
        for (let j = 0; j < ny; j++) {
            for (let i = 0; i < nx; i++) {
                const a = first + j * (nx + 1) + i;
                const b = a + 1;
                const c = a + nx + 1;
                const d = c + 1;
                indices.push(a, b, d, a, d, c);
            }
        }
    }
    const geoVectors = new Float32Array(lons.length * 3);
    for (let i = 0; i < lons.length; i++) {
        const v = GeoUtil.toUnitVector(lons[i], lats[i]);
        geoVectors[i * 3] = v.x;
        geoVectors[i * 3 + 1] = v.y;
        geoVectors[i * 3 + 2] = v.z;
    }
    return {
        lons: new Float64Array(lons),
        lats: new Float64Array(lats),
        values: new Float32Array(values),
        uvs: new Float32Array(uvs),
        indices: new Uint32Array(indices),
        geoVectors,
    };
};

/**
 * functional react component drawing the names of a layer's features on the ground, like printed on a globe (see IAreaLabelSymbol)
 * where the names go is worked out for all layers together (see useGroundNames), this draws one layer's: all in one texture and one mesh, each on a grid following the curvature and the terrain
 * colored by vertex, so they can be darkened on the night side like the layer's lines
 *
 * @author deprojected
 * @since 13.12.2026
 */
function GroundNameComponent(props: IGroundNameProps) {

    const { layer, kind, names, instant, degS, orderOffset, reliefHeight, dayNight } = props;
    const { areaLabels, opacity, nightDim } = layer;
    const { color } = areaLabels;
    const active = !!names && names.length > 0;
    const { followTerrain, onWater: layerOnWater, lineRenderOrder: layerRenderOrder } = GeoJsonLayerUtil.renderingOf(layer);
    const onWater = props.onWater ?? layerOnWater;
    const lineRenderOrder = props.lineRenderOrder ?? layerRenderOrder;

    const gl = useThree(state => state.gl);

    const [rasterData, setRasterData] = useState<IRasterData>();
    useEffect(() => {
        if (!active || rasterData) {
            return;
        }
        let cancelled = false;
        RasterUtil.getRasterData(AssetUtil.url('images/elev_merge.jpg')).then(data => {
            if (!cancelled) {
                setRasterData(data);
            }
        }).catch(error => console.error(`failed to place the names of ${layer.fileName}`, error));
        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [active]);

    const canvas = useMemo(() => document.createElement('canvas'), []);
    const texture = useMemo(() => {
        const t = new CanvasTexture(canvas);
        t.minFilter = LinearMipmapLinearFilter;
        // the names are seen at a slant towards the rim
        t.anisotropy = gl.capabilities.getMaxAnisotropy();
        return t;
    }, [canvas, gl]);
    const material = useMemo(() => new MeshBasicMaterial({ map: texture, vertexColors: true, transparent: true, depthWrite: false, side: DoubleSide }), [texture]);
    const mesh = useMemo(() => {
        const m = new Mesh(new BufferGeometry(), material);
        m.frustumCulled = false;
        return m;
    }, [material]);
    useEffect(() => {
        return () => {
            mesh.geometry.dispose();
            material.dispose();
            texture.dispose();
        };
    }, [mesh, material, texture]);

    // the texture and the grids, when the names change
    const nameMesh = useMemo(() => {
        if (!active || !rasterData) {
            return undefined;
        }
        const drawings = GroundNameTextUtil.pack(names.map(name => name.text), gl.capabilities.maxTextureSize);
        GroundNameTextUtil.draw(canvas, kind, drawings, areaLabels.font, areaLabels.fontStyle);
        texture.dispose();
        texture.needsUpdate = true;
        return toNameMesh(names, new Map(drawings.map(({ text, x, y }) => [text, { x, y }])), canvas.height, rasterData, followTerrain, onWater);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [names, rasterData, kind, followTerrain, onWater, areaLabels.font, areaLabels.fontStyle]);

    const colors = useMemo(() => nameMesh ? { base: new Float32Array(nameMesh.lons.length * 3), drawn: new Float32Array(nameMesh.lons.length * 3) } : undefined, [nameMesh]);

    // positions on the terrain, when the names, the curvature or the relief change
    useEffect(() => {
        if (!nameMesh || !colors) {
            return;
        }
        const count = nameMesh.lons.length;
        const positions = new Float32Array(count * 3);
        const sphereCapGeo = GeoUtil.toSphereCapGeo(degS, 0);
        const vertexGeo = { ...sphereCapGeo };
        const target = new Vector3();
        for (let i = 0; i < count; i++) {
            vertexGeo.scale = (sphereCapGeo.radius + LABEL_OFF_H + GeoUtil.toTerrainHeight(nameMesh.values[i], reliefHeight)) / sphereCapGeo.radius;
            GeoUtil.toCapPosition(nameMesh.lons[i], nameMesh.lats[i], vertexGeo, target);
            positions[i * 3] = target.x;
            positions[i * 3 + 1] = target.y;
            positions[i * 3 + 2] = target.z;
        }
        const geometry = new BufferGeometry();
        geometry.setAttribute('position', new BufferAttribute(positions, 3));
        geometry.setAttribute('uv', new BufferAttribute(nameMesh.uvs, 2));
        geometry.setAttribute('color', new BufferAttribute(colors.drawn, 3));
        geometry.setIndex(new BufferAttribute(nameMesh.indices, 1));
        const previous = mesh.geometry;
        mesh.geometry = geometry;
        previous.dispose();
        invalidate();
    }, [nameMesh, colors, degS, reliefHeight, mesh]);

    // colors, darkened on the night side if the layer is
    useEffect(() => {
        if (!nameMesh || !colors) {
            return;
        }
        const c = new Color(color);
        for (let i = 0; i < nameMesh.lons.length; i++) {
            colors.base[i * 3] = c.r;
            colors.base[i * 3 + 1] = c.g;
            colors.base[i * 3 + 2] = c.b;
        }
        if (nightDim && dayNight) {
            DayNightColorUtil.applyVertexColors(instant, nameMesh.geoVectors, colors.base, colors.drawn, NIGHT_FACTOR);
        } else {
            colors.drawn.set(colors.base);
        }
        const attribute = mesh.geometry.getAttribute('color');
        if (attribute) {
            attribute.needsUpdate = true;
        }
        invalidate();
    }, [nameMesh, colors, color, instant, nightDim, dayNight, mesh, degS, reliefHeight]);

    useEffect(() => {
        material.opacity = areaLabels.opacity * opacity;
        mesh.renderOrder = lineRenderOrder + RENDER_ORDER_STEP + orderOffset;
        mesh.visible = active && !!nameMesh;
        invalidate();
    }, [material, mesh, areaLabels.opacity, opacity, orderOffset, lineRenderOrder, active, nameMesh]);

    return <primitive object={mesh} />;

}

export default GroundNameComponent;

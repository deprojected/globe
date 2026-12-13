import { invalidate, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useState } from "react";
import { BufferAttribute, BufferGeometry, CanvasTexture, Color, DoubleSide, LinearMipmapLinearFilter, Mesh, MeshBasicMaterial, Vector3 } from "three";
import { IRasterData } from "../raster/IRasterData";
import { RasterUtil } from "../raster/RasterUtil";
import { AreaLabelUtil, IAreaAnchor } from "../utils/AreaLabelUtil";
import { AssetUtil } from "../utils/AssetUtil";
import { DayNightColorUtil } from "../utils/DayNightColorUtil";
import { GeoJsonLayerUtil } from "../utils/GeoJsonLayerUtil";
import { GeoUtil } from "../utils/GeoUtil";
import { TerrainUtil } from "../utils/TerrainUtil";
import { IGeoJsonLayer } from "./types/IGeoJsonLayer";

export interface IAreaLabelProps {
    layer: IGeoJsonLayer;
    instant: number;
    degS: number;
    /**
     * added to the render order, like the layer's lines (see GeoJsonLayerComponent)
     */
    orderOffset: number;
    reliefHeight: number;
    dayNight: boolean;
}

const KM_PER_DEG = 111.32;
const DEG_TO_RAD = Math.PI / 180;

/**
 * height above the terrain surface, a little below the layer's lines (see GeoJsonLayerComponent), so outlines are drawn over the names where they cross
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
 * the names are drawn into one texture, in rows, at this font size in pixels, in spaced serif capitals like on a printed globe
 * Georgia comes with Windows and macOS, Times New Roman with Windows, the generic serif stands in elsewhere (all available to canvas drawing at once, nothing to load)
 */
const FONT_PX = 64;
const FONT = `${FONT_PX}px Georgia, "Times New Roman", serif`;
const LETTER_SPACING = 0.18;
const LINE_HEIGHT = 1.2;
const PAD_PX = 6;
const TEXTURE_WIDTH = 2048;
/**
 * the largest step of the grid a name lies on, in degrees, so it follows the curvature and the terrain
 */
const GRID_DEG = 0.5;

/**
 * a name to draw: its lines, where it goes and how large
 */
interface IPlacedName {
    lines: string[];
    anchor: IAreaAnchor;
    /**
     * height of the letters (the font size) on the ground in km
     */
    heightKm: number;
    /**
     * the block of the name in the texture, in pixels
     */
    x: number;
    y: number;
    w: number;
    h: number;
}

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
 * the names, one per text (a name given to several features goes on the largest), drawn into a texture
 * each name in the size its area gives, left out if it would get too small (see AreaLabelUtil.toLetterHeight)
 */
const toPlacedNames = (layer: IGeoJsonLayer, anchors: (IAreaAnchor | undefined)[], size: number, context: CanvasRenderingContext2D): IPlacedName[] => {
    const labelField = layer.labelField;
    if (!labelField) {
        return [];
    }
    context.font = FONT;
    // the largest polygon of every name
    const byName = new Map<string, IAreaAnchor>();
    layer.features.forEach((feature, index) => {
        const anchor = anchors[index];
        const value = feature.properties[labelField];
        if (!anchor || value === null || value === undefined || String(value).trim() === '') {
            return;
        }
        const name = String(value);
        const previous = byName.get(name);
        if (!previous || anchor.areaKm2 > previous.areaKm2) {
            byName.set(name, anchor);
        }
    });
    const candidates: IPlacedName[] = [];
    byName.forEach((anchor, name) => {
        const lines = AreaLabelUtil.toLines(name);
        // the widest line
        const w = Math.ceil(Math.max(...lines.map(line => measureLine(context, line)))) + PAD_PX * 2;
        const heightKm = AreaLabelUtil.toLetterHeight(anchor, size, (w - PAD_PX * 2) / FONT_PX);
        if (heightKm !== undefined) {
            candidates.push({ lines, anchor, heightKm, x: 0, y: 0, w, h: Math.ceil(lines.length * LINE_HEIGHT * FONT_PX) + PAD_PX * 2 });
        }
    });
    // the names of larger areas first, names overlapping one of them are left out
    candidates.sort((a, b) => b.anchor.areaKm2 - a.anchor.areaKm2);
    const blocks = candidates.map(({ anchor, heightKm, w, h }) => ({ lon: anchor.lon, lat: anchor.lat, widthKm: (w - PAD_PX * 2) * heightKm / FONT_PX, heightKm: (h - PAD_PX * 2) * heightKm / FONT_PX }));
    const names = AreaLabelUtil.toUnhidden(blocks).map(index => candidates[index]);
    // packed in rows, the tallest first
    names.sort((a, b) => b.h - a.h || b.w - a.w);
    let x = 0;
    let y = 0;
    let rowHeight = 0;
    for (const name of names) {
        if (x + name.w > TEXTURE_WIDTH) {
            x = 0;
            y += rowHeight;
            rowHeight = 0;
        }
        name.x = x;
        name.y = y;
        x += name.w;
        rowHeight = Math.max(rowHeight, name.h);
    }
    return names;
};

/**
 * draw the names white into the canvas (the material colors them), sized to hold them all
 */
const drawNames = (canvas: HTMLCanvasElement, names: IPlacedName[]): void => {
    const height = Math.max(1, ...names.map(name => name.y + name.h));
    canvas.width = TEXTURE_WIDTH;
    canvas.height = height;
    const context = canvas.getContext('2d')!;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.font = FONT;
    context.fillStyle = '#ffffff';
    context.textBaseline = 'middle';
    for (const name of names) {
        const innerW = name.w - PAD_PX * 2;
        name.lines.forEach((line, row) => {
            // every line centered in the block
            let x = name.x + PAD_PX + (innerW - measureLine(context, line)) / 2;
            const middle = name.y + PAD_PX + (row + 0.5) * LINE_HEIGHT * FONT_PX;
            for (const char of line) {
                context.fillText(char, x, middle);
                x += context.measureText(char).width + LETTER_SPACING * FONT_PX;
            }
        });
    }
};

/**
 * width of a line of spaced capitals in pixels (the spacing after the last letter left out), the letters measured one by one as they are drawn
 */
const measureLine = (context: CanvasRenderingContext2D, line: string): number => {
    let width = 0;
    for (const char of line) {
        width += context.measureText(char).width + LETTER_SPACING * FONT_PX;
    }
    return Math.max(0, width - LETTER_SPACING * FONT_PX);
};

/**
 * a grid for every name, lying along the parallel through its anchor, its vertices on the terrain
 */
const toNameMesh = (names: IPlacedName[], textureHeight: number, rasterData: IRasterData): INameMesh => {
    const lons: number[] = [];
    const lats: number[] = [];
    const values: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    for (const name of names) {
        const { anchor, heightKm } = name;
        const kmPerPx = heightKm / FONT_PX;
        const widthDeg = name.w * kmPerPx / KM_PER_DEG;
        const heightDeg = name.h * kmPerPx / KM_PER_DEG;
        // a degree of longitude is shorter away from the equator
        const lonScale = 1 / Math.max(0.1, Math.cos(anchor.lat * DEG_TO_RAD));
        const nx = Math.max(2, Math.ceil(widthDeg * lonScale / GRID_DEG));
        const ny = Math.max(1, Math.ceil(heightDeg / GRID_DEG));
        const first = lons.length;
        for (let j = 0; j <= ny; j++) {
            // t: 0 at the bottom of the block, 1 at its top
            const t = j / ny;
            const lat = anchor.lat + (t - 0.5) * heightDeg;
            for (let i = 0; i <= nx; i++) {
                const s = i / nx;
                const lon = anchor.lon + (s - 0.5) * widthDeg * lonScale;
                lons.push(lon);
                lats.push(lat);
                const wrapped = ((((lon + 180) % 360) + 360) % 360) - 180;
                values.push(TerrainUtil.toSurfaceValueUV(TerrainUtil.toU(wrapped), TerrainUtil.toV(Math.max(-90, Math.min(90, lat))), rasterData));
                // the canvas runs down, the texture's v up (flipY)
                uvs.push((name.x + s * name.w) / TEXTURE_WIDTH, 1 - (name.y + (1 - t) * name.h) / textureHeight);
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
        const v = DayNightColorUtil.toUnitVector(lons[i], lats[i]);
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
 * functional react component drawing the names of a polygon layer's features on the ground, like printed on a globe (see IAreaLabelSymbol)
 * all names in one texture and one mesh, each on a grid following the curvature and the terrain, colored by vertex, so they can be darkened on the night side like the layer's lines
 *
 * @author deprojected
 * @since 13.12.2026
 */
function AreaLabelComponent(props: IAreaLabelProps) {

    const { layer, instant, degS, orderOffset, reliefHeight, dayNight } = props;
    const { features, labelField, areaLabels, opacity, nightDim } = layer;
    const { shown, color, size } = areaLabels;
    const active = shown && layer.symbol.type === 'fill' && !!labelField;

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

    // where the names go, only when the features change (and once they are shown)
    const anchors = useMemo(() => active ? AreaLabelUtil.toAnchors(features) : undefined,
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [features, active]);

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

    // the names and their grids, when the features, the field or the size change
    const nameMesh = useMemo(() => {
        if (!anchors || !rasterData) {
            return undefined;
        }
        const names = toPlacedNames(layer, anchors, size, canvas.getContext('2d')!);
        drawNames(canvas, names);
        texture.dispose();
        texture.needsUpdate = true;
        return toNameMesh(names, canvas.height, rasterData);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [anchors, rasterData, labelField, size]);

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
            GeoUtil.degToSphereCapPos(nameMesh.lons[i] - 180, nameMesh.lats[i], vertexGeo, target);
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
        mesh.renderOrder = GeoJsonLayerUtil.renderingOf(layer.builtIn).lineRenderOrder + RENDER_ORDER_STEP + orderOffset;
        mesh.visible = active && !!nameMesh;
        invalidate();
    }, [material, mesh, areaLabels.opacity, opacity, orderOffset, layer.builtIn, active, nameMesh]);

    return <primitive object={mesh} />;

}

export default AreaLabelComponent;

import { invalidate, useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo } from "react";
import { BufferAttribute, BufferGeometry, CanvasTexture, DoubleSide, LinearMipmapLinearFilter, Mesh, MeshBasicMaterial, Vector3 } from "three";
import { toFontFamily } from "../utils/FontUtil";
import { GeoUtil } from "../utils/GeoUtil";
import { GreatCircleUtil } from "../utils/GreatCircleUtil";
import { ScaleBarUtil } from "../utils/ScaleBarUtil";
import { TerrainUtil } from "../utils/TerrainUtil";
import { useElevationRaster } from "../utils/useElevationRaster";
import { IScaleBar } from "./types/IScaleBar";
import { IScaleBarLook } from "./types/ISymbology";

export interface IScaleBarProps {
    scaleBar: IScaleBar;
    look: IScaleBarLook;
    degS: number;
    /**
     * share of the terrain's relief, see GeoUtil.toTerrainHeight
     */
    reliefHeight: number;
}

/**
 * height above the terrain surface, that of the names on the ground (see GroundNameComponent)
 */
const OFF_H = -0.0182;
/**
 * below great circles, routes and labels
 */
const RENDER_ORDER = GreatCircleUtil.LINE_RENDER_ORDER - 0.01;

/**
 * the scale bar lying on the ground, like printed on a globe: one texture on a grid following the curvature and the terrain, on the water in the sea
 *
 * @author deprojected
 * @since 30.12.2026
 */
function ScaleBarComponent(props: IScaleBarProps) {

    const { scaleBar, look, degS, reliefHeight } = props;
    const { km } = scaleBar;

    const gl = useThree(state => state.gl);
    const rasterData = useElevationRaster();

    const { mesh, material, texture, canvas } = useMemo(() => {
        const canvas = document.createElement('canvas');
        const { width, height } = ScaleBarUtil.toTextureSize();
        canvas.width = width;
        canvas.height = height;
        const texture = new CanvasTexture(canvas);
        texture.minFilter = LinearMipmapLinearFilter;
        // seen at a slant towards the rim
        texture.anisotropy = gl.capabilities.getMaxAnisotropy();
        const material = new MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, side: DoubleSide });
        const mesh = new Mesh(new BufferGeometry(), material);
        mesh.frustumCulled = false;
        mesh.renderOrder = RENDER_ORDER;
        return { mesh, material, texture, canvas };
    }, [gl]);
    useEffect(() => () => {
        mesh.geometry.dispose();
        material.dispose();
        texture.dispose();
    }, [mesh, material, texture]);

    useLayoutEffect(() => {
        ScaleBarUtil.draw(canvas.getContext('2d')!, km, toFontFamily('serif'));
        texture.needsUpdate = true;
        invalidate();
    }, [canvas, texture, km]);

    useLayoutEffect(() => {
        const { nx, ny, places } = ScaleBarUtil.toGrid(scaleBar);
        const cap = GeoUtil.toSphereCapGeo(degS, 0);
        const vertexGeo = { ...cap };
        const positions = new Float32Array(places.length * 3);
        const uvs = new Float32Array(places.length * 2);
        const indices: number[] = [];
        const target = new Vector3();
        places.forEach(([lon, lat], index) => {
            const value = rasterData ? Math.max(TerrainUtil.toSurfaceValue(lon, lat, rasterData), GeoUtil.TERRAIN_SEA_LEVEL_VALUE) : GeoUtil.TERRAIN_SEA_LEVEL_VALUE;
            vertexGeo.scale = (cap.radius + OFF_H + GeoUtil.toTerrainHeight(value, reliefHeight)) / cap.radius;
            GeoUtil.toCapPosition(lon, lat, vertexGeo, target).toArray(positions, index * 3);
            const i = index % (nx + 1);
            const j = Math.floor(index / (nx + 1));
            uvs.set([i / nx, j / ny], index * 2);
            if (i < nx && j < ny) {
                const above = index + nx + 1;
                indices.push(index, index + 1, above + 1, index, above + 1, above);
            }
        });
        const geometry = new BufferGeometry();
        geometry.setAttribute('position', new BufferAttribute(positions, 3));
        geometry.setAttribute('uv', new BufferAttribute(uvs, 2));
        geometry.setIndex(indices);
        const previous = mesh.geometry;
        mesh.geometry = geometry;
        previous.dispose();
        invalidate();
    }, [mesh, scaleBar, degS, reliefHeight, rasterData]);

    useLayoutEffect(() => {
        material.color.set(look.color);
        material.opacity = look.opacity;
        invalidate();
    }, [material, look.color, look.opacity]);

    return <primitive object={mesh} />;

}

export default ScaleBarComponent;

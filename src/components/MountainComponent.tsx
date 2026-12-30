import { invalidate, useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { BufferAttribute, BufferGeometry, CanvasTexture, Color, FrontSide, LinearMipmapLinearFilter, Mesh, MeshBasicMaterial, Vector3 } from "three";
import { DayNightColorUtil } from "../utils/DayNightColorUtil";
import { GeoUtil } from "../utils/GeoUtil";
import { LineStencilUtil } from "../utils/LineStencilUtil";
import { MountainUtil, TMountain } from "../utils/MountainUtil";
import { SceneWorkUtil } from "../utils/SceneWorkUtil";
import { TerrainUtil } from "../utils/TerrainUtil";
import { TwilightShaderUtil } from "../utils/TwilightShaderUtil";
import { useElevationRaster } from "../utils/useElevationRaster";
import { IGroundPrintLook } from "./types/ISymbology";

export interface IMountainProps {
    look: IGroundPrintLook;
    instant: number;
    degS: number;
    /**
     * share of the terrain's relief, see GeoUtil.toTerrainHeight
     */
    reliefHeight: number;
    dayNight: boolean;
}

/**
 * height above the terrain surface, that of the names on the ground (see GroundNameComponent)
 */
const OFF_H = -0.0182;
/**
 * after the ground and its water, before all lines and names
 */
const RENDER_ORDER = 2.5;
/**
 * brightness kept on the night side, as for the names of the layers
 */
const NIGHT_FACTOR = 0.25;

/**
 * the mountains as on old maps, small drawings lying on the ground (see MountainUtil), one mesh for all of them
 * where signs overlap, the southern one covers what is behind it without a fill: it is drawn first and keeps its pixels in the stencil
 * drawn without the depth test, high terrain would cut through them, what is on the far side faces away and is not drawn anyway
 *
 * @author deprojected
 * @since 30.12.2026
 */
function MountainComponent(props: IMountainProps) {

    const { look, instant, degS, reliefHeight, dayNight } = props;
    const { km, color, opacity } = look;

    const gl = useThree(state => state.gl);
    const rasterData = useElevationRaster();

    const [mountains, setMountains] = useState<TMountain[]>();
    useEffect(() => {
        let cancelled = false;
        // a rendered frame waits for them
        const done = SceneWorkUtil.begin();
        MountainUtil.load().then(loaded => {
            if (!cancelled) {
                setMountains(loaded);
            }
        }).catch(e => console.error('failed to load the mountains', e)).finally(done);
        return () => {
            cancelled = true;
            done();
        };
    }, []);

    const { mesh, material, texture } = useMemo(() => {
        const canvas = document.createElement('canvas');
        canvas.width = MountainUtil.TEXTURE_WIDTH;
        canvas.height = MountainUtil.TEXTURE_HEIGHT;
        MountainUtil.draw(canvas.getContext('2d')!);
        const texture = new CanvasTexture(canvas);
        texture.minFilter = LinearMipmapLinearFilter;
        // seen at a slant towards the rim
        texture.anisotropy = gl.capabilities.getMaxAnisotropy();
        const material = new MeshBasicMaterial({ map: texture, vertexColors: true, transparent: true, depthWrite: false, depthTest: false, side: FrontSide, ...LineStencilUtil.toProps(LineStencilUtil.MOUNTAIN_REF) });
        material.onBeforeCompile = shader => {
            shader.fragmentShader = TwilightShaderUtil.replaceOnce(shader.fragmentShader, '#include <map_fragment>', /* glsl */`
    vec2 mountain = texture2D( map, vMapUv ).rg;
    if ( mountain.r < 0.4 ) discard;
    diffuseColor.a *= mountain.g;
`);
        };
        const mesh = new Mesh(new BufferGeometry(), material);
        mesh.frustumCulled = false;
        mesh.renderOrder = RENDER_ORDER;
        return { mesh, material, texture };
    }, [gl]);
    useEffect(() => () => {
        mesh.geometry.dispose();
        material.dispose();
        texture.dispose();
    }, [mesh, material, texture]);

    const grid = useMemo(() => {
        if (!mountains) {
            return undefined;
        }
        const { places, indices } = MountainUtil.toMesh(MountainUtil.toSigns(mountains, km));
        const vectors = new Float32Array(places.length * 3);
        places.forEach(([lon, lat], i) => {
            const { x, y, z } = GeoUtil.toUnitVector(lon, lat);
            vectors.set([x, y, z], i * 3);
        });
        return { places, indices: new Uint32Array(indices), uvs: Float32Array.from(places.flatMap(([, , u, v]) => [u, v])), vectors, colors: new Float32Array(places.length * 3) };
    }, [mountains, km]);

    useLayoutEffect(() => {
        if (!grid) {
            return;
        }
        const cap = GeoUtil.toSphereCapGeo(degS, 0);
        const vertexGeo = { ...cap };
        const positions = new Float32Array(grid.places.length * 3);
        const target = new Vector3();
        grid.places.forEach(([lon, lat], index) => {
            const value = rasterData ? Math.max(TerrainUtil.toSurfaceValue(lon, lat, rasterData), GeoUtil.TERRAIN_SEA_LEVEL_VALUE) : GeoUtil.TERRAIN_SEA_LEVEL_VALUE;
            vertexGeo.scale = (cap.radius + OFF_H + GeoUtil.toTerrainHeight(value, reliefHeight)) / cap.radius;
            GeoUtil.toCapPosition(lon, lat, vertexGeo, target).toArray(positions, index * 3);
        });
        const geometry = new BufferGeometry();
        geometry.setAttribute('position', new BufferAttribute(positions, 3));
        geometry.setAttribute('uv', new BufferAttribute(grid.uvs, 2));
        geometry.setAttribute('color', new BufferAttribute(grid.colors, 3));
        geometry.setIndex(new BufferAttribute(grid.indices, 1));
        const previous = mesh.geometry;
        mesh.geometry = geometry;
        previous.dispose();
        invalidate();
    }, [mesh, grid, degS, reliefHeight, rasterData]);

    // darkened on the night side
    useLayoutEffect(() => {
        if (!grid) {
            return;
        }
        const { r, g, b } = new Color(color);
        const base = new Float32Array(grid.colors.length).map((_, i) => i % 3 === 0 ? r : i % 3 === 1 ? g : b);
        if (dayNight) {
            DayNightColorUtil.applyVertexColors(instant, grid.vectors, base, grid.colors, NIGHT_FACTOR);
        } else {
            grid.colors.set(base);
        }
        const attribute = mesh.geometry.getAttribute('color');
        if (attribute) {
            attribute.needsUpdate = true;
        }
        invalidate();
    }, [mesh, grid, color, instant, dayNight, degS, reliefHeight, rasterData]);

    useLayoutEffect(() => {
        material.opacity = opacity;
        invalidate();
    }, [material, opacity]);

    return <primitive object={mesh} />;

}

export default MountainComponent;

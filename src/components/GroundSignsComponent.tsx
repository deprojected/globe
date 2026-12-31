import { invalidate } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { BufferAttribute, BufferGeometry, Color, FrontSide, Mesh, MeshBasicMaterial, Texture, Vector3 } from "three";
import { DayNightColorUtil } from "../utils/DayNightColorUtil";
import { GeoUtil } from "../utils/GeoUtil";
import { IGroundSignMesh, IMovingSignMesh, ISmokingSignMesh } from "../utils/GroundSignUtil";
import { LineStencilUtil } from "../utils/LineStencilUtil";
import { SmokeUtil } from "../utils/SmokeUtil";
import { TerrainUtil } from "../utils/TerrainUtil";
import { TwilightShaderUtil } from "../utils/TwilightShaderUtil";
import { useElevationRaster } from "../utils/useElevationRaster";
import { WaveUtil } from "../utils/WaveUtil";
import { IGroundPrintLook } from "./types/ISymbology";

export interface IGroundSignsProps {
    /**
     * moving or smoking ones or not is fixed once mounted
     */
    signs: IGroundSignMesh | IMovingSignMesh | ISmokingSignMesh;
    /**
     * the time of moving and smoking signs (see WaveUtil.toSeconds)
     */
    seconds?: number;
    texture: Texture;
    /**
     * glsl reading the texture ("texel"): what is covered by a sign, 0..1, and the ink on it, 0..1, fixed once mounted like the stencil and the order
     */
    covered: string;
    ink: string;
    stencilRef: number;
    renderOrder: number;
    look: Pick<IGroundPrintLook, 'color' | 'opacity'>;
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
 * brightness kept on the night side, as for the names of the layers
 */
const NIGHT_FACTOR = 0.25;

/**
 * drawings lying on the ground (see GroundSignUtil), one mesh for all of them
 * a drawing keeps the pixels it covers in the stencil, without a fill: later ones, and lines with the same stencil value, are left out there
 * drawn without the depth test, high terrain would cut through them, what is on the far side faces away and is not drawn anyway
 *
 * @author deprojected
 * @since 30.12.2026
 */
function GroundSignsComponent(props: IGroundSignsProps) {

    const { signs, seconds = 0, texture, covered, ink, stencilRef, renderOrder, look, instant, degS, reliefHeight, dayNight } = props;
    const { color, opacity } = look;

    const rasterData = useElevationRaster();

    const [{ mesh, material, uSeconds }] = useState(() => {
        const moving = 'phases' in signs;
        const smoking = 'plumes' in signs;
        const uSeconds = { value: 0 };
        const material = new MeshBasicMaterial({ map: texture, vertexColors: true, transparent: true, depthWrite: false, depthTest: false, side: FrontSide, ...LineStencilUtil.toProps(stencilRef) });
        material.onBeforeCompile = shader => {
            if (moving) {
                shader.uniforms.uSeconds = uSeconds;
                shader.vertexShader = TwilightShaderUtil.replaceOnce(shader.vertexShader, '#include <common>', `#include <common>\n${WaveUtil.VERTEX_PARS}`);
                shader.vertexShader = TwilightShaderUtil.replaceOnce(shader.vertexShader, '#include <uv_vertex>', `#include <uv_vertex>\n${WaveUtil.VERTEX_UV}`);
                shader.vertexShader = TwilightShaderUtil.replaceOnce(shader.vertexShader, '#include <begin_vertex>', `#include <begin_vertex>\n${WaveUtil.VERTEX_POSITION}`);
            }
            if (smoking) {
                shader.uniforms.uSeconds = uSeconds;
                shader.vertexShader = TwilightShaderUtil.replaceOnce(shader.vertexShader, '#include <common>', `#include <common>\n${SmokeUtil.VERTEX_PARS}`);
                shader.vertexShader = TwilightShaderUtil.replaceOnce(shader.vertexShader, '#include <begin_vertex>', `#include <begin_vertex>\n${SmokeUtil.VERTEX_MAIN}`);
                shader.fragmentShader = TwilightShaderUtil.replaceOnce(shader.fragmentShader, '#include <common>', `#include <common>\n${SmokeUtil.FRAGMENT_PARS}`);
            }
            shader.fragmentShader = TwilightShaderUtil.replaceOnce(shader.fragmentShader, '#include <map_fragment>', /* glsl */`
    vec4 texel = texture2D( map, vMapUv );
${smoking ? SmokeUtil.FRAGMENT_MAIN : ''}
    if ( ${covered} < 0.4 ) discard;
    diffuseColor.a *= ${ink};
`);
        };
        // the glsl is part of the program
        material.customProgramCacheKey = () => `${covered}|${ink}|${moving}|${smoking}`;
        const mesh = new Mesh(new BufferGeometry(), material);
        mesh.frustumCulled = false;
        mesh.renderOrder = renderOrder;
        return { mesh, material, uSeconds };
    });
    useEffect(() => () => {
        mesh.geometry.dispose();
        material.dispose();
    }, [mesh, material]);

    useLayoutEffect(() => {
        material.map = texture;
        invalidate();
    }, [material, texture]);

    useLayoutEffect(() => {
        // the uniform's object stays, the compiled material holds it
        // eslint-disable-next-line react-hooks/immutability
        uSeconds.value = seconds;
        invalidate();
    }, [uSeconds, seconds]);

    const grid = useMemo(() => {
        const { places, indices } = signs;
        const motion = 'phases' in signs ? { phases: Float32Array.from(signs.phases), bobDeg: signs.bobDeg } : undefined;
        const smoke = 'plumes' in signs ? { plumes: Float32Array.from(signs.plumes), phases: Float32Array.from(signs.plumePhases) } : undefined;
        const vectors = new Float32Array(places.length * 3);
        places.forEach(([lon, lat], i) => {
            const { x, y, z } = GeoUtil.toUnitVector(lon, lat);
            vectors.set([x, y, z], i * 3);
        });
        return { places, motion, smoke, indices: new Uint32Array(indices), uvs: Float32Array.from(places.flatMap(([, , u, v]) => [u, v])), vectors, colors: new Float32Array(places.length * 3) };
    }, [signs]);

    useLayoutEffect(() => {
        const cap = GeoUtil.toSphereCapGeo(degS, 0);
        const vertexGeo = { ...cap };
        const positions = new Float32Array(grid.places.length * 3);
        const target = new Vector3();
        const { motion, smoke } = grid;
        const bobs = new Float32Array(motion ? positions.length : 0);
        grid.places.forEach(([lon, lat], index) => {
            const value = rasterData ? Math.max(TerrainUtil.toSurfaceValue(lon, lat, rasterData), GeoUtil.TERRAIN_SEA_LEVEL_VALUE) : GeoUtil.TERRAIN_SEA_LEVEL_VALUE;
            vertexGeo.scale = (cap.radius + OFF_H + GeoUtil.toTerrainHeight(value, reliefHeight)) / cap.radius;
            GeoUtil.toCapPosition(lon, lat, vertexGeo, target).toArray(positions, index * 3);
            if (motion) {
                // away from the pole in the north, so it is not passed
                const way = lat > 0 ? -motion.bobDeg : motion.bobDeg;
                GeoUtil.toCapPosition(lon, lat + way, vertexGeo, target).toArray(bobs, index * 3);
                for (let i = index * 3; i < index * 3 + 3; i++) {
                    bobs[i] -= positions[i];
                }
            }
        });
        const geometry = new BufferGeometry();
        geometry.setAttribute('position', new BufferAttribute(positions, 3));
        geometry.setAttribute('uv', new BufferAttribute(grid.uvs, 2));
        geometry.setAttribute('color', new BufferAttribute(grid.colors, 3));
        if (motion) {
            geometry.setAttribute('aBob', new BufferAttribute(bobs, 3));
            geometry.setAttribute('aPhase', new BufferAttribute(motion.phases, 1));
        }
        if (smoke) {
            geometry.setAttribute('aPlume', new BufferAttribute(smoke.plumes, 2));
            geometry.setAttribute('aPlumePhase', new BufferAttribute(smoke.phases, 1));
        }
        geometry.setIndex(new BufferAttribute(grid.indices, 1));
        const previous = mesh.geometry;
        mesh.geometry = geometry;
        previous.dispose();
        invalidate();
    }, [mesh, grid, degS, reliefHeight, rasterData]);

    // darkened on the night side
    useLayoutEffect(() => {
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

export default GroundSignsComponent;

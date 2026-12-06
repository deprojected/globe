import { useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import { Color, FrontSide, Mesh, SRGBColorSpace, Texture, TextureLoader } from "three";
import { GeoUtil } from "../utils/GeoUtil";
import SphereCapComponent from "./SphereCapComponent";
import SphereWallComponent from "./SphereWallComponent";
import { IGlobeProps } from "./types/IGlobeProps";
import { LoadProgressUtil } from "../utils/LoadProgressUtil";
import { AssetUtil } from "../utils/AssetUtil";
import { TwilightShaderUtil } from "../utils/TwilightShaderUtil";

/**
 * the source images, loaded once
 */
interface ISourceMaps {
    color: Texture;
    elev: Texture;
    specular: Texture;
    night: Texture;
}

/**
 * id of the globe build step in the load progress (images loaded and mounted)
 */
const LOAD_ID_GLOBE = 'globe';

const loadTexture = (url: string): Promise<Texture> => {
    // downloaded through the load progress, so the loading indicator can show received bytes
    return LoadProgressUtil.withObjectUrl(url, objectUrl => new TextureLoader().loadAsync(objectUrl)).catch(e => {
        throw new Error(`failed to load texture ${url}: ${e?.message ?? e}`);
    });
};

/**
 * functional react component describing a globe
 *
 * @author deprojected
 * @since 06.10.2026
 */
function GlobeComponent(props: IGlobeProps) {

    const { instant, degS, completeCallback } = props;

    const { invalidate } = useThree();

    const meshRefLand = useRef<Mesh>(null); // land
    const meshRefNight = useRef<Mesh>(null); // night lights
    const meshRefClouds = useRef<Mesh>(null); // clouds
    const meshRefWall = useRef<Mesh>(null); // wall

    const [colorMapGroundC, setColorMapGroundC] = useState<Texture>();

    const [sourceMaps, setSourceMaps] = useState<ISourceMaps>();

    /**
     * day / night shading is computed in the shaders from the sun direction, a change of instant only updates this uniform
     */
    const twilightUniforms = useMemo(() => TwilightShaderUtil.createUniforms(GeoUtil.getSunDirection(instant)), []);
    const twilightColor = useMemo(() => TwilightShaderUtil.toMaterialProps('color', twilightUniforms), [twilightUniforms]);
    const twilightNight = useMemo(() => TwilightShaderUtil.toMaterialProps('night', twilightUniforms), [twilightUniforms]);
    const twilightSpecular = useMemo(() => TwilightShaderUtil.toMaterialProps('specular', twilightUniforms), [twilightUniforms]);

    /**
     * load all source images, the globe is only built once all of them are present
     */
    useEffect(() => {

        console.log('✨ building globe component (a)', props);

        let cancelled = false;
        let loaded: Texture[] = [];

        LoadProgressUtil.begin(LOAD_ID_GLOBE);
        Promise.all([
            loadTexture(AssetUtil.url('images/world.topo.bathy.200408.3x5400x2700.jpg')),
            loadTexture(AssetUtil.url('images/elev_merge.png')), // '/images/elevation_landsea.png', // 3840 / 1920
            loadTexture(AssetUtil.url('images/map_specular.png')),
            loadTexture(AssetUtil.url('images/night_land.jpg')),
        ]).then(([color, elev, specular, night]) => {
            loaded = [color, elev, specular, night];
            // images holding colors are sRGB encoded, elevation and specular hold data and stay linear
            color.colorSpace = SRGBColorSpace;
            night.colorSpace = SRGBColorSpace;
            if (cancelled) {
                loaded.forEach(t => t.dispose());
                return;
            }
            setSourceMaps({ color, elev, specular, night });
        }).catch(e => {
            console.error(e.message);
            LoadProgressUtil.end(LOAD_ID_GLOBE, e.message);
        });

        // new TextureLoader().load(
        //     '/images/clouds.png',
        //     (t) => setColorMapGroundC(t),
        //     (e) => console.log(e),
        //     (e) => console.error("failed to load colorMapGroundC")
        // );

        console.log('✨ building globe component (b)');

        return () => {
            cancelled = true;
            loaded.forEach(t => t.dispose());
        };

        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    /**
     * once the source images are present the globe mounts with them
     */
    useEffect(() => {

        if (!sourceMaps) {
            return;
        }

        console.log('⚙ updating globe component (sourceMaps)', sourceMaps);

        completeCallback();
        LoadProgressUtil.end(LOAD_ID_GLOBE);

        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [sourceMaps]);

    useEffect(() => {

        console.debug('⚙ updating globe component (instant)', instant);
        twilightUniforms.uSunDir.value.copy(GeoUtil.getSunDirection(instant));
        invalidate();

        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [instant]);

    const drawLandSea = !!sourceMaps;

    return (
        <group visible={true} receiveShadow={true}>

            {
                drawLandSea ? <mesh ref={meshRefLand} renderOrder={1} castShadow={true} receiveShadow={true} frustumCulled={false}>
                    <SphereCapComponent degS={degS} segW={GeoUtil.TERRAIN_SEGMENTS_LON} segH={GeoUtil.TERRAIN_SEGMENTS_LAT} offH={-0.01949} latA={90} latB={-90} />
                    <meshPhysicalMaterial
                        {...twilightColor}
                        visible={true}
                        map={sourceMaps.color}
                        displacementMap={sourceMaps.elev}
                        transparent={true}
                        depthTest={true}
                        side={FrontSide}
                        color={new Color(0xffffff)}
                        specularIntensity={0.00}
                        roughness={0.55}
                        reflectivity={0.75}
                        wireframe={false}
                        displacementScale={GeoUtil.TERRAIN_DISPLACEMENT_SCALE}
                    />
                </mesh> : null
            }
            {
                drawLandSea ? <mesh ref={meshRefNight} renderOrder={2} castShadow={false} receiveShadow={true} frustumCulled={false}>
                    <SphereCapComponent degS={degS} segW={360} segH={360} offH={-0.018} latA={90} latB={-90} />
                    <meshPhysicalMaterial
                        {...twilightNight}
                        visible={true}
                        // self-illuminated: the night lights must not depend on scene lighting (the night side receives no direct light, only ambient)
                        emissiveMap={sourceMaps.night}
                        emissive={new Color(0xffffff)}
                        emissiveIntensity={0.5}
                        displacementMap={sourceMaps.elev}
                        transparent={true}
                        depthTest={true}
                        // overlay only: writing depth would hide objects drawn later (i.e. geojson lines) under its coarser, slightly raised surface, even where it is fully transparent
                        depthWrite={false}
                        side={FrontSide}
                        color={new Color(0x000000)}
                        specularIntensity={0.00}
                        roughness={0.55}
                        reflectivity={0.75}
                        wireframe={false}
                        displacementScale={GeoUtil.TERRAIN_DISPLACEMENT_SCALE}
                    />
                </mesh> : null
            }
            {
                drawLandSea ? <mesh renderOrder={3} castShadow={false} receiveShadow={true} frustumCulled={false}>
                    <SphereCapComponent degS={degS} segW={360} segH={360} offH={0.000} latA={90} latB={-90} />
                    <meshPhysicalMaterial
                        {...twilightSpecular}
                        visible={true}
                        transparent={true}
                        opacity={0.25}
                        depthTest={true}
                        side={FrontSide}
                        color={'#1e1e49'}
                        specularIntensityMap={sourceMaps.specular}
                        specularIntensity={1.00}
                        roughness={0.40}
                        reflectivity={0.50}
                        wireframe={false}
                    />
                </mesh> : null
            }


            {
                colorMapGroundC ? <mesh ref={meshRefClouds} renderOrder={4} castShadow={false} receiveShadow={false} frustumCulled={false}>

                    <SphereCapComponent degS={degS} segW={180} segH={90} offH={0.03} latA={90} latB={-90} />
                    <meshPhysicalMaterial
                        visible={true}
                        map={colorMapGroundC}
                        transparent={true}
                        opacity={0.75}
                        depthTest={false}
                        side={FrontSide}
                        color={new Color(0xffffff)}
                        specularIntensity={1.00}
                        roughness={0.75}
                        reflectivity={0.75}
                        wireframe={false}
                    />
                </mesh> : null
            }

            <mesh ref={meshRefWall} renderOrder={2} castShadow={false} receiveShadow={false} frustumCulled={false}>
                <SphereWallComponent degS={degS} segW={360} segH={90} offH={0.023} latA={90} latB={-90} />
                <meshPhysicalMaterial
                    visible={true}
                    transparent={false}
                    opacity={1.0}
                    depthTest={true}
                    side={FrontSide}
                    color={new Color(0x111111)}
                    specularIntensity={1.00}
                    roughness={0.75}
                    reflectivity={0.75}
                    wireframe={false}
                />
            </mesh>

        </group>
    );

}

export default GlobeComponent;

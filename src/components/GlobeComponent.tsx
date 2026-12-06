import { useThree } from "@react-three/fiber";
import { useEffect, useRef, useState } from "react";
import { CanvasTexture, Color, DoubleSide, FrontSide, Mesh, MeshPhysicalMaterial, SRGBColorSpace, Texture, TextureLoader, Vector2 } from "three";
import { GeoUtil } from "../utils/GeoUtil";
import { ITerminatorPoints } from "../utils/ITerminatorPoints";
import SphereCapComponent from "./SphereCapComponent";
import SphereWallComponent from "./SphereWallComponent";
import { IGlobeProps } from "./types/IGlobeProps";
import { MeshTransmissionMaterial } from "@react-three/drei";
import { LoadProgressUtil } from "../utils/LoadProgressUtil";
import { AssetUtil } from "../utils/AssetUtil";

/**
 * width and height of the canvases the terminator shading is drawn into
 */
const CANVAS_W = 5400;
const CANVAS_H = 2700;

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
 * the textures derived from the source images, created once and redrawn in place whenever the instant changes
 */
interface IShadedMaps {
    color: CanvasTexture;
    specular: CanvasTexture;
    night: CanvasTexture;
}

/**
 * id of the globe build step in the load progress (images loaded, shaded and mounted)
 */
const LOAD_ID_GLOBE = 'globe';

const loadTexture = (url: string): Promise<Texture> => {
    // downloaded through the load progress, so the loading indicator can show received bytes
    return LoadProgressUtil.withObjectUrl(url, objectUrl => new TextureLoader().loadAsync(objectUrl)).catch(e => {
        throw new Error(`failed to load texture ${url}: ${e?.message ?? e}`);
    });
};

const createCanvas = (): HTMLCanvasElement => {
    const canvas = document.createElement('canvas');
    canvas.width = CANVAS_W;
    canvas.height = CANVAS_H;
    return canvas;
};

/**
 * functional react component describing a globe
 *
 * @author deprojected
 * @since 06.10.2026
 */
function GlobeComponent(props: IGlobeProps) {

    const { instant, degS, completeCallback } = props;

    const { gl, scene, invalidate } = useThree();

    const meshRefLand = useRef<Mesh>(null); // land
    const meshRefNight = useRef<Mesh>(null); // night lights
    const meshRefClouds = useRef<Mesh>(null); // clouds
    const meshRefWall = useRef<Mesh>(null); // wall

    const [colorMapGroundC, setColorMapGroundC] = useState<Texture>();

    const [sourceMaps, setSourceMaps] = useState<ISourceMaps>();
    const [shadedMaps, setShadedMaps] = useState<IShadedMaps>();

    // refs, so redraws triggered by instant changes always see the current values
    const sourceMapsRef = useRef<ISourceMaps>(undefined);
    const shadedMapsRef = useRef<IShadedMaps>(undefined);
    const instantRef = useRef<number>(instant);
    instantRef.current = instant;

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
            const _sourceMaps: ISourceMaps = { color, elev, specular, night };
            sourceMapsRef.current = _sourceMaps;
            setSourceMaps(_sourceMaps);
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
            sourceMapsRef.current = undefined;
        };

        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {

        console.debug('⚙ updating globe component (degS)', degS);

        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [degS]);

    /**
     * once the source images are present, create the canvases and textures (once), draw them and mount the globe
     */
    useEffect(() => {

        if (!sourceMaps) {
            return;
        }

        console.log('⚙ updating globe component (sourceMaps)', sourceMaps);

        const _shadedMaps: IShadedMaps = {
            color: new CanvasTexture(createCanvas()),
            specular: new CanvasTexture(createCanvas()),
            night: new CanvasTexture(createCanvas()),
        };
        // the shaded color map is a copy of the sRGB color image, the specular and night canvases are masks and stay linear
        _shadedMaps.color.colorSpace = SRGBColorSpace;
        shadedMapsRef.current = _shadedMaps;

        redrawShadows();

        // the meshes mount with the textures already set, so their shaders are compiled with map / alphaMap
        setShadedMaps(_shadedMaps);
        completeCallback(); // canvasRefColor.current
        LoadProgressUtil.end(LOAD_ID_GLOBE);

        return () => {
            shadedMapsRef.current = undefined;
            _shadedMaps.color.dispose();
            _shadedMaps.specular.dispose();
            _shadedMaps.night.dispose();
        };

        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [sourceMaps]);

    /**
     * redraw the terminator shading into the existing canvases
     * the canvas textures are reused and flagged for re-upload, no new canvases or textures are created
     */
    const redrawShadows = () => {

        const _sourceMaps = sourceMapsRef.current;
        const _shadedMaps = shadedMapsRef.current;
        if (!_sourceMaps || !_shadedMaps) {
            return;
        }

        const canvasColor = _shadedMaps.color.image as HTMLCanvasElement;
        const canvasSpecular = _shadedMaps.specular.image as HTMLCanvasElement;
        const canvasNight = _shadedMaps.night.image as HTMLCanvasElement;

        const ctxColor = canvasColor.getContext('2d');
        const ctxSpecular = canvasSpecular.getContext('2d');
        const ctxNight = canvasNight.getContext('2d');

        // the contexts are reused, so reset state that would otherwise carry over from the previous redraw
        [ctxColor, ctxSpecular, ctxNight].forEach(ctx => {
            ctx.globalCompositeOperation = 'source-over';
            ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
            ctx.beginPath();
        });

        ctxColor.drawImage(_sourceMaps.color.image as CanvasImageSource, 0, 0);
        ctxSpecular.drawImage(_sourceMaps.specular.image as CanvasImageSource, 0, 0);
        ctxNight.fillStyle = 'black';
        ctxNight.fillRect(0, 0, CANVAS_W, CANVAS_H);

        ctxColor.strokeStyle = 'white';
        ctxColor.lineWidth = 5;
        ctxSpecular.strokeStyle = 'white';
        ctxNight.strokeStyle = 'white';

        ctxColor.fillStyle = 'rgba(0, 0, 0, 0.10)';
        ctxSpecular.fillStyle = 'rgba(255, 255, 255, 0.33)';
        ctxNight.fillStyle = 'rgba(255, 255, 255, 0.10)';

        ctxSpecular.globalCompositeOperation = 'destination-out';

        // -12, -11, -10, -9, -8, -7, -6, -5, -4, -3, -2, -1, 0
        [-12, -11, -10, -9, -8, -7, -6, -5, -4, -3, -2, -1, 0].forEach(tOff => {

            const pointsT: ITerminatorPoints = GeoUtil.getTerminatorPoints(instantRef.current, 179.9, tOff);
            let pointsT1: Vector2[] = []

            for (let i = 0; i <= pointsT.points.length; i++) {
                const currPoint = pointsT.points[i % pointsT.points.length];
                const degLonA = -Math.atan2(currPoint.z, currPoint.x) * GeoUtil.RAD_TO_GRAD + 180;
                const degLatA = Math.asin(currPoint.y) * GeoUtil.RAD_TO_GRAD;
                const pxX = degLonA * CANVAS_W / 360;
                const pxY = CANVAS_H - ((degLatA + 90) * CANVAS_H / 180);
                pointsT1.push(new Vector2(pxX, pxY));
            }

            let xOffJumps = 0;
            let xOff = 0;
            let pointsT2: Vector2[] = [];
            for (let i = 0; i < pointsT1.length; i++) {
                const pointT1C = pointsT1[i % pointsT1.length];
                const pointT1P = pointsT1[i - 1];
                if (i > 0) {
                    if ((pointT1C.x - pointT1P.x) > 1350) {
                        // console.log(i, pointT1C.x, '->', pointT1P.x, pointT1C.x - pointT1P.x)
                        xOff -= 5400;
                        xOffJumps++;
                    }
                    if ((pointT1C.x - pointT1P.x) < -1350) {
                        // console.log(i, pointT1C.x, '+>', i, pointT1P.x, pointT1C.x - pointT1P.x)
                        xOff += 5400;
                        xOffJumps++;
                    }
                }
                pointsT2.push(new Vector2(pointT1C.x + xOff, pointT1C.y));
            }

            let pointsT3: Vector2[] = [];
            const xOffs: number[] = [0];
            if (xOffJumps == 1) {

                // the terminator spans all longitudes, so the night polygon is closed along the pole that is in darkness
                // sun over the southern hemisphere => north pole dark => top edge (y = 0)
                // sun over the northern hemisphere => south pole dark => bottom edge (y = CANVAS_H)
                pointsT1 = pointsT1.sort((a, b) => b.x - a.x);
                const yRaster = pointsT.orientation === 'south' ? 0 : CANVAS_H;
                pointsT3.push(new Vector2(0, yRaster));
                pointsT3.push(new Vector2(CANVAS_W, yRaster));
                pointsT3.push(new Vector2(CANVAS_W, pointsT1[0].y));
                pointsT3.push(...pointsT1);
                pointsT3.push(new Vector2(0, pointsT1[pointsT1.length - 1].y));
                pointsT3.push(new Vector2(0, yRaster));

            } else {
                pointsT3.push(...pointsT2);
                xOffs.push(-5400);
            }

            xOffs.forEach(xOff2 => {
                for (let i = 0; i < pointsT3.length; i++) {
                    const currPoint = pointsT3[i];
                    if (i == 0) {
                        ctxColor.moveTo(currPoint.x + xOff2, currPoint.y);
                    } else {
                        ctxColor.lineTo(currPoint.x + xOff2, currPoint.y);
                    }
                    ctxColor.lineTo(currPoint.x + xOff2, currPoint.y);
                    ctxSpecular.lineTo(currPoint.x + xOff2, currPoint.y);
                    ctxNight.lineTo(currPoint.x + xOff2, currPoint.y);
                }

            })
            // ctxColor.stroke();
            // ctxSpecular.stroke();
            ctxColor.fill();
            ctxSpecular.fill();
            ctxNight.fill();

        });

        _shadedMaps.color.needsUpdate = true;
        _shadedMaps.specular.needsUpdate = true;
        _shadedMaps.night.needsUpdate = true;

        invalidate();

        // materialRefGroundA.current.map.needsUpdate = true;
        // completeCallback(canvasRefSpecular.current);

    }

    useEffect(() => {

        console.log('⚙ updating globe component (instant)', instant);
        redrawShadows();

        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [instant]);

    const drawLandSea = !!(sourceMaps && shadedMaps);

    return (
        <group visible={true} receiveShadow={true}>

            {
                drawLandSea ? <mesh ref={meshRefLand} renderOrder={1} castShadow={true} receiveShadow={true} frustumCulled={false}>
                    <SphereCapComponent degS={degS} segW={GeoUtil.TERRAIN_SEGMENTS_LON} segH={GeoUtil.TERRAIN_SEGMENTS_LAT} offH={-0.01949} latA={90} latB={-90} />
                    <meshPhysicalMaterial
                        visible={true}
                        map={shadedMaps.color}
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
                        visible={true}
                        // self-illuminated: the night lights must not depend on scene lighting (the night side receives no direct light, only ambient)
                        emissiveMap={sourceMaps.night}
                        emissive={new Color(0xffffff)}
                        emissiveIntensity={0.5}
                        displacementMap={sourceMaps.elev}
                        alphaMap={shadedMaps.night}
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
                        visible={true}
                        transparent={true}
                        opacity={0.25}
                        depthTest={true}
                        side={FrontSide}
                        color={'#1e1e49'}
                        specularIntensityMap={shadedMaps.specular}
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

            {/* <mesh
                renderOrder={2}
                castShadow={false}
                receiveShadow={false}
                frustumCulled={false}
                scale={[1.40, 0.75, 1.40]}
                position={[0, -0.05, 0]}
            >
                <SphereCapComponent degS={179.9} segW={180} segH={90} offH={0.021} latA={90} latB={0} />
                <MeshTransmissionMaterial
                    // transparent={true}
                    // opacity={0.5}
                    visible={true}
                    transmissionSampler={false}
                    backside={false}
                    samples={20}
                    resolution={gl.capabilities.maxTextureSize}
                    transmission={1.0}
                    roughness={0.02}
                    thickness={0.05}
                    ior={1.1}
                    chromaticAberration={0.00}
                    anisotropy={0.01}
                    distortion={0.10}
                    distortionScale={0.10}
                    temporalDistortion={0.2}
                    clearcoat={0.25}
                    attenuationDistance={0.5}
                    attenuationColor={new Color("#ffffff")}
                    color={new Color("#ffffff")}
                    background={new Color("#333333")}
                />
            </mesh> */}

        </group>
    );

}

export default GlobeComponent;

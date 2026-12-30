import { useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import { AddEquation, AdditiveBlending, CanvasTexture, CustomBlending, Color, DataTexture, FrontSide, IUniform, Mesh, OneFactor, OneMinusDstColorFactor, RepeatWrapping, RGBAFormat, SRGBColorSpace, Texture, TextureLoader, Vector2 } from "three";
import { GeoUtil } from "../utils/GeoUtil";
import SphereCapComponent from "./SphereCapComponent";
import SphereWallComponent from "./SphereWallComponent";
import { IGlobeProps } from "./types/IGlobeProps";
import { LoadProgressUtil } from "../utils/LoadProgressUtil";
import { AssetUtil } from "../utils/AssetUtil";
import { JsonLoader } from "../utils/JsonLoader";
import { TwilightShaderUtil } from "../utils/TwilightShaderUtil";
import { ElevationUtil } from "../utils/ElevationUtil";
import { ReliefUtil } from "../utils/ReliefUtil";
import { AtmosphereShaderUtil } from "../utils/AtmosphereShaderUtil";
import { BufferFillUtil, IBufferFillEntry } from "../utils/BufferFillUtil";
import { TriangleFillUtil } from "../utils/TriangleFillUtil";
import { GroundFillUtil, TGroundFillContext } from "../utils/GroundFillUtil";
import { BaseStyleShaderUtil } from "../utils/BaseStyleShaderUtil";
import { GlossUtil } from "../utils/GlossUtil";
import { HypsometricUtil } from "../utils/HypsometricUtil";
import { WaterlineUtil } from "../utils/WaterlineUtil";
import { PaperUtil } from "../utils/PaperUtil";
import { DeviceUtil } from "../utils/DeviceUtil";
import { SceneWorkUtil } from "../utils/SceneWorkUtil";

/**
 * the source images, loaded once
 */
interface ISourceMaps {
    color: Texture;
    elev: Texture;
    relief: Texture;
    specular: Texture;
    night: Texture;
}

/**
 * id of the globe build step in the load progress (images loaded and mounted)
 */
const LOAD_ID_GLOBE = 'globe';

/**
 * strength of the relief shading at full shading (see IGlobeProps.reliefShading), 1 shades the slopes of the displaced terrain as they are (already exaggerated), 0.5 halves them
 */
const RELIEF_SCALE = 0.5;

/**
 * height of the water glint surface, sea level (elevation value 142 of 255) is at about 0
 * one elevation step is 0.035 / 255 (~0.00014), 0.0008 clears values up to 147, which covers the shallow water, higher values under the water mask are few (inland lakes above sea level)
 */
const WATER_OFF_H = 0.0008;

/**
 * offset of the terrain surface before displacement, puts sea level (elevation value 142 of 255) at about 0
 */
const TERRAIN_OFF_H = -0.01949;

/**
 * the longest side of the tints' texture, two bytes per pixel: that of the elevation image, half of it on touch devices
 */
const TINT_SIZE = 5400;
const TINT_SIZE_TOUCH = 2700;

/**
 * pause in milliseconds after a change of the fills before they are drawn again (a draw takes a few hundred milliseconds, see drawGroundFill)
 */
const FILL_DRAW_DELAY = 200;

const loadTexture = (url: string): Promise<Texture> => {
    // downloaded through the load progress, so the loading indicator can show received bytes
    return LoadProgressUtil.withObjectUrl(url, objectUrl => new TextureLoader().loadAsync(objectUrl)).catch(e => {
        throw new Error(`failed to load texture ${url}: ${e?.message ?? e}`);
    });
};

/**
 * the elevation image as the displacement map (8 bit, as the browser decodes it) and the relief normal map (from the full 16 bit samples)
 * downloaded and decoded once, shared with the readout (see ElevationUtil), both maps are made from the same bytes
 */
const loadElevation = async (maxTextureSize: number): Promise<[Texture, Texture]> => {
    try {
        const { blob, image } = await ElevationUtil.loadSource();
        const objectUrl = URL.createObjectURL(blob);
        try {
            const elev = await new TextureLoader().loadAsync(objectUrl);
            const start = performance.now();
            const relief = ReliefUtil.toNormalMap(image, GeoUtil.TERRAIN_DISPLACEMENT_SCALE, maxTextureSize);
            console.debug(`⛰ relief normal map ${relief.image.width} x ${relief.image.height} in ${(performance.now() - start).toFixed(0)} ms`);
            return [elev, relief];
        } finally {
            URL.revokeObjectURL(objectUrl);
        }
    } catch (e) {
        throw new Error(`failed to load elevation ${ElevationUtil.PATH}: ${e instanceof Error ? e.message : e}`, { cause: e });
    }
};

/**
 * functional react component describing a globe
 *
 * @author deprojected
 * @since 06.10.2026
 */
function GlobeComponent(props: IGlobeProps) {

    const { instant, degS, atmosphere, dayNight, gloss, reliefHeight, reliefShading, wash, washColor, grain, tints, waterlines, waterlineColor, waterlinesHatched, fillLayers, triangles, triangleFillOpacity, triangleFillColor, buffers, bufferFillOpacity, bufferFillColor, bufferFillFade, bufferFillFeature, completeCallback } = props;

    const { gl, invalidate } = useThree();

    const meshRefLand = useRef<Mesh>(null); // land
    const meshRefClouds = useRef<Mesh>(null); // clouds
    const meshRefWall = useRef<Mesh>(null); // wall

    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- the setter is used by the commented out loader of colorMapGroundC
    const [colorMapGroundC, setColorMapGroundC] = useState<Texture>();

    const [sourceMaps, setSourceMaps] = useState<ISourceMaps>();

    /**
     * day / night shading and the darkening of solar eclipses are computed in the shaders from the sun and the moon, a change of instant only updates these uniforms
     * all uniforms here are states, not memos: the compiled material holds on to them, memos are created anew when the dev server swaps code in an open page, and the globe would not follow any change from then on
     */
    const [twilightUniforms] = useState(() => TwilightShaderUtil.createUniforms(instant));
    const twilightLand = useMemo(() => TwilightShaderUtil.toMaterialProps(['color', 'lights', 'glow'], twilightUniforms), [twilightUniforms]);
    const twilightWater = useMemo(() => TwilightShaderUtil.toMaterialProps('specular', twilightUniforms), [twilightUniforms]);

    const reliefScale = useMemo(() => new Vector2(RELIEF_SCALE * reliefShading, RELIEF_SCALE * reliefShading), [reliefShading]);

    const [atmosphereUniforms] = useState(() => AtmosphereShaderUtil.createUniforms(twilightUniforms));
    // the air reaches higher as the relief grows, so the flights and the wind stay inside it
    const atmosphereHeight = AtmosphereShaderUtil.toHeight(reliefHeight);
    const atmosphereParameters = useMemo(() => AtmosphereShaderUtil.toMaterialParameters(atmosphereUniforms), [atmosphereUniforms]);
    // the terrain adds the haze of the air in front of it to itself, so mountains at the rim are not covered by the air behind them
    const atmosphereLand = useMemo(() => AtmosphereShaderUtil.toTerrainMaterialProps(twilightLand, atmosphereUniforms, TERRAIN_OFF_H), [twilightLand, atmosphereUniforms]);

    /**
     * the polygon fills of the geojson layers, drawn into a texture the land blends over its colors (see GroundFillUtil)
     * a transparent pixel while there are none, the canvas (32 MB at 4096, see GroundFillUtil.WIDTH_LARGE) is only created once a fill is shown
     * the scratch canvas of the same size only exists while drawing, it is released after each draw
     */
    const [groundFillEmpty] = useState(() => {
        const empty = new DataTexture(new Uint8Array(4), 1, 1, RGBAFormat);
        empty.needsUpdate = true;
        return empty;
    });
    const [groundFillUniform] = useState<IUniform<Texture>>(() => ({ value: groundFillEmpty }));
    const groundFillCanvas = useRef<{ texture: CanvasTexture, width: number, height: number, context: TGroundFillContext }>(undefined);
    /**
     * the wash of the color image (see BaseStyleShaderUtil), uniforms only, a change does not recompile
     */
    const [baseStyleUniforms] = useState(() => BaseStyleShaderUtil.createUniforms());
    /**
     * the ground colored by its elevation (see HypsometricUtil), its texture is made when the tints are first shown
     */
    const [tintUniforms] = useState(() => HypsometricUtil.createUniforms());
    const [tintMap, setTintMap] = useState<Texture>();
    const tinted = tints > 0;
    useEffect(() => {
        if (!tinted || tintMap || !sourceMaps) {
            return;
        }
        let cancelled = false;
        // a rendered frame waits for it
        const done = SceneWorkUtil.begin();
        ElevationUtil.loadSource().then(({ image }) => {
            if (!cancelled) {
                const start = performance.now();
                const size = DeviceUtil.toTextureSize(TINT_SIZE, TINT_SIZE_TOUCH, gl.capabilities.maxTextureSize);
                const texture = HypsometricUtil.toTexture(image, sourceMaps.specular.image as HTMLImageElement, size);
                texture.anisotropy = gl.capabilities.getMaxAnisotropy();
                console.debug(`⛰ elevation tints ${texture.image.width} x ${texture.image.height} in ${(performance.now() - start).toFixed(0)} ms`);
                // at once, not with the next render, as a frame may be captured right after done
                tintUniforms.uTintMap.value = texture;
                tintUniforms.uTintOpacity.value = tints;
                setTintMap(texture);
                invalidate();
            }
        }).catch(e => console.error('failed to color the ground by its elevation', e)).finally(done);
        return () => {
            cancelled = true;
            done();
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [tinted, tintMap, sourceMaps]);
    useEffect(() => {
        tintUniforms.uTintOpacity.value = tintMap ? tints : 0;
        invalidate();
    }, [tints, tintMap, tintUniforms, invalidate]);
    useEffect(() => {
        return () => tintMap?.dispose();
    }, [tintMap]);
    /**
     * the waterlines along the coasts (see WaterlineUtil), their image is downloaded when they are first shown
     */
    const [waterlineUniforms] = useState(() => WaterlineUtil.createUniforms());
    const [waterlineMap, setWaterlineMap] = useState<Texture>();
    const hasWaterlines = waterlines > 0;
    useEffect(() => {
        if (!hasWaterlines || waterlineMap) {
            return;
        }
        let cancelled = false;
        // a rendered frame waits for it
        const done = SceneWorkUtil.begin();
        loadTexture(AssetUtil.url(WaterlineUtil.PATH)).then(texture => {
            if (cancelled) {
                texture.dispose();
                return;
            }
            WaterlineUtil.prepareTexture(texture, gl.capabilities.getMaxAnisotropy());
            // at once, as with the tints
            waterlineUniforms.uWaterlineMap.value = texture;
            waterlineUniforms.uWaterlineOpacity.value = waterlines;
            setWaterlineMap(texture);
            invalidate();
        }).catch(e => console.error('failed to draw the waterlines', e)).finally(done);
        return () => {
            cancelled = true;
            done();
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [hasWaterlines, waterlineMap]);
    useEffect(() => {
        waterlineUniforms.uWaterlineOpacity.value = waterlineMap ? waterlines : 0;
        waterlineUniforms.uWaterlineColor.value.setHex(waterlineColor);
        invalidate();
    }, [waterlines, waterlineColor, waterlineMap, waterlineUniforms, invalidate]);
    useEffect(() => {
        return () => waterlineMap?.dispose();
    }, [waterlineMap]);
    /**
     * the hatching in their place starts at the land, a mask of it is drawn when it is first shown
     */
    const [landMap, setLandMap] = useState<Texture>();
    const isHatched = hasWaterlines && waterlinesHatched;
    useEffect(() => {
        if (!isHatched || landMap) {
            return;
        }
        let cancelled = false;
        const done = SceneWorkUtil.begin();
        new JsonLoader().load(AssetUtil.url('images/custom.geo6.json')).then(countries => {
            if (cancelled) {
                return;
            }
            const start = performance.now();
            const width = DeviceUtil.toTextureSize(GroundFillUtil.WIDTH_LARGE, GroundFillUtil.WIDTH_SMALL, gl.capabilities.maxTextureSize);
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = width / 2;
            const land = WaterlineUtil.drawLand(canvas.getContext('2d', { willReadFrequently: true })!, countries, width, width / 2);
            // released at once, not with the next garbage collection
            canvas.width = canvas.height = 0;
            const texture = WaterlineUtil.toLandTexture(land, width, width / 2, gl.capabilities.getMaxAnisotropy());
            console.debug(`⚙ land for the hatching ${width} x ${width / 2} in ${(performance.now() - start).toFixed(0)} ms`);
            waterlineUniforms.uLandMap.value = texture;
            waterlineUniforms.uHatched.value = 1;
            setLandMap(texture);
            invalidate();
        }).catch(e => console.error('failed to draw the hatched coasts', e)).finally(done);
        return () => {
            cancelled = true;
            done();
        };
    }, [isHatched, landMap, waterlineUniforms, gl, invalidate]);
    useEffect(() => {
        waterlineUniforms.uHatched.value = waterlinesHatched && landMap ? 1 : 0;
        invalidate();
    }, [waterlinesHatched, landMap, waterlineUniforms, invalidate]);
    useEffect(() => {
        return () => landMap?.dispose();
    }, [landMap]);
    /**
     * the paper grain (see PaperUtil), its noise is made when it is first shown
     */
    const [paperUniforms] = useState(() => PaperUtil.createUniforms());
    const hasNoise = useRef(false);
    useEffect(() => {
        if (grain > 0 && !hasNoise.current) {
            hasNoise.current = true;
            const start = performance.now();
            paperUniforms.uGrainMap.value.dispose();
            paperUniforms.uGrainMap.value = PaperUtil.toTexture();
            console.debug(`⚙ paper grain in ${(performance.now() - start).toFixed(0)} ms`);
        }
        paperUniforms.uGrain.value = grain;
        invalidate();
    }, [grain, paperUniforms, invalidate]);
    useEffect(() => {
        return () => paperUniforms.uGrainMap.value.dispose();
    }, [paperUniforms]);
    /**
     * the fill of the triangles (see TriangleFillUtil), uniforms only too
     */
    const [triangleFillUniforms] = useState(() => TriangleFillUtil.createUniforms());
    useEffect(() => {
        TriangleFillUtil.updateTriangles(triangleFillUniforms, (triangles ?? []).filter(t => t.visible));
        invalidate();
    }, [triangles, triangleFillUniforms, invalidate]);
    useEffect(() => {
        triangleFillUniforms.uTriangleOpacity.value = triangleFillOpacity;
        triangleFillUniforms.uTriangleColor.value.setHex(triangleFillColor);
        invalidate();
    }, [triangleFillOpacity, triangleFillColor, triangleFillUniforms, invalidate]);
    useEffect(() => {
        TriangleFillUtil.updateCurvature(triangleFillUniforms, degS);
        invalidate();
    }, [degS, triangleFillUniforms, invalidate]);
    useEffect(() => {
        return () => triangleFillUniforms.uTriangleSides.value.dispose();
    }, [triangleFillUniforms]);
    /**
     * the fill of the geodetic buffers (see BufferFillUtil), uniforms only too
     * its maps are only made for what is filled, and again when a ring changes, not when a buffer is renamed
     */
    const [bufferFillUniforms] = useState(() => BufferFillUtil.createUniforms());
    const bufferFillEntries = useRef<IBufferFillEntry[]>([]);
    const bufferFilled = bufferFillOpacity > 0;
    const bufferFillKey = bufferFilled ? (buffers ?? []).filter(b => b.visible).map(b => `${b.id}:${b.radiiKm.join(',')}`).join('|') : '';
    useEffect(() => {
        const start = performance.now();
        const rings = bufferFilled ? BufferFillUtil.toRings(buffers ?? [], bufferFillFade, bufferFillFeature) : [];
        bufferFillEntries.current = BufferFillUtil.updateRings(bufferFillUniforms, rings, bufferFillEntries.current);
        if (rings.length > 0) {
            console.debug(`⚙ buffer fill, ${rings.length} rings, ${bufferFillEntries.current.length} maps in ${(performance.now() - start).toFixed(0)} ms`);
        }
        invalidate();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [bufferFillKey, bufferFillFade, bufferFillFeature, bufferFillUniforms, invalidate]);
    useEffect(() => {
        bufferFillUniforms.uBufferOpacity.value = bufferFillOpacity;
        bufferFillUniforms.uBufferColor.value.setHex(bufferFillColor);
        invalidate();
    }, [bufferFillOpacity, bufferFillColor, bufferFillUniforms, invalidate]);
    useEffect(() => {
        return () => BufferFillUtil.dispose(bufferFillUniforms);
    }, [bufferFillUniforms]);
    /**
     * how dark the washed base is, the gloss is softened on a dark one (see GlossUtil)
     */
    const washDarkness = BaseStyleShaderUtil.toDarkness(wash, washColor);
    const groundLand = useMemo(() => ({
        ...atmosphereLand,
        onBeforeCompile: (shader: Parameters<typeof atmosphereLand.onBeforeCompile>[0]) => {
            atmosphereLand.onBeforeCompile(shader);
            // first, so its code runs last, the grain lies over all that is drawn into the ground
            PaperUtil.patchTerrainShader(shader, paperUniforms);
            // before the ground fill, so its code runs after it, the lines lie over the fills
            WaterlineUtil.patchTerrainShader(shader, waterlineUniforms);
            GroundFillUtil.patchTerrainShader(shader, groundFillUniform);
            // after the ground fill, so their code runs before the fills, the wash before the tints
            HypsometricUtil.patchTerrainShader(shader, tintUniforms);
            BaseStyleShaderUtil.patchTerrainShader(shader, baseStyleUniforms);
            TriangleFillUtil.patchTerrainShader(shader, triangleFillUniforms, TERRAIN_OFF_H);
            BufferFillUtil.patchTerrainShader(shader, bufferFillUniforms);
        },
        customProgramCacheKey: () => `${atmosphereLand.customProgramCacheKey()}-paper-waterlines-groundfill-tints-basestyle-trianglefill-bufferfill`,
    }), [atmosphereLand, paperUniforms, waterlineUniforms, groundFillUniform, tintUniforms, baseStyleUniforms, triangleFillUniforms, bufferFillUniforms]);

    /**
     * the environment the gloss reflects, created when the gloss is first switched on
     */
    const [glossEnvironment, setGlossEnvironment] = useState<Texture>();
    useEffect(() => {
        if (gloss && !glossEnvironment) {
            setGlossEnvironment(GlossUtil.createEnvironment(gl));
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [gloss]);
    useEffect(() => {
        return () => glossEnvironment?.dispose();
    }, [glossEnvironment]);

    useEffect(() => {
        baseStyleUniforms.uWash.value = wash;
        baseStyleUniforms.uWashColor.value.setHex(washColor);
        // the air takes on the wash color as far as the wash goes
        const airColors = AtmosphereShaderUtil.toAirColors(wash, washColor);
        atmosphereUniforms.uDayColor.value.copy(airColors.day);
        atmosphereUniforms.uDuskColor.value.copy(airColors.dusk);
        invalidate();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [wash, washColor, atmosphereUniforms]);

    /**
     * the fills are drawn again only when this changes (see GroundFillUtil.toDrawKey), the layers drawn are the latest
     */
    const fillDrawKey = useMemo(() => GroundFillUtil.toDrawKey(fillLayers ?? []), [fillLayers]);
    const fillLayersRef = useRef(fillLayers);
    fillLayersRef.current = fillLayers;

    const drawGroundFill = () => {

        const layers = fillLayersRef.current ?? [];
        if (!layers.some(GroundFillUtil.isFilled) && !groundFillCanvas.current) {
            return;
        }
        // drawn on the cpu (willReadFrequently keeps the canvases out of the gpu): wide bands along detailed borders take the gpu seconds to draw, long enough for the driver to reset and the webgl context to be lost
        // on the cpu they take a few hundred milliseconds, so changes are drawn after a short pause (see FILL_DRAW_DELAY)
        const toCanvas = (width: number) => {
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = width / 2;
            const context = canvas.getContext('2d', { willReadFrequently: true });
            return context ? { canvas, context } : undefined;
        };
        if (!groundFillCanvas.current) {
            // the largest size the GPU takes, smaller if the browser refuses a canvas that large (it limits their area, i.e. on mobile devices)
            let width = 0;
            let main: ReturnType<typeof toCanvas>;
            let scratch: ReturnType<typeof toCanvas>;
            for (const w of GroundFillUtil.toWidths(gl.capabilities.maxTextureSize)) {
                main = toCanvas(w);
                scratch = main && toCanvas(w);
                if (main && scratch) {
                    width = w;
                    break;
                }
            }
            if (!main || !scratch) {
                console.warn('ground fill: no canvas available, fills are not drawn');
                return;
            }
            console.debug(`⚙ ground fill texture ${width} x ${width / 2}`);
            const texture = new CanvasTexture(main.canvas);
            texture.colorSpace = SRGBColorSpace;
            // premultiplied, so the transparent surroundings of a fill do not darken its edges in the mipmaps
            texture.premultiplyAlpha = true;
            // the fills continue across the antimeridian
            texture.wrapS = RepeatWrapping;
            texture.anisotropy = gl.capabilities.getMaxAnisotropy();
            groundFillCanvas.current = { texture, width, height: width / 2, context: main.context };
            scratch.canvas.width = 0;
            scratch.canvas.height = 0;
        }

        const { texture, width, height, context } = groundFillCanvas.current;
        // the scratch canvas only for this draw, released afterwards (zero size frees its memory)
        const scratch = toCanvas(width);
        if (!scratch) {
            console.warn('ground fill: no scratch canvas available, fills are not drawn');
            return;
        }
        const start = performance.now();
        try {
            GroundFillUtil.draw(context, scratch.context, layers, width, height);
        } finally {
            scratch.canvas.width = 0;
            scratch.canvas.height = 0;
        }
        console.debug(`⚙ ground fill ${layers.filter(GroundFillUtil.isFilled).length} layers in ${(performance.now() - start).toFixed(0)} ms`);
        texture.needsUpdate = true;
        groundFillUniform.value = texture;
        invalidate();

    };

    useEffect(() => {
        // the first fills at once, changes after a pause, so typing a value (i.e. 3, 30, 300) draws once
        if (!groundFillCanvas.current) {
            drawGroundFill();
            return;
        }
        const timeout = window.setTimeout(drawGroundFill, FILL_DRAW_DELAY);
        return () => window.clearTimeout(timeout);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [fillDrawKey]);

    useEffect(() => {
        return () => {
            groundFillCanvas.current?.texture.dispose();
            groundFillEmpty.dispose();
        };
    }, [groundFillEmpty]);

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
            loadElevation(gl.capabilities.maxTextureSize),
            loadTexture(AssetUtil.url('images/map_specular.png')),
            loadTexture(AssetUtil.url('images/night_land.jpg')),
        ]).then(([color, [elev, relief], specular, night]) => {
            loaded = [color, elev, relief, specular, night];
            // images holding colors are sRGB encoded, elevation and specular hold data and stay linear
            color.colorSpace = SRGBColorSpace;
            night.colorSpace = SRGBColorSpace;
            // anisotropic filtering keeps the textures sharp where the surface is seen at a flat angle (near the globe's edge, flattened globe)
            // the elevation is only read for the displacement in the vertex shader, where it does not apply
            const anisotropy = gl.capabilities.getMaxAnisotropy();
            [color, relief, specular, night].forEach(t => t.anisotropy = anisotropy);
            console.debug(`🔍 texture anisotropy ${anisotropy}`);
            if (cancelled) {
                loaded.forEach(t => t.dispose());
                return;
            }
            setSourceMaps({ color, elev, relief, specular, night });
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

        const sphereCapGeo = GeoUtil.toSphereCapGeo(degS, atmosphereHeight);
        atmosphereUniforms.uAirHeight.value = atmosphereHeight;
        atmosphereUniforms.uAirDensity.value = AtmosphereShaderUtil.toDensity(atmosphereHeight);
        atmosphereUniforms.uInvRadius.value = 1 / (sphereCapGeo.radius * sphereCapGeo.scale);
        atmosphereUniforms.uEdgeFade.value = AtmosphereShaderUtil.toEdgeFade(degS);
        atmosphereUniforms.uArcToEdge.value = sphereCapGeo.radius * sphereCapGeo.scale * sphereCapGeo.degS * GeoUtil.GRAD_TO_RAD;
        invalidate();

        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [degS, atmosphereHeight]);

    useEffect(() => {

        atmosphereUniforms.uAtmosphere.value = atmosphere ? 1 : 0;
        invalidate();

        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [atmosphere]);

    useEffect(() => {

        twilightUniforms.uDayNight.value = dayNight ? 1 : 0;
        invalidate();

        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [dayNight]);

    useEffect(() => {

        console.debug('⚙ updating globe component (instant)', instant);
        TwilightShaderUtil.updateUniforms(twilightUniforms, instant);
        invalidate();

        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [instant]);

    const drawLandSea = !!sourceMaps;

    return (
        <group visible={true} receiveShadow={true}>

            {
                drawLandSea ? <mesh ref={meshRefLand} renderOrder={1} castShadow={true} receiveShadow={true} frustumCulled={false}>
                    <SphereCapComponent degS={degS} segW={GeoUtil.TERRAIN_SEGMENTS_LON} segH={GeoUtil.TERRAIN_SEGMENTS_LAT} offH={TERRAIN_OFF_H} latA={90} latB={-90} />
                    <meshPhysicalMaterial
                        {...groundLand}
                        visible={true}
                        map={sourceMaps.color}
                        // the displaced terrain keeps the sphere's normals, the relief normal map shades its slopes
                        normalMap={sourceMaps.relief}
                        normalScale={reliefScale}
                        // night lights, self-illuminated (the night side receives no direct light), faded in by the twilight 'lights' term
                        emissiveMap={sourceMaps.night}
                        emissive={new Color(0xffffff)}
                        emissiveIntensity={0.35}
                        displacementMap={sourceMaps.elev}
                        transparent={true}
                        depthTest={true}
                        side={FrontSide}
                        color={new Color(0xffffff)}
                        // no specular reflection: where there is water this surface is the seafloor, the glint is drawn by the water surface below
                        specularIntensity={0.00}
                        roughness={0.55}
                        reflectivity={0.75}
                        wireframe={false}
                        // scaled around sea level, so the coasts stay where they are (see GeoUtil.toTerrainHeight)
                        displacementScale={GeoUtil.TERRAIN_DISPLACEMENT_SCALE * reliefHeight}
                        displacementBias={GeoUtil.toTerrainHeight(0, reliefHeight)}
                    />
                </mesh> : null
            }
            {
                // the water surface at sea level, smooth and not shadowed by the seafloor relief below it
                // it adds the sun glint only: black diffuse color with additive blending leaves the colors below unchanged
                // drawn before the lines (borders, terminator and flight routes use 3, the graticule 5): lines write depth, the glint would be missing under lines drawn before it, which then show dark on the bright glint
                // slightly above sea level: the 8 bit displacement puts shallow banks (Bahamas, Sunda shelf, ...) at or one to four steps above sea level (one step is ~0.00014)
                // at offH 0 the depth test hid the glint there in patches, raised it clears them, on land the water mask keeps the glint off anyway
                drawLandSea ? <mesh renderOrder={2} castShadow={false} receiveShadow={true} frustumCulled={false}>
                    <SphereCapComponent degS={degS} segW={360} segH={360} offH={WATER_OFF_H} latA={90} latB={-90} />
                    <meshPhysicalMaterial
                        {...twilightWater}
                        visible={true}
                        transparent={true}
                        blending={AdditiveBlending}
                        depthTest={true}
                        depthWrite={false}
                        side={FrontSide}
                        color={new Color(0x000000)}
                        // the alpha of the specular image is a water mask (1 on water, about 0.27 on antarctic ice, 0 on land)
                        specularIntensityMap={sourceMaps.specular}
                        // none in even light without the gloss, the lamp would shine on paper
                        specularIntensity={dayNight || gloss ? 1.00 : 0.00}
                        roughness={0.40}
                        reflectivity={0.50}
                        wireframe={false}
                    />
                </mesh> : null
            }
            {
                // the atmosphere, a thin shell above the surface, see AtmosphereShaderUtil
                // drawn only where there is no terrain (stencil), the terrain adds its own haze
                // after the water glint, before the lines, so lines stay crisp on top of the haze
                // a toggleable layer, hidden rather than unmounted like the other layers
                drawLandSea ? <mesh visible={atmosphere} renderOrder={2.5} castShadow={false} receiveShadow={false} frustumCulled={false}>
                    <SphereCapComponent degS={degS} segW={360} segH={180} offH={atmosphereHeight} latA={90} latB={-90} />
                    <shaderMaterial {...atmosphereParameters} />
                </mesh> : null
            }


            {
                // the gloss, a clear coat at sea level reflecting the environment (see GlossUtil), black, so it only adds its highlights
                // drawn after the ground, its lines and names, so the highlights lie over them too
                // screen blending (below + coat * (1 - below)): the coat is tone mapped on its own, simply added its highlights would be far too bright on a bright base, screened they add less the brighter it is and never exceed white
                drawLandSea && gloss && glossEnvironment ? <mesh renderOrder={GlossUtil.RENDER_ORDER} castShadow={false} receiveShadow={false} frustumCulled={false}>
                    <SphereCapComponent degS={degS} segW={360} segH={180} offH={WATER_OFF_H} latA={90} latB={-90} />
                    <meshPhysicalMaterial
                        onBeforeCompile={GlossUtil.patchCoatShader}
                        transparent={true}
                        blending={CustomBlending}
                        blendEquation={AddEquation}
                        blendSrc={OneMinusDstColorFactor}
                        blendDst={OneFactor}
                        depthTest={true}
                        depthWrite={false}
                        side={FrontSide}
                        color={new Color(0x000000)}
                        specularIntensity={0.00}
                        roughness={1.00}
                        clearcoat={GlossUtil.toClearcoat(washDarkness)}
                        clearcoatRoughness={GlossUtil.toClearcoatRoughness(washDarkness)}
                        envMap={glossEnvironment}
                        envMapIntensity={GlossUtil.toEnvironmentIntensity(washDarkness)}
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

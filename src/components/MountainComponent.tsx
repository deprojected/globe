import { useThree } from "@react-three/fiber";
import { useEffect, useMemo, useState } from "react";
import { CanvasTexture, LinearMipmapLinearFilter } from "three";
import { LineStencilUtil } from "../utils/LineStencilUtil";
import { MountainUtil, TMountain, TVolcano } from "../utils/MountainUtil";
import { SceneWorkUtil } from "../utils/SceneWorkUtil";
import { WaveUtil } from "../utils/WaveUtil";
import GroundSignsComponent from "./GroundSignsComponent";
import { IMountainLook } from "./types/ISymbology";

export interface IMountainProps {
    look: IMountainLook;
    instant: number;
    /**
     * the frame of the key sequence shown, the smoke of the volcanoes moves with it, see ISceneProps.frame
     */
    frame?: number;
    degS: number;
    /**
     * share of the terrain's relief, see GeoUtil.toTerrainHeight
     */
    reliefHeight: number;
    dayNight: boolean;
}

/**
 * after the ground and its water, before all lines and names
 */
const RENDER_ORDER = 2.5;

/**
 * the mountains and volcanoes as on old maps, small drawings lying on the ground (see MountainUtil), the volcanoes with moving smoke (see SmokeUtil)
 * where signs overlap, the southern one covers what is behind it: it is drawn first and keeps its pixels (see GroundSignsComponent)
 *
 * @author deprojected
 * @since 30.12.2026
 */
function MountainComponent(props: IMountainProps) {

    const { look, instant, frame, degS, reliefHeight, dayNight } = props;
    const { km, motion } = look;

    const gl = useThree(state => state.gl);

    const [places, setPlaces] = useState<{ mountains: TMountain[], volcanoes: TVolcano[] }>();
    useEffect(() => {
        let cancelled = false;
        // a rendered frame waits for them
        const done = SceneWorkUtil.begin();
        // both at once, the mountains make room for the volcanoes, without which they are still drawn
        const volcanoesLoaded = MountainUtil.loadVolcanoes().catch((e): TVolcano[] => {
            console.error('failed to load the volcanoes', e);
            return [];
        });
        Promise.all([MountainUtil.load(), volcanoesLoaded]).then(([mountains, volcanoes]) => {
            if (!cancelled) {
                setPlaces({ mountains, volcanoes });
            }
        }).catch(e => console.error('failed to load the mountains', e)).finally(done);
        return () => {
            cancelled = true;
            done();
        };
    }, []);

    const texture = useMemo(() => {
        const canvas = document.createElement('canvas');
        canvas.width = MountainUtil.TEXTURE_WIDTH;
        canvas.height = MountainUtil.TEXTURE_HEIGHT;
        MountainUtil.draw(canvas.getContext('2d')!);
        const texture = new CanvasTexture(canvas);
        texture.minFilter = LinearMipmapLinearFilter;
        // seen at a slant towards the rim
        texture.anisotropy = gl.capabilities.getMaxAnisotropy();
        return texture;
    }, [gl]);
    useEffect(() => () => texture.dispose(), [texture]);

    const signs = useMemo(() => places ? MountainUtil.toMesh(MountainUtil.toSigns(places.mountains, km, places.volcanoes)) : undefined, [places, km]);

    return signs ? <GroundSignsComponent signs={signs} seconds={WaveUtil.toSeconds(frame, motion)} texture={texture} covered="texel.r" ink="texel.g" stencilRef={LineStencilUtil.MOUNTAIN_REF} renderOrder={RENDER_ORDER} look={look} instant={instant} degS={degS} reliefHeight={reliefHeight} dayNight={dayNight} /> : null;

}

export default MountainComponent;

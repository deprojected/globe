import { useThree } from "@react-three/fiber";
import { useEffect, useMemo, useState } from "react";
import { CanvasTexture, LinearMipmapLinearFilter, RedFormat, RepeatWrapping, Texture, TextureLoader } from "three";
import { AssetUtil } from "../utils/AssetUtil";
import { CreatureUtil, IShownPrint } from "../utils/CreatureUtil";
import { ILandArea, LandUtil } from "../utils/LandUtil";
import { LineStencilUtil } from "../utils/LineStencilUtil";
import { SceneWorkUtil } from "../utils/SceneWorkUtil";
import { WaveUtil } from "../utils/WaveUtil";
import GroundSignsComponent from "./GroundSignsComponent";
import { ICreature } from "./types/ICreature";
import { ICreatureLook } from "./types/ISymbology";

export interface ICreatureProps {
    creatures: ICreature[];
    look: ICreatureLook;
    /**
     * what else is printed on the ground, a drawing below any of it is hidden
     */
    prints: IShownPrint[];
    instant: number;
    /**
     * the frame of the key sequence shown, the waves move with it, see ISceneProps.frame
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
const RENDER_ORDER = 2.51;
/**
 * after the drawings, so the waves are left out where one is
 */
const WAVES_RENDER_ORDER = 2.511;

const setUp = (texture: Texture, anisotropy: number) => {
    // grey, a quarter of the memory
    texture.format = RedFormat;
    texture.minFilter = LinearMipmapLinearFilter;
    // seen at a slant towards the rim
    texture.anisotropy = anisotropy;
};

/**
 * ships and sea creatures lying on the sea, as on old maps (see CreatureUtil), and the waves around them (see WaveUtil)
 * they share the stencil value of the rhumb lines, which so pass behind them
 *
 * @author deprojected
 * @since 30.12.2026
 */
function CreatureComponent(props: ICreatureProps) {

    const { creatures, look, prints, instant, frame, degS, reliefHeight, dayNight } = props;
    const { km } = look;

    const gl = useThree(state => state.gl);
    const [texture, setTexture] = useState<Texture>();
    useEffect(() => {
        let cancelled = false;
        let loaded: Texture | undefined;
        // a rendered frame waits for them
        const done = SceneWorkUtil.begin();
        new TextureLoader().loadAsync(AssetUtil.url(CreatureUtil.PATH)).then(texture => {
            if (cancelled) {
                texture.dispose();
                return;
            }
            setUp(texture, gl.capabilities.getMaxAnisotropy());
            loaded = texture;
            setTexture(texture);
        }).catch(e => console.error('failed to load the ships and creatures', e)).finally(done);
        return () => {
            cancelled = true;
            loaded?.dispose();
            done();
        };
    }, [gl]);

    const [waveTexture] = useState(() => {
        const canvas = document.createElement('canvas');
        canvas.width = WaveUtil.TEXTURE_WIDTH;
        canvas.height = WaveUtil.TEXTURE_HEIGHT;
        const context = canvas.getContext('2d');
        if (context) {
            WaveUtil.draw(context);
        }
        const texture = new CanvasTexture(canvas);
        setUp(texture, gl.capabilities.getMaxAnisotropy());
        // the crests move along the strokes
        texture.wrapS = RepeatWrapping;
        return texture;
    });
    useEffect(() => () => waveTexture.dispose(), [waveTexture]);

    // where the waves end
    const [land, setLand] = useState<ILandArea[]>();
    useEffect(() => {
        let cancelled = false;
        const done = SceneWorkUtil.begin();
        LandUtil.load().catch(e => {
            console.error('failed to load the land for the waves', e);
            return [];
        }).then(areas => {
            if (!cancelled) {
                setLand(areas);
            }
        }).finally(done);
        return () => {
            cancelled = true;
            done();
        };
    }, []);

    const free = useMemo(() => CreatureUtil.toFree(creatures, km, prints), [creatures, km, prints]);
    const signs = useMemo(() => CreatureUtil.toMesh(free, km), [free, km]);
    const waves = useMemo(() => land && CreatureUtil.toWaves(free, km, land), [free, km, land]);

    const shared = { stencilRef: LineStencilUtil.RHUMB_REF, look, instant, degS, reliefHeight, dayNight };
    // 0 outside of the drawings, a quarter on their paper, 1 in ink
    return texture ? (
        <>
            <GroundSignsComponent signs={signs} texture={texture} covered="texel.r * 3.2" ink="clamp( ( texel.r - 0.25 ) / 0.75, 0.0, 1.0 )" renderOrder={RENDER_ORDER} {...shared} />
            {waves ? <GroundSignsComponent signs={waves} seconds={WaveUtil.toSeconds(frame, look.motion)} texture={waveTexture} covered="texel.r * 3.2" ink="texel.r" renderOrder={WAVES_RENDER_ORDER} {...shared} /> : null}
        </>
    ) : null;

}

export default CreatureComponent;

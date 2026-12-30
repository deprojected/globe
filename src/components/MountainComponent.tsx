import { useThree } from "@react-three/fiber";
import { useEffect, useMemo, useState } from "react";
import { CanvasTexture, LinearMipmapLinearFilter } from "three";
import { LineStencilUtil } from "../utils/LineStencilUtil";
import { MountainUtil, TMountain } from "../utils/MountainUtil";
import { SceneWorkUtil } from "../utils/SceneWorkUtil";
import GroundSignsComponent from "./GroundSignsComponent";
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
 * after the ground and its water, before all lines and names
 */
const RENDER_ORDER = 2.5;

/**
 * the mountains as on old maps, small drawings lying on the ground (see MountainUtil)
 * where signs overlap, the southern one covers what is behind it: it is drawn first and keeps its pixels (see GroundSignsComponent)
 *
 * @author deprojected
 * @since 30.12.2026
 */
function MountainComponent(props: IMountainProps) {

    const { look, instant, degS, reliefHeight, dayNight } = props;
    const { km } = look;

    const gl = useThree(state => state.gl);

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

    const signs = useMemo(() => mountains ? MountainUtil.toMesh(MountainUtil.toSigns(mountains, km)) : undefined, [mountains, km]);

    return signs ? <GroundSignsComponent signs={signs} texture={texture} covered="texel.r" ink="texel.g" stencilRef={LineStencilUtil.MOUNTAIN_REF} renderOrder={RENDER_ORDER} look={look} instant={instant} degS={degS} reliefHeight={reliefHeight} dayNight={dayNight} /> : null;

}

export default MountainComponent;

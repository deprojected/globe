import { useThree } from "@react-three/fiber";
import { useEffect, useMemo, useState } from "react";
import { LinearMipmapLinearFilter, RedFormat, Texture, TextureLoader } from "three";
import { AssetUtil } from "../utils/AssetUtil";
import { CreatureUtil, IShownPrint } from "../utils/CreatureUtil";
import { LineStencilUtil } from "../utils/LineStencilUtil";
import { SceneWorkUtil } from "../utils/SceneWorkUtil";
import GroundSignsComponent from "./GroundSignsComponent";
import { IGroundPrintLook } from "./types/ISymbology";

export interface ICreatureProps {
    look: IGroundPrintLook;
    /**
     * what else is printed on the ground, a drawing below any of it is hidden
     */
    prints: IShownPrint[];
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
const RENDER_ORDER = 2.51;

/**
 * ships and sea creatures lying on the sea, as on old maps (see CreatureUtil)
 * they share the stencil value of the rhumb lines, which so pass behind them
 *
 * @author deprojected
 * @since 30.12.2026
 */
function CreatureComponent(props: ICreatureProps) {

    const { look, prints, instant, degS, reliefHeight, dayNight } = props;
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
            // grey, a quarter of the memory
            texture.format = RedFormat;
            texture.minFilter = LinearMipmapLinearFilter;
            // seen at a slant towards the rim
            texture.anisotropy = gl.capabilities.getMaxAnisotropy();
            loaded = texture;
            setTexture(texture);
        }).catch(e => console.error('failed to load the ships and creatures', e)).finally(done);
        return () => {
            cancelled = true;
            loaded?.dispose();
            done();
        };
    }, [gl]);

    const signs = useMemo(() => CreatureUtil.toMesh(CreatureUtil.toFree(km, prints), km), [km, prints]);

    // 0 outside of the drawings, a quarter on their paper, 1 in ink
    return texture ? <GroundSignsComponent signs={signs} texture={texture} covered="texel.r * 3.2" ink="clamp( ( texel.r - 0.25 ) / 0.75, 0.0, 1.0 )" stencilRef={LineStencilUtil.RHUMB_REF} renderOrder={RENDER_ORDER} look={look} instant={instant} degS={degS} reliefHeight={reliefHeight} dayNight={dayNight} /> : null;

}

export default CreatureComponent;

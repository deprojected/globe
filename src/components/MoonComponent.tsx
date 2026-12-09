import { Line } from '@react-three/drei';
import { invalidate } from '@react-three/fiber';
import { useEffect, useMemo, useState } from 'react';
import { SRGBColorSpace, Texture, TextureLoader } from 'three';
import { AssetUtil } from '../utils/AssetUtil';
import { GeoUtil } from '../utils/GeoUtil';

export interface IMoonProps {
    instant: number;
    degS: number;
    /**
     * show the dashed direction line, it toggles with the axis layer (the sprite always shows)
     */
    lineVisible: boolean;
}

/**
 * cool grey, so the line does not read as the sun's (sun yellow) or the axis' (blue-white)
 */
const LINE_COLOR = 0xb8bcc4;
const SPRITE_SCALE = 0.05;

/**
 * the moon, constructed on the bent surface like the sun (see GeoUtil.toMoonFePosition), it does not light the scene
 * the sprite moves out with the constructed position, as far as the sun towards the full globe, where it is then out of view
 * on the globe a dashed line shows the moon's direction (with the axis layer), from the point where the moon is in zenith, at most GeoUtil.MOON_MAX_DISTANCE long, faded out towards the flat disc like the earth's axis
 * placed inside the tilted group of the scene, like the sun
 *
 * @author deprojected
 * @since 08.12.2026
 */
function MoonComponent(props: IMoonProps) {

    const { instant, degS, lineVisible } = props;

    const [texture, setTexture] = useState<Texture>();

    useEffect(() => {
        let loaded: Texture | undefined;
        new TextureLoader().load(AssetUtil.url('images/moon.png'), t => {
            t.colorSpace = SRGBColorSpace;
            loaded = t;
            setTexture(t);
        });
        return () => loaded?.dispose();
    }, []);

    const globeShare = GeoUtil.toGlobeShare(degS);

    const { position, line } = useMemo(() => {
        const position = GeoUtil.toMoonFePosition(instant, degS);
        // the moon lies on the line from the cap's center through the sublunar point (both observers are placed symmetrically around it), the line starts on the surface there
        const [lon, lat] = GeoUtil.getSublunarPoint(instant);
        const ground = GeoUtil.degToSphereCapPos(lon - 180, lat, GeoUtil.toSphereCapGeo(degS, 0));
        return { position, line: [ground, GeoUtil.toMoonScenePosition(instant, degS)] };
    }, [instant, degS]);

    // the canvas renders on demand
    useEffect(() => {
        invalidate();
    }, [position, texture, globeShare, lineVisible]);

    return (
        <group frustumCulled={false}>
            {
                lineVisible && globeShare > 0 ? <Line points={line} color={LINE_COLOR} lineWidth={1} transparent={true} opacity={0.5 * globeShare} dashed={true} dashSize={0.02} gapSize={0.02} renderOrder={3} /> : null
            }
            {
                texture ? <sprite renderOrder={5} position={position} scale={[SPRITE_SCALE, SPRITE_SCALE, SPRITE_SCALE]}>
                    <spriteMaterial transparent={true} opacity={1} map={texture} />
                </sprite> : null
            }
        </group>
    );

}

export default MoonComponent;

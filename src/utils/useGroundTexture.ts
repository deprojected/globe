import { useEffect, useState } from "react";
import { ClampToEdgeWrapping, DataTexture, LinearFilter, RedFormat, RepeatWrapping, Texture } from "three";
import { ElevationUtil } from "./ElevationUtil";

/**
 * the grid of the highest ground, one cell per degree
 */
const GROUND_W = 360;
const GROUND_H = 180;

/**
 * the highest ground around each place as a small texture, for shells whose look depends on the terrain below them (the storms, the clouds), undefined until the elevation is loaded
 * read it with GROUND_PARS
 *
 * @author deprojected
 * @since 30.12.2026
 */
export const useGroundTexture = (): Texture | undefined => {
    const [ground, setGround] = useState<Texture>();
    useEffect(() => {
        let cancelled = false;
        let texture: Texture | undefined;
        ElevationUtil.loadSource().then(({ image }) => {
            if (cancelled) {
                return;
            }
            texture = new DataTexture(ElevationUtil.toHighest(image, GROUND_W, GROUND_H), GROUND_W, GROUND_H, RedFormat);
            texture.minFilter = LinearFilter;
            texture.magFilter = LinearFilter;
            texture.wrapS = RepeatWrapping;
            texture.wrapT = ClampToEdgeWrapping;
            texture.needsUpdate = true;
            setGround(texture);
        }).catch(e => console.warn('ground: elevation not loaded', e));
        return () => {
            cancelled = true;
            texture?.dispose();
        };
    }, []);
    return ground;
};

/**
 * meters above sea level of the highest ground at a shell's equirectangular uv, 0 at sea and while the texture is not loaded
 */
export const GROUND_PARS = /* glsl */`
uniform sampler2D uGround;
float groundMeters( vec2 uv ) {
    return texture2D( uGround, uv ).r * 255.0 * ${ElevationUtil.HIGHEST_STEP_M.toFixed(1)};
}
`;

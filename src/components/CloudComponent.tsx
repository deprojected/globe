import { useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import { Color, CustomBlending, OneFactor, OneMinusSrcAlphaFactor, ShaderMaterial, Texture, Vector3 } from "three";
import { CloudUtil, ICloudIndex, ICloudLayer } from "../utils/CloudUtil";
import { GeoUtil } from "../utils/GeoUtil";
import { applyMoveUniforms, createMoveUniforms, MOVE_PARS, useMoveWind } from "../utils/useMoveWind";
import { GROUND_PARS, useGroundTexture } from "../utils/useGroundTexture";
import { useWindPair } from "../utils/useWindPair";
import { IWindIndex, WindUtil } from "../utils/WindUtil";
import SphereCapComponent from "./SphereCapComponent";
import { ICloudLayerLook, TCloudLayer } from "./types/ISymbology";

export interface ICloudProps {
    index: ICloudIndex;
    /**
     * the levels of the wind fetched (see WindUtil.loadLevels), each layer moves with its own (see ICloudLayer.windLevel), a layer without its level only blends
     */
    windLevels: IWindIndex[];
    instant: number;
    degS: number;
    /**
     * share of the terrain's relief, the shells keep above it (see WindUtil.toOffHAt)
     */
    reliefHeight: number;
    /**
     * the night side darkens the clouds, without it they are lit everywhere (i.e. the atlas style)
     */
    dayNight: boolean;
    look: Record<TCloudLayer, ICloudLayerLook>;
}

/**
 * cover below this share is left out, the thinnest haze would only grey the whole globe
 */
const COVER_FROM = 0.1;
/**
 * the clouds on the night side, a faint dark grey, so they still show against the night lights
 */
const NIGHT_COLOR = [0.06, 0.07, 0.09];
const NIGHT_OPACITY = 0.35;
/**
 * how much darker the foot of a dense layer is than its top, white on white would show no volume
 */
const SHADE_LOW = 0.55;
/**
 * the most shells a layer is stacked from (see ICloudLayer.sublayers)
 */
const SUBLAYERS_MAX = Math.max(...CloudUtil.LAYERS.map(layer => layer.sublayers.length));

const VERTEX = /* glsl */`
varying vec2 vUv;
void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}
`;

const FRAGMENT = /* glsl */`
varying vec2 vUv;
uniform sampler2D uCloudA;
uniform sampler2D uCloudB;
uniform float uMix;
uniform vec2 uSize;
uniform float uScale;
uniform vec3 uChannel;
uniform float uOpacity;
uniform vec3 uColor;
uniform vec3 uSun;
uniform float uDayNight;
// the shell within its layer, 0 is the lowest, how many there are, the altitude of the lowest and the distance between them in meters
uniform float uShell;
uniform float uShellCount;
uniform float uAltitudeLow;
uniform float uAltitudeStep;
${GROUND_PARS}
${MOVE_PARS}
// how much of the layer a shell holds: the lowest all, the ones above the more the denser the cover, the highest where the sky is fully covered
// over high ground (in shells above the lowest) the shells above it hold as much as the lowest, those below are kept, the ground of the grid is the highest around and valleys lie lower
float shellWeight( float shell, float ground, float cover ) {
    float rise = max( shell - ground, 0.0 ) / max( uShellCount - 1.0, 1.0 );
    float from = mix( ${COVER_FROM.toFixed(2)}, 1.0, rise );
    return rise <= 0.0 ? 1.0 : smoothstep( from - 0.3, from, cover );
}
void main() {
    // the shell's uvs are equirectangular, lon -180 at the left, lat -90 at the bottom (see SphereCapUtil.createUvs)
    vec2 lonLat = vec2( vUv.x * 360.0 - 180.0, vUv.y * 180.0 - 90.0 );
    // both images read where the air here was and will be, so the clouds move with the wind (see MOVE_PARS)
    vec4 moved = movedLonLats( lonLat );
    vec3 coverA = texture2D( uCloudA, toStepUv( moved.xy, uSize ) ).rgb;
    vec3 coverB = texture2D( uCloudB, toStepUv( moved.zw, uSize ) ).rgb;
    float cover = dot( mix( coverA, coverB, uMix ), uChannel ) * 255.0 / uScale / 100.0;
    float alpha = smoothstep( ${COVER_FROM.toFixed(2)}, 1.0, cover ) * uOpacity;
    // lit by the sun on a real sphere: the cosine of the sun's zenith angle at the position, a soft edge through twilight
    vec2 rad = radians( lonLat );
    vec3 position = vec3( cos( rad.y ) * cos( rad.x ), cos( rad.y ) * sin( rad.x ), sin( rad.y ) );
    float day = mix( 1.0, smoothstep( -0.12, 0.12, dot( position, uSun ) ), uDayNight );
    vec3 color = mix( vec3( ${NIGHT_COLOR.map(c => c.toFixed(2)).join(', ')} ), uColor, day );
    alpha *= mix( ${NIGHT_OPACITY.toFixed(2)}, 1.0, day );
    float ground = max( ( groundMeters( vUv ) - uAltitudeLow ) / uAltitudeStep, 0.0 );
    float weight = shellWeight( uShell, ground, cover );
    float below = 0.0;
    float total = 0.0;
    for ( int i = 0; i < ${SUBLAYERS_MAX}; i ++ ) {
        float w = float( i ) < uShellCount ? shellWeight( float( i ), ground, cover ) : 0.0;
        total += w;
        below += float( i ) <= uShell ? w : 0.0;
    }
    // shared out so that the shells of a layer, drawn over each other, are as opaque as alpha
    alpha = 1.0 - pow( 1.0 - min( alpha, 0.999 ), weight / total );
    // darker towards the foot, the top has the full color
    color *= mix( ${SHADE_LOW.toFixed(2)}, 1.0, below / total );
    if ( alpha <= 0.0005 ) {
        discard;
    }
    gl_FragColor = vec4( color * alpha, alpha );
}
`;

const createUniforms = (index: ICloudIndex, layer: ICloudLayer) => {
    const altitudes = CloudUtil.toSublayers(layer);
    return {
        uCloudA: { value: null as Texture | null },
        uCloudB: { value: null as Texture | null },
        uMix: { value: 0 },
        uSize: { value: [index.width, index.height] },
        uScale: { value: index.scale },
        uChannel: { value: new Vector3(layer.channel === 0 ? 1 : 0, layer.channel === 1 ? 1 : 0, layer.channel === 2 ? 1 : 0) },
        uOpacity: { value: 1 },
        uColor: { value: new Color(1, 1, 1) },
        uSun: { value: new Vector3(1, 0, 0) },
        uDayNight: { value: 1 },
        uShellCount: { value: altitudes.length },
        uAltitudeLow: { value: altitudes[0] },
        uAltitudeStep: { value: altitudes.length > 1 ? altitudes[1] - altitudes[0] : 1000 },
        uGround: { value: null as Texture | null },
        ...createMoveUniforms(),
    };
};

/**
 * the shells of a layer share its uniform objects, only uShell is their own
 */
const createMaterial = (uniforms: ReturnType<typeof createUniforms>, shell: number) => new ShaderMaterial({
    uniforms: { ...uniforms, uShell: { value: shell } },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    // premultiplied
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
    depthTest: true,
    depthWrite: false,
    toneMapped: false,
});

/**
 * the cloud cover GFS gives for the instant (see scripts/fetch-wind.js, CloudUtil), in three layers, low, middle and high, each as opaque as the style says where its cover is full
 * between the 3 hourly images each layer moves with its level of the wind (see ICloudLayer.windLevel) and blends, so clouds drift rather than fade, clouds forming or dissolving still fade
 * in the style's color of the layer by day (white by default) and faint dark grey by night
 * the low and the middle layer are stacks of shells (see ICloudLayer.sublayers), the denser the cover the higher it reaches: an assumption for the look, the data has the cover only, not the thickness
 * a proof of concept: no shadows, no lighting beyond day and night and the darker foot of the stacks
 */
function CloudComponent(props: ICloudProps) {

    const { index, windLevels, instant, degS, reliefHeight, dayNight, look } = props;

    const { invalidate } = useThree();

    const span = useMemo(() => WindUtil.toSpan(index, instant), [index, instant]);
    const pair = useWindPair(index, span);

    // a hook per layer, in the fixed order of CloudUtil.LAYERS
    const windLow = useMoveWind(windLevels, CloudUtil.LAYERS[0].windLevel, instant);
    const windMiddle = useMoveWind(windLevels, CloudUtil.LAYERS[1].windLevel, instant);
    const windHigh = useMoveWind(windLevels, CloudUtil.LAYERS[2].windLevel, instant);

    const ground = useGroundTexture();

    const layerUniforms = useMemo(() => CloudUtil.LAYERS.map(layer => createUniforms(index, layer)), [index]);
    const materials = useMemo(() => CloudUtil.LAYERS.map((layer, i) => CloudUtil.toSublayers(layer).map((_, shell) => createMaterial(layerUniforms[i], shell))), [layerUniforms]);
    useEffect(() => () => materials.flat().forEach(material => material.dispose()), [materials]);

    useEffect(() => {
        const [lon, lat] = GeoUtil.getSubsolarPoint(instant);
        const sun = GeoUtil.toUnitVector(lon, lat);
        [windLow, windMiddle, windHigh].forEach((wind, i) => {
            const uniforms = layerUniforms[i];
            uniforms.uGround.value = ground ?? null;
            uniforms.uCloudA.value = pair?.a ?? null;
            uniforms.uCloudB.value = pair?.b ?? null;
            // relative to the pair loaded, which may still be the previous one
            uniforms.uMix.value = pair ? WindUtil.toMix(instant, pair.timeA, pair.timeB) : 0;
            uniforms.uSun.value.copy(sun);
            uniforms.uDayNight.value = dayNight ? 1 : 0;
            uniforms.uOpacity.value = look[CloudUtil.LAYERS[i].key].opacity;
            uniforms.uColor.value.setHex(look[CloudUtil.LAYERS[i].key].color);
            applyMoveUniforms(uniforms, wind, pair, instant);
        });
        invalidate();
    }, [layerUniforms, ground, pair, windLow, windMiddle, windHigh, instant, dayNight, look, invalidate]);

    return (
        <>
            {
                CloudUtil.LAYERS.flatMap((layer, i) => CloudUtil.toSublayers(layer).map((altitude, shell) => (
                    <mesh key={`${layer.key}-${shell}`} visible={!!span && !!pair && look[layer.key].shown && look[layer.key].opacity > 0} material={materials[i][shell]} renderOrder={layer.renderOrder + shell * CloudUtil.SUBLAYER_ORDER_STEP} castShadow={false} receiveShadow={false} frustumCulled={false}>
                        <SphereCapComponent degS={degS} segW={360} segH={180} offH={WindUtil.toOffHAt(altitude, reliefHeight)} latA={90} latB={-90} />
                    </mesh>
                )))
            }
        </>
    );

}

export default CloudComponent;

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { BufferAttribute, BufferGeometry, Color, CustomBlending, FloatType, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshBasicMaterial, NearestFilter, NoBlending, OneFactor, OneMinusSrcAlphaFactor, OrthographicCamera, PlaneGeometry, RepeatWrapping, RGBAFormat, Scene, ShaderMaterial, UnsignedByteType, WebGLRenderTarget } from "three";
import { DeviceUtil } from "../utils/DeviceUtil";
import { KeyframeUtil } from "../utils/KeyframeUtil";
import { createWindUniforms, useWindPair, WIND_PARS } from "../utils/useWindPair";
import { IWindIndex, IWindStyle, WindUtil } from "../utils/WindUtil";
import SphereCapComponent from "./SphereCapComponent";

export interface IWindProps {
    index: IWindIndex;
    instant: number;
    /**
     * the frame of the key sequence the instant was sampled for, see ISceneProps.frame
     */
    frame?: number;
    degS: number;
    /**
     * share of the terrain's relief, the particles keep above it (see WindUtil.toOffH)
     */
    reliefHeight: number;
    wash: number;
    washColor: number;
    /**
     * opacity, advance and number of the particles, of the range shown (see WindUtil.toStyle)
     */
    style: IWindStyle;
}

/**
 * the state texture, one texel per particle, as many rows as the style's number of particles takes
 */
const STATE_WIDTH = WindUtil.PARTICLE_ROW;
/**
 * width of the trail texture (equirectangular, half as high), at most the largest texture the gpu takes, lines are about one texel wide
 * about two texels per pixel on screen at the usual zoom, so the trails stay sharp when zoomed in (the number of particles and the opacity make up for the thinner lines at the usual zoom)
 * in half floats where the gpu can draw into them (smooth fading tails), else in 8 bit
 */
const TRAIL_WIDTH = 4096;
/**
 * the width on phones and tablets, a quarter of the memory: two textures per level take 180 MB at 4096, with three levels shown more than a tablet may have left
 */
const TRAIL_WIDTH_TOUCH = 2048;
/**
 * half the width of a trail in texels, the soft edge of a texel on either side (see PARTICLE_FRAGMENT)
 */
const HALF_WIDTH = 0.5;
/**
 * degrees per second a particle moves per m/s of wind (along a meridian, wider along a parallel towards the poles), a jet of 50 m/s crosses 12.5° per second
 * times the style's advance
 */
const SPEED = WindUtil.PARTICLE_SPEED;
/**
 * the share of a trail's brightness left after one second
 */
const FADE_PER_SECOND = 0.02;
/**
 * subtracted from the trails each frame in 8 bit, so they fade out completely (a plain factor would leave a faint residue), less in slowed steps (see WindUtil.toTimeScale), never less than takes a step in 8 bit
 * half floats fade by the factor alone, down to nothing
 */
const FADE_FLOOR = 1.5 / 255;
const FADE_FLOOR_MIN = 0.6 / 255;
/**
 * life of a particle in seconds, a random time in this range, then it starts again somewhere else
 */
const LIFE_MIN = 1.5;
const LIFE_RANGE = 3.0;
/**
 * render order of the shell: after the ground, its lines, names and the flight markers, before the gloss (see GlossUtil.RENDER_ORDER)
 * a level above the storms after them (see StormComponent), one below them before them
 */
const RENDER_ORDER = 5.5;
const RENDER_ORDER_BELOW_STORMS = 5.3;
/**
 * one step of the particles: one frame of a rendered video
 */
const STEP_SECONDS = 1 / KeyframeUtil.FPS;
/**
 * how long the particles run for a still, long enough for their trails to look as they do while moving (see FADE_PER_SECOND)
 */
const SETTLE_SECONDS = 2;
const SETTLE_STEPS = Math.round(SETTLE_SECONDS / STEP_SECONDS);

const QUAD_VERTEX = /* glsl */`
varying vec2 vUv;
void main() {
    vUv = uv;
    gl_Position = vec4( position.xy, 0.0, 1.0 );
}
`;

/**
 * one step of the particles: lon, lat (degrees), age and life (seconds) in rgba
 */
const UPDATE_FRAGMENT = /* glsl */`
uniform sampler2D uState;
uniform float uDt;
uniform float uSeed;
uniform float uInit;
uniform float uAdvance;
varying vec2 vUv;
${WIND_PARS}
float random( vec2 co ) {
    return fract( sin( dot( co, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
}
void main() {
    vec4 state = texture2D( uState, vUv );
    if ( uInit > 0.5 || state.z >= state.w || abs( state.y ) > 85.0 ) {
        float r1 = random( vUv + uSeed );
        float r2 = random( vUv * 1.7 + uSeed + 0.31 );
        float r3 = random( vUv * 2.3 + uSeed + 0.73 );
        float life = ${LIFE_MIN.toFixed(2)} + ${LIFE_RANGE.toFixed(2)} * r3;
        // uniform on the sphere, at the start of their lives at random ages, so they do not all start again at once
        float age = uInit > 0.5 ? life * random( vUv * 3.1 + uSeed ) : 0.0;
        gl_FragColor = vec4( r1 * 360.0 - 180.0, degrees( asin( 2.0 * r2 - 1.0 ) ), age, life );
        return;
    }
    vec2 wind = windAt( state.xy );
    float move = ${SPEED.toFixed(4)} * uAdvance * uDt;
    float lat = state.y + wind.y * move;
    float lon = state.x + wind.x * move / max( cos( radians( state.y ) ), 0.1 );
    lon = mod( lon + 180.0, 360.0 ) - 180.0;
    gl_FragColor = vec4( lon, lat, state.z + uDt, state.w );
}
`;

/**
 * the trails of the last frame, faded
 */
const FADE_FRAGMENT = /* glsl */`
uniform sampler2D uTrail;
uniform float uFade;
uniform float uFloor;
varying vec2 vUv;
void main() {
    gl_FragColor = max( texture2D( uTrail, vUv ) * uFade - uFloor, 0.0 );
}
`;

/**
 * each particle's step from its last position to its current one, in the trail texture (equirectangular, lon -180 at the left, lat -90 at the bottom, as the shell's uvs)
 * as a thin quad around the step, a texel wider and longer on every side for the soft edges (see PARTICLE_FRAGMENT), measured in texels of the trail texture
 * each step is drawn twice, from where it starts and a full turn over, so one crossing the antimeridian runs over the edge of the texture and comes in at the other edge (the parts beyond the edges are clipped)
 * a particle that started again draws nothing this step
 */
const PARTICLE_VERTEX = /* glsl */`
attribute vec2 ref;
// 0 at the start of the step, 1 at its end
attribute float along;
// -1 on the right of the step, 1 on its left
attribute float side;
attribute float isCopy;
uniform sampler2D uOld;
uniform sampler2D uNew;
// the size of the trail texture in texels
uniform vec2 uTrailSize;
// the wind (m/s) at which particles are fully opaque, slower ones fainter, by the level (see WindUtil.toSpeedFull)
uniform float uSpeedFull;
varying float vAlpha;
// where in the quad, in texels: along the step from its start, across it from its middle
varying vec2 vLocal;
// the length of the step in texels
varying float vLength;
${WIND_PARS}
void main() {
    vec4 a = texture2D( uOld, ref );
    vec4 b = texture2D( uNew, ref );
    float valid = b.z > a.z ? 1.0 : 0.0;
    if ( valid < 0.5 ) {
        // nothing to draw, outside the texture
        gl_Position = vec4( 2.0, 2.0, 0.0, 1.0 );
        vAlpha = 0.0;
        vLocal = vec2( 0.0 );
        vLength = 0.0;
        return;
    }
    // the step the short way round, the end may lie beyond ±180
    float dLon = b.x - a.x;
    dLon -= 360.0 * floor( ( dLon + 180.0 ) / 360.0 );
    float shift = isCopy > 0.5 ? ( a.x > 0.0 ? -360.0 : 360.0 ) : 0.0;
    // in texels from the middle of the texture
    vec2 texelsPerDegree = uTrailSize / vec2( 360.0, 180.0 );
    vec2 p0 = vec2( a.x + shift, a.y ) * texelsPerDegree;
    vec2 p1 = vec2( a.x + dLon + shift, b.y ) * texelsPerDegree;
    vec2 d = p1 - p0;
    float len = length( d );
    vec2 dir = len > 1e-4 ? d / len : vec2( 1.0, 0.0 );
    vec2 normal = vec2( -dir.y, dir.x );
    float alongTexels = along > 0.5 ? len + 1.0 : -1.0;
    float acrossTexels = side * ( ${HALF_WIDTH.toFixed(2)} + 1.0 );
    vec2 p = p0 + dir * alongTexels + normal * acrossTexels;
    vLocal = vec2( alongTexels, acrossTexels );
    vLength = len;
    float speed = length( windAt( b.xy ) );
    // faded in and out over the first and last fifth of its life
    float life = clamp( min( b.z, b.w - b.z ) / ( 0.2 * b.w ), 0.0, 1.0 );
    vAlpha = life * clamp( speed / uSpeedFull, 0.1, 1.0 );
    gl_Position = vec4( p / ( uTrailSize * 0.5 ), 0.0, 1.0 );
}
`;

/**
 * the step as a line box-filtered by a texel: across, a line HALF_WIDTH * 2 wide with an edge fading over a texel; along, the step fading in and out over a texel at its ends
 * so the steps of a straight trail add up evenly where they meet, and a short step (a slow particle, slowed steps in a video, see WindUtil.toTimeScale) adds as much as its length, the trails as even as those of fast particles
 */
const PARTICLE_FRAGMENT = /* glsl */`
uniform vec3 uColor;
uniform float uOpacity;
varying float vAlpha;
varying vec2 vLocal;
varying float vLength;
void main() {
    float alongCover = clamp( min( vLocal.x + 0.5, vLength + 0.5 - vLocal.x ), 0.0, min( vLength, 1.0 ) );
    float acrossCover = clamp( ${HALF_WIDTH.toFixed(2)} + 0.5 - abs( vLocal.y ), 0.0, 1.0 );
    float alpha = vAlpha * uOpacity * alongCover * acrossCover;
    if ( alpha <= 0.0 ) {
        discard;
    }
    gl_FragColor = vec4( uColor * alpha, alpha );
}
`;

/**
 * particles moving with the wind at one pressure level (see WindUtil), at the height of that level on the scale of the flight routes
 * the particles move on the gpu (positions in a float texture, ping-pong), their trails are drawn into an equirectangular texture that fades each step, the shell above the ground shows it
 * so the trails lie on the map like the ground fills, on the globe, the flat disc and in between alike (stretched where the map is, towards the rim of the disc)
 * a still for each instant: the particles start anew and run for SETTLE_SECONDS at once, seeded by the instant, so the same instant shows the same picture, nothing is drawn after that
 * from one frame of a key sequence to the next (rendering or previewing keys, see ISceneProps.frame) they move on by one frame of the video instead, so the video shows them moving,
 * slower the less simulated time a frame spans (see WindUtil.toTimeScale), their trails as long as in a still
 */
function WindComponent(props: IWindProps) {

    const { index, instant, frame, degS, reliefHeight, wash, washColor, style } = props;
    const { opacity, advance, particles, color } = style;
    const stateHeight = Math.max(1, Math.round(particles / STATE_WIDTH));

    const { gl, invalidate } = useThree();

    const span = useMemo(() => WindUtil.toSpan(index, instant), [index, instant]);

    const pair = useWindPair(index, span);

    const gpu = useMemo(() => {

        const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
        const windUniforms = createWindUniforms(index);

        const stateTargets = [0, 1].map(() => new WebGLRenderTarget(STATE_WIDTH, stateHeight, {
            type: FloatType, format: RGBAFormat, minFilter: NearestFilter, magFilter: NearestFilter, depthBuffer: false, generateMipmaps: false,
        }));
        // smaller where the gpu does not take textures that large
        const trailWidth = DeviceUtil.toTextureSize(TRAIL_WIDTH, TRAIL_WIDTH_TOUCH, gl.capabilities.maxTextureSize);
        // half floats where the gpu can draw into them
        const floatTrails = gl.extensions.has('EXT_color_buffer_float') || gl.extensions.has('EXT_color_buffer_half_float');
        const trailTargets = [0, 1].map(() => {
            const target = new WebGLRenderTarget(trailWidth, trailWidth / 2, {
                type: floatTrails ? HalfFloatType : UnsignedByteType, format: RGBAFormat, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, depthBuffer: false, generateMipmaps: true,
            });
            target.texture.wrapS = RepeatWrapping;
            target.texture.anisotropy = gl.capabilities.getMaxAnisotropy();
            return target;
        });

        const quad = new PlaneGeometry(2, 2);
        const updateMaterial = new ShaderMaterial({
            uniforms: { ...windUniforms, uState: { value: null }, uDt: { value: 0 }, uSeed: { value: 0 }, uInit: { value: 1 }, uAdvance: { value: 1 } },
            vertexShader: QUAD_VERTEX,
            fragmentShader: UPDATE_FRAGMENT,
            blending: NoBlending,
            depthTest: false,
            depthWrite: false,
        });
        const updateScene = new Scene().add(new Mesh(quad, updateMaterial));

        const fadeMaterial = new ShaderMaterial({
            uniforms: { uTrail: { value: null }, uFade: { value: 1 }, uFloor: { value: FADE_FLOOR } },
            vertexShader: QUAD_VERTEX,
            fragmentShader: FADE_FRAGMENT,
            blending: NoBlending,
            depthTest: false,
            depthWrite: false,
        });
        const fadeScene = new Scene().add(new Mesh(quad, fadeMaterial));

        // two quads per particle (as is and a full turn over, see PARTICLE_VERTEX) of four corners, all refer to the particle's texel in the state textures
        const count = STATE_WIDTH * stateHeight;
        const quads = count * 2;
        const refs = new Float32Array(quads * 4 * 2);
        const alongs = new Float32Array(quads * 4);
        const sides = new Float32Array(quads * 4);
        const copies = new Float32Array(quads * 4);
        const indices = new Uint32Array(quads * 6);
        for (let i = 0; i < count; i++) {
            const u = (i % STATE_WIDTH + 0.5) / STATE_WIDTH;
            const v = (Math.floor(i / STATE_WIDTH) + 0.5) / stateHeight;
            for (let copy = 0; copy < 2; copy++) {
                const q = i * 2 + copy;
                refs.set([u, v, u, v, u, v, u, v], q * 8);
                alongs.set([0, 1, 1, 0], q * 4);
                sides.set([-1, -1, 1, 1], q * 4);
                copies.set([copy, copy, copy, copy], q * 4);
                indices.set([q * 4, q * 4 + 1, q * 4 + 2, q * 4, q * 4 + 2, q * 4 + 3], q * 6);
            }
        }
        const particleGeometry = new BufferGeometry();
        particleGeometry.setAttribute('position', new BufferAttribute(new Float32Array(quads * 4 * 3), 3));
        particleGeometry.setAttribute('ref', new BufferAttribute(refs, 2));
        particleGeometry.setAttribute('along', new BufferAttribute(alongs, 1));
        particleGeometry.setAttribute('side', new BufferAttribute(sides, 1));
        particleGeometry.setAttribute('isCopy', new BufferAttribute(copies, 1));
        particleGeometry.setIndex(new BufferAttribute(indices, 1));
        const particleMaterial = new ShaderMaterial({
            uniforms: { ...windUniforms, uOld: { value: null }, uNew: { value: null }, uColor: { value: new Color() }, uOpacity: { value: 1 }, uTrailSize: { value: [trailWidth, trailWidth / 2] }, uSpeedFull: { value: WindUtil.toSpeedFull(index.level) } },
            vertexShader: PARTICLE_VERTEX,
            fragmentShader: PARTICLE_FRAGMENT,
            transparent: true,
            // premultiplied
            blending: CustomBlending,
            blendSrc: OneFactor,
            blendDst: OneMinusSrcAlphaFactor,
            depthTest: false,
            depthWrite: false,
        });
        const particles = new Mesh(particleGeometry, particleMaterial);
        particles.frustumCulled = false;
        const particleScene = new Scene().add(particles);

        return { camera, windUniforms, floatTrails, trailShare: trailWidth / TRAIL_WIDTH, stateTargets, trailTargets, updateMaterial, updateScene, fadeMaterial, fadeScene, particleMaterial, particleScene, quad, particleGeometry, current: 0 };

    }, [gl, index, stateHeight]);

    useEffect(() => {
        return () => {
            [...gpu.stateTargets, ...gpu.trailTargets].forEach(t => t.dispose());
            [gpu.updateMaterial, gpu.fadeMaterial, gpu.particleMaterial].forEach(m => m.dispose());
            gpu.quad.dispose();
            gpu.particleGeometry.dispose();
        };
    }, [gpu]);

    /**
     * what the next frame does: start the particles anew (a still), or move them on by some steps (frames of a key sequence), and the simulated time those steps span (milliseconds)
     */
    const pending = useRef({ settle: true, steps: 0, span: 0 });
    const lastFrame = useRef<number | undefined>(undefined);
    const lastInstant = useRef<number>(instant);

    useEffect(() => {
        const continues = frame !== undefined && lastFrame.current !== undefined && frame === lastFrame.current + 1;
        lastFrame.current = frame;
        if (continues) {
            pending.current.steps++;
            pending.current.span += Math.abs(instant - lastInstant.current);
        } else {
            pending.current.settle = true;
        }
        lastInstant.current = instant;
        invalidate();
    }, [instant, frame, invalidate]);

    const trailColor = color ?? WindUtil.toTrailColor(wash, washColor);

    useEffect(() => {
        // new particles start anew
        pending.current.settle = true;
        invalidate();
    }, [gpu, invalidate]);

    useEffect(() => {
        gpu.particleMaterial.uniforms.uColor.value.setHex(trailColor);
        // lines are a texel wide, so wider on screen in a smaller texture: as much fainter, the wind looks as strong
        gpu.particleMaterial.uniforms.uOpacity.value = opacity * WindUtil.toOpacityWeight(trailColor) * gpu.trailShare;
        gpu.updateMaterial.uniforms.uAdvance.value = advance;
        // within a key sequence (entering another range) the trails take the new style as they go, otherwise the still is drawn again with it
        if (lastFrame.current === undefined) {
            pending.current.settle = true;
        }
        invalidate();
    }, [gpu, trailColor, opacity, advance, invalidate]);

    useEffect(() => {
        gpu.windUniforms.uWindA.value = pair?.a ?? null;
        gpu.windUniforms.uWindB.value = pair?.b ?? null;
        // within a key sequence the particles keep moving with the new wind, otherwise the still is drawn again with it
        if (lastFrame.current === undefined) {
            pending.current.settle = true;
        }
        invalidate();
    }, [gpu, pair, invalidate]);

    useEffect(() => {
        // relative to the pair loaded, which may still be the previous one
        gpu.windUniforms.uMix.value = pair ? WindUtil.toMix(instant, pair.timeA, pair.timeB) : 0;
    }, [gpu, pair, instant]);

    const shellRef = useRef<Mesh>(null);
    const shown = !!span && !!pair;

    /**
     * move the particles on by the given number of steps, starting them anew first if init
     * timeScale slows the particles' own time (motion, fading and life alike, see WindUtil.toTimeScale), so they flow slower with the trails as long
     */
    const simulate = (steps: number, init: boolean, random: () => number, timeScale = 1) => {

        const dt = STEP_SECONDS * timeScale;
        gpu.fadeMaterial.uniforms.uFloor.value = gpu.floatTrails ? 0 : Math.max(FADE_FLOOR_MIN, FADE_FLOOR * timeScale);

        const previousTarget = gl.getRenderTarget();
        const previousAutoClear = gl.autoClear;
        const previousClearAlpha = gl.getClearAlpha();
        const previousClearColor = new Color();
        gl.getClearColor(previousClearColor);

        if (init) {
            gl.setClearColor(0x000000, 0);
            gpu.trailTargets.forEach(t => {
                gl.setRenderTarget(t);
                gl.clear(true, false, false);
            });
        }

        for (let step = 0; step < steps; step++) {

            const old = gpu.current;
            const next = 1 - old;
            const start = init && step === 0;
            // the mipmaps of the trails only after the last step
            gpu.trailTargets[next].texture.generateMipmaps = step === steps - 1;

            // the particles one step on
            gpu.updateMaterial.uniforms.uState.value = gpu.stateTargets[old].texture;
            gpu.updateMaterial.uniforms.uDt.value = dt;
            gpu.updateMaterial.uniforms.uSeed.value = random();
            gpu.updateMaterial.uniforms.uInit.value = start ? 1 : 0;
            gl.autoClear = previousAutoClear;
            gl.setRenderTarget(gpu.stateTargets[next]);
            gl.render(gpu.updateScene, gpu.camera);

            // the trails faded, the new segments drawn over them
            gpu.fadeMaterial.uniforms.uTrail.value = gpu.trailTargets[old].texture;
            gpu.fadeMaterial.uniforms.uFade.value = Math.pow(FADE_PER_SECOND, dt);
            gl.setRenderTarget(gpu.trailTargets[next]);
            gl.render(gpu.fadeScene, gpu.camera);
            if (!start) {
                gpu.particleMaterial.uniforms.uOld.value = gpu.stateTargets[old].texture;
                gpu.particleMaterial.uniforms.uNew.value = gpu.stateTargets[next].texture;
                gl.autoClear = false;
                gl.render(gpu.particleScene, gpu.camera);
            }

            gpu.current = next;

        }

        gl.setRenderTarget(previousTarget);
        gl.autoClear = previousAutoClear;
        gl.setClearColor(previousClearColor, previousClearAlpha);

        const material = shellRef.current?.material;
        if (material instanceof MeshBasicMaterial) {
            material.map = gpu.trailTargets[gpu.current].texture;
        }

    };

    // runs before the scene is rendered (see ControlsComponent), only in frames that have something to do, no frame is requested after
    useFrame(() => {
        const { settle, steps, span } = pending.current;
        if (!shown) {
            // no wind at this instant (none fetched near it), where it is shown again the particles start anew, rather than taking all the steps missed at once
            pending.current = { settle: true, steps: 0, span: 0 };
            return;
        }
        if (!settle && steps === 0) {
            return;
        }
        // the levels seeded apart, so their particles do not start at the same places
        const random = WindUtil.createRandom(instant + (frame ?? 0) + index.level);
        if (settle) {
            simulate(SETTLE_STEPS, true, random);
        } else {
            // the particles flow by the simulated time per frame of the video, faster than the wind, slower than in a still
            simulate(steps, false, random, WindUtil.toTimeScale(span / 1000 / (steps * STEP_SECONDS)));
        }
        pending.current = { settle: false, steps: 0, span: 0 };
    });

    return (
        <mesh ref={shellRef} visible={shown} renderOrder={WindUtil.toAltitude(index.level) > WindUtil.STORM_ALTITUDE ? RENDER_ORDER : RENDER_ORDER_BELOW_STORMS} castShadow={false} receiveShadow={false} frustumCulled={false}>
            <SphereCapComponent degS={degS} segW={360} segH={180} offH={WindUtil.toOffH(index.level, reliefHeight)} latA={90} latB={-90} />
            <meshBasicMaterial
                map={gpu.trailTargets[gpu.current].texture}
                transparent={true}
                // the trails are premultiplied (see PARTICLE_FRAGMENT), blended as they are
                blending={CustomBlending}
                blendSrc={OneFactor}
                blendDst={OneMinusSrcAlphaFactor}
                depthTest={true}
                depthWrite={false}
                toneMapped={false}
            />
        </mesh>
    );

}

export default WindComponent;

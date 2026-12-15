import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import { BufferAttribute, BufferGeometry, ClampToEdgeWrapping, Color, CustomBlending, FloatType, LinearFilter, LinearMipmapLinearFilter, LineSegments, Mesh, MeshBasicMaterial, NearestFilter, NoBlending, OneFactor, OneMinusSrcAlphaFactor, OrthographicCamera, PlaneGeometry, RepeatWrapping, RGBAFormat, Scene, ShaderMaterial, Texture, TextureLoader, UnsignedByteType, WebGLRenderTarget } from "three";
import { KeyframeUtil } from "../utils/KeyframeUtil";
import { IWindIndex, IWindStep, IWindStyle, WindUtil } from "../utils/WindUtil";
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
 * the wind images around the instant, as loaded, with their times
 */
interface IWindPair {
    a: Texture;
    b: Texture;
    timeA: number;
    timeB: number;
}

/**
 * the state texture, one texel per particle, as many rows as the style's number of particles takes
 */
const STATE_WIDTH = WindUtil.PARTICLE_ROW;
/**
 * width of the trail texture (equirectangular, half as high), at most the largest texture the gpu takes, lines are one texel wide
 * about two texels per pixel on screen at the usual zoom, so the trails stay sharp when zoomed in (the number of particles and the opacity make up for the thinner lines at the usual zoom)
 */
const TRAIL_WIDTH = 4096;
/**
 * degrees per second a particle moves per m/s of wind (along a meridian, wider along a parallel towards the poles), a jet of 50 m/s crosses 12.5° per second
 * times the style's advance
 */
const SPEED = 0.25;
/**
 * the share of a trail's brightness left after one second
 */
const FADE_PER_SECOND = 0.02;
/**
 * subtracted from the trails each frame, so they fade out completely (8 bit, a plain factor would leave a faint residue)
 */
const FADE_FLOOR = 1.5 / 255;
/**
 * life of a particle in seconds, a random time in this range, then it starts again somewhere else
 */
const LIFE_MIN = 1.5;
const LIFE_RANGE = 3.0;
/**
 * the wind (m/s) at which particles are fully opaque, slower ones fainter
 */
const SPEED_FULL = 50;
/**
 * render order of the shell: after the ground, its lines, names and the flight markers, before the gloss (see GlossUtil.RENDER_ORDER)
 */
const RENDER_ORDER = 5.5;
/**
 * one step of the particles: one frame of a rendered video
 */
const STEP_SECONDS = 1 / KeyframeUtil.FPS;
/**
 * how long the particles run for a still, long enough for their trails to look as they do while moving (see FADE_PER_SECOND)
 */
const SETTLE_SECONDS = 2;
const SETTLE_STEPS = Math.round(SETTLE_SECONDS / STEP_SECONDS);

const WIND_PARS = /* glsl */`
uniform sampler2D uWindA;
uniform sampler2D uWindB;
uniform float uMix;
uniform vec2 uWindSize;
uniform float uWindOffset;
// the wind (eastward, northward, m/s) at a position (lon, lat in degrees), bilinear between the grid points, linear between the two steps in time
vec2 windAt( vec2 lonLat ) {
    vec2 uv = vec2(
        ( ( lonLat.x + 180.0 ) / 360.0 * uWindSize.x + 0.5 ) / uWindSize.x,
        1.0 - ( ( 90.0 - lonLat.y ) / 180.0 * ( uWindSize.y - 1.0 ) + 0.5 ) / uWindSize.y
    );
    vec2 a = texture2D( uWindA, uv ).rg;
    vec2 b = texture2D( uWindB, uv ).rg;
    return mix( a, b, uMix ) * 255.0 - uWindOffset;
}
`;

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
varying vec2 vUv;
void main() {
    gl_FragColor = max( texture2D( uTrail, vUv ) * uFade - ${FADE_FLOOR.toFixed(6)}, 0.0 );
}
`;

/**
 * each particle as a segment from its last position to its current one, in the trail texture (equirectangular, lon -180 at the left, lat -90 at the bottom, as the shell's uvs)
 * each segment is drawn twice, from where it starts and a full turn over, so one crossing the antimeridian runs over the edge of the texture and comes in at the other edge (the parts beyond the edges are clipped)
 * a particle that started again draws nothing this step
 */
const PARTICLE_VERTEX = /* glsl */`
attribute vec2 ref;
attribute float isEnd;
attribute float isCopy;
uniform sampler2D uOld;
uniform sampler2D uNew;
varying float vAlpha;
${WIND_PARS}
void main() {
    vec4 a = texture2D( uOld, ref );
    vec4 b = texture2D( uNew, ref );
    // the step the short way round, the end may lie beyond ±180
    float dLon = b.x - a.x;
    dLon -= 360.0 * floor( ( dLon + 180.0 ) / 360.0 );
    vec2 s = isEnd > 0.5 ? vec2( a.x + dLon, b.y ) : a.xy;
    s.x += isCopy > 0.5 ? ( a.x > 0.0 ? -360.0 : 360.0 ) : 0.0;
    float valid = b.z > a.z ? 1.0 : 0.0;
    float speed = length( windAt( b.xy ) );
    // faded in and out over the first and last fifth of its life
    float life = clamp( min( b.z, b.w - b.z ) / ( 0.2 * b.w ), 0.0, 1.0 );
    vAlpha = valid * life * clamp( speed / ${SPEED_FULL.toFixed(1)}, 0.1, 1.0 );
    gl_Position = vec4( s.x / 180.0, s.y / 90.0, 0.0, 1.0 );
}
`;

const PARTICLE_FRAGMENT = /* glsl */`
uniform vec3 uColor;
uniform float uOpacity;
varying float vAlpha;
void main() {
    float alpha = vAlpha * uOpacity;
    gl_FragColor = vec4( uColor * alpha, alpha );
}
`;

const loadWindTexture = (url: string): Promise<Texture> => new TextureLoader().loadAsync(url).then(texture => {
    // data, not colors: no color space, no mipmaps, wrapped around the antimeridian
    texture.generateMipmaps = false;
    texture.minFilter = LinearFilter;
    texture.magFilter = LinearFilter;
    texture.wrapS = RepeatWrapping;
    texture.wrapT = ClampToEdgeWrapping;
    texture.needsUpdate = true;
    return texture;
});

/**
 * particles moving with the wind at one pressure level (see WindUtil), at the height of that level on the scale of the flight routes
 * the particles move on the gpu (positions in a float texture, ping-pong), their trails are drawn into an equirectangular texture that fades each step, the shell above the ground shows it
 * so the trails lie on the map like the ground fills, on the globe, the flat disc and in between alike (stretched where the map is, towards the rim of the disc)
 * a still for each instant: the particles start anew and run for SETTLE_SECONDS at once, seeded by the instant, so the same instant shows the same picture, nothing is drawn after that
 * from one frame of a key sequence to the next (rendering or previewing keys, see ISceneProps.frame) they move on by one frame of the video instead, so the video shows them moving
 */
function WindComponent(props: IWindProps) {

    const { index, instant, frame, degS, reliefHeight, wash, washColor, style } = props;
    const { opacity, advance, particles, color } = style;
    const stateHeight = Math.max(1, Math.round(particles / STATE_WIDTH));

    const { gl, invalidate } = useThree();

    const span = useMemo(() => WindUtil.toSpan(index, instant), [index, instant]);

    // the wind images, loaded once each, the steps next to the pair ahead of time (a video moving on in time finds them loaded), the last pair stays until the next is loaded
    const textures = useRef(new Map<string, Promise<Texture>>());
    const [pair, setPair] = useState<IWindPair>();
    useEffect(() => {
        if (!span) {
            return;
        }
        let cancelled = false;
        const load = (step: IWindStep) => {
            let promise = textures.current.get(step.file);
            if (!promise) {
                promise = loadWindTexture(WindUtil.toUrl(step));
                textures.current.set(step.file, promise);
            }
            return promise;
        };
        Promise.all([load(span.a), load(span.b)]).then(([a, b]) => {
            if (!cancelled) {
                setPair({ a, b, timeA: Date.parse(span.a.time), timeB: Date.parse(span.b.time) });
            }
        }).catch(e => console.error('wind: failed to load', e));
        const at = index.steps.indexOf(span.a);
        const bt = index.steps.indexOf(span.b);
        [index.steps[at - 1], index.steps[bt + 1]].filter(step => step).forEach(step => load(step).catch(() => undefined));
        return () => {
            cancelled = true;
        };
    }, [span?.a, span?.b]); // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => {
        const loaded = textures.current;
        return () => {
            loaded.forEach(promise => promise.then(texture => texture.dispose()).catch(() => undefined));
            loaded.clear();
        };
    }, []);

    const gpu = useMemo(() => {

        const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
        const windUniforms = {
            uWindA: { value: null as Texture | null },
            uWindB: { value: null as Texture | null },
            uMix: { value: 0 },
            uWindSize: { value: [index.width, index.height] },
            uWindOffset: { value: index.offset },
        };

        const stateTargets = [0, 1].map(() => new WebGLRenderTarget(STATE_WIDTH, stateHeight, {
            type: FloatType, format: RGBAFormat, minFilter: NearestFilter, magFilter: NearestFilter, depthBuffer: false, generateMipmaps: false,
        }));
        // smaller where the gpu does not take textures that large
        const trailWidth = Math.min(TRAIL_WIDTH, gl.capabilities.maxTextureSize);
        const trailTargets = [0, 1].map(() => {
            const target = new WebGLRenderTarget(trailWidth, trailWidth / 2, {
                type: UnsignedByteType, format: RGBAFormat, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, depthBuffer: false, generateMipmaps: true,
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
            uniforms: { uTrail: { value: null }, uFade: { value: 1 } },
            vertexShader: QUAD_VERTEX,
            fragmentShader: FADE_FRAGMENT,
            blending: NoBlending,
            depthTest: false,
            depthWrite: false,
        });
        const fadeScene = new Scene().add(new Mesh(quad, fadeMaterial));

        // two segments per particle (as is and a full turn over, see PARTICLE_VERTEX) of two vertices, all refer to the particle's texel in the state textures
        const count = STATE_WIDTH * stateHeight;
        const refs = new Float32Array(count * 8);
        const ends = new Float32Array(count * 4);
        const copies = new Float32Array(count * 4);
        for (let i = 0; i < count; i++) {
            const u = (i % STATE_WIDTH + 0.5) / STATE_WIDTH;
            const v = (Math.floor(i / STATE_WIDTH) + 0.5) / stateHeight;
            refs.set([u, v, u, v, u, v, u, v], i * 8);
            ends.set([0, 1, 0, 1], i * 4);
            copies.set([0, 0, 1, 1], i * 4);
        }
        const particleGeometry = new BufferGeometry();
        particleGeometry.setAttribute('position', new BufferAttribute(new Float32Array(count * 12), 3));
        particleGeometry.setAttribute('ref', new BufferAttribute(refs, 2));
        particleGeometry.setAttribute('isEnd', new BufferAttribute(ends, 1));
        particleGeometry.setAttribute('isCopy', new BufferAttribute(copies, 1));
        const particleMaterial = new ShaderMaterial({
            uniforms: { ...windUniforms, uOld: { value: null }, uNew: { value: null }, uColor: { value: new Color() }, uOpacity: { value: 1 } },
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
        const particles = new LineSegments(particleGeometry, particleMaterial);
        particles.frustumCulled = false;
        const particleScene = new Scene().add(particles);

        return { camera, windUniforms, stateTargets, trailTargets, updateMaterial, updateScene, fadeMaterial, fadeScene, particleMaterial, particleScene, quad, particleGeometry, current: 0 };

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
     * what the next frame does: start the particles anew (a still), or move them on by some steps (frames of a key sequence)
     */
    const pending = useRef({ settle: true, steps: 0 });
    const lastFrame = useRef<number | undefined>(undefined);

    useEffect(() => {
        const continues = frame !== undefined && lastFrame.current !== undefined && frame === lastFrame.current + 1;
        lastFrame.current = frame;
        if (continues) {
            pending.current.steps++;
        } else {
            pending.current.settle = true;
        }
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
        gpu.particleMaterial.uniforms.uOpacity.value = opacity * WindUtil.toOpacityWeight(trailColor);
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
     */
    const simulate = (steps: number, init: boolean, random: () => number) => {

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
            gpu.updateMaterial.uniforms.uDt.value = STEP_SECONDS;
            gpu.updateMaterial.uniforms.uSeed.value = random();
            gpu.updateMaterial.uniforms.uInit.value = start ? 1 : 0;
            gl.autoClear = previousAutoClear;
            gl.setRenderTarget(gpu.stateTargets[next]);
            gl.render(gpu.updateScene, gpu.camera);

            // the trails faded, the new segments drawn over them
            gpu.fadeMaterial.uniforms.uTrail.value = gpu.trailTargets[old].texture;
            gpu.fadeMaterial.uniforms.uFade.value = Math.pow(FADE_PER_SECOND, STEP_SECONDS);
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
        const { settle, steps } = pending.current;
        if (!shown) {
            // no wind at this instant (none fetched near it), where it is shown again the particles start anew, rather than taking all the steps missed at once
            pending.current = { settle: true, steps: 0 };
            return;
        }
        if (!settle && steps === 0) {
            return;
        }
        const random = WindUtil.createRandom(instant + (frame ?? 0));
        if (settle) {
            simulate(SETTLE_STEPS, true, random);
        } else {
            simulate(steps, false, random);
        }
        pending.current = { settle: false, steps: 0 };
    });

    return (
        <mesh ref={shellRef} visible={shown} renderOrder={RENDER_ORDER} castShadow={false} receiveShadow={false} frustumCulled={false}>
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

/**
 * how a cloud of smoke goes, in pixels of the drawing (see MountainUtil): its puffs start below the edge of the crater, hidden by the cone, rise and drift to the east, growing, and shrink to nothing at the end
 */
const PUFFS = 6;
const START = 20;
const RISE = 135;
/**
 * each volcano has its own wind, between these two
 */
const LEAST_DRIFT = 80;
const MOST_DRIFT = 160;
/**
 * a puff at the crater and full grown, up to SPREAD smaller or larger, and up to ASIDE away from its way
 */
const FIRST_RADIUS = 20;
const RADIUS = 31;
const SPREAD = 0.12;
const ASIDE = 7;
/**
 * the width of the outline and of the curl on the shaded side of each puff
 */
const OUTLINE = 10;
const CURL = 7;

/**
 * at full motion: how long a puff lasts, in seconds of the video, up to PACE_SPREAD faster or slower than that
 */
const LIFE_SECONDS = 5;
const PACE_SPREAD = 0.25;

const toGlsl = (value: number) => value.toFixed(4);

/**
 * the smoke of the volcanoes: puffs with one outline around all of them, each with a curl on its shaded side
 * drawn by the fragment shader over the drawing of the cone, in the same two channels (see MountainUtil.draw), so each volcano smokes at its own pace and the smoke moves without steps
 * a function of the time alone (see WaveUtil.toSeconds): the same frame always has the same smoke
 *
 * @author deprojected
 * @since 31.12.2026
 */
export class SmokeUtil {

    /**
     * how far the smoke reaches at most from the middle of the crater, in pixels of the drawing: to the west, the east and up
     */
    static readonly REACH = (() => {
        const radius = RADIUS * (1 + SPREAD) + OUTLINE / 2;
        return { west: ASIDE + radius, east: MOST_DRIFT + ASIDE + radius, up: RISE - START + radius };
    })();

    /**
     * glsl of smoking signs (see ISmokingSignMesh): aPlume is the place in the drawing, from the middle of the crater to the east and down, aPlumePhase the phase, negative without smoke
     */
    static readonly VERTEX_PARS = /* glsl */`
attribute vec2 aPlume;
attribute float aPlumePhase;
varying vec2 vPlume;
flat varying float vPlumePhase;
`;
    /** after begin_vertex */
    static readonly VERTEX_MAIN = /* glsl */`
    vPlume = aPlume;
    vPlumePhase = aPlumePhase;
`;

    static readonly FRAGMENT_PARS = /* glsl */`
uniform float uSeconds;
varying vec2 vPlume;
flat varying float vPlumePhase;
float toPlumeRandom( float a, float b ) {
    return fract( sin( dot( vec2( a, b ), vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
}
// how much of a pixel a line covers, so thin lines get fainter from afar and do not flicker
float toPlumeCover( float d, float halfWidth, float pixel ) {
    return max( 0.0, min( d + pixel * 0.5, halfWidth ) - max( d - pixel * 0.5, -halfWidth ) ) / pixel;
}
// red what the smoke covers, green the ink on it, as in the drawings
vec2 toSmoke( vec2 p, float phase, vec2 dx, vec2 dy ) {
    float pace = ( 1.0 + ${toGlsl(2 * PACE_SPREAD)} * ( fract( phase * 7.0 ) - 0.5 ) ) / ${toGlsl(LIFE_SECONDS)};
    float drift = mix( ${toGlsl(LEAST_DRIFT)}, ${toGlsl(MOST_DRIFT)}, fract( phase * 13.0 ) );
    float pixelAll = max( 0.001, 0.5 * ( length( dx ) + length( dy ) ) );
    // the distances to the outer and the inner edge of the outline around all puffs
    float outer = 1e4;
    float inner = 1e4;
    float pixel = pixelAll;
    float curls = 0.0;
    for ( int i = 0; i < ${PUFFS}; i ++ ) {
        float turns = uSeconds * pace + phase + float( i ) / ${toGlsl(PUFFS)};
        // each time it starts again it is another puff
        float seed = floor( turns ) * ${toGlsl(PUFFS)} + float( i );
        float age = fract( turns );
        vec2 center = vec2(
            drift * pow( age, 1.5 ) + ${toGlsl(2 * ASIDE)} * ( toPlumeRandom( seed, phase ) - 0.5 ) * smoothstep( 0.0, 0.3, age ),
            ${toGlsl(START)} - ${toGlsl(RISE)} * ( 1.0 - pow( 1.0 - age, 1.6 ) )
        );
        float grown = mix( ${toGlsl(FIRST_RADIUS)}, ${toGlsl(RADIUS)}, smoothstep( 0.0, 0.5, age ) ) * ( 1.0 + ${toGlsl(2 * SPREAD)} * ( toPlumeRandom( seed, phase + 1.0 ) - 0.5 ) );
        // at the end a little smaller than nothing
        float radius = mix( grown, -1.0, smoothstep( 0.72, 1.0, age ) );
        // thinner around a vanishing puff, which would end as a blot
        float line = clamp( 0.25 * radius, 0.0, ${toGlsl(OUTLINE / 2)} );
        vec2 away = p - center;
        float far = length( away );
        float d = far - radius;
        inner = min( inner, d + line );
        if ( d - line < outer ) {
            outer = d - line;
            vec2 way = away / max( far, 0.001 );
            // the size of a pixel across the outline, seen at a slant it is longer than wide
            pixel = max( 0.001, abs( dot( way, dx ) ) + abs( dot( way, dy ) ) );
        }
        // the curl: an arc from the east to the south
        float curl = radius * 0.55;
        float middle = 0.6 + 0.3 * toPlumeRandom( seed, phase + 2.0 );
        vec2 q = away + vec2( radius * 0.08, 0.0 );
        q = vec2( q.x * cos( middle ) + q.y * sin( middle ), abs( q.y * cos( middle ) - q.x * sin( middle ) ) );
        vec2 end = vec2( cos( 0.95 ), sin( 0.95 ) );
        float toCurl = q.y * end.x < q.x * end.y ? abs( length( q ) - curl ) : length( q - curl * end );
        float halfWidth = min( ${toGlsl(CURL / 2)}, 0.15 * radius );
        if ( halfWidth > 0.0 ) {
            curls = max( curls, toPlumeCover( toCurl, halfWidth, pixelAll ) );
        }
    }
    float covered = clamp( 0.5 - outer / pixel, 0.0, 1.0 );
    float outline = covered - clamp( 0.5 - inner / pixel, 0.0, 1.0 );
    return vec2( covered, min( covered, max( outline, curls ) ) );
}
`;
    /** where the texture is read, the cone hides the smoke behind it */
    static readonly FRAGMENT_MAIN = /* glsl */`
    vec2 plumeDx = dFdx( vPlume );
    vec2 plumeDy = dFdy( vPlume );
    if ( vPlumePhase >= 0.0 ) {
        texel.rg += ( 1.0 - texel.r ) * toSmoke( vPlume, vPlumePhase, plumeDx, plumeDy );
    }
`;

}

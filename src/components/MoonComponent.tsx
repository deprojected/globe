import { Line } from '@react-three/drei';
import { invalidate, useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { Sprite, Vector3 } from 'three';
import { HUD_COLOR } from '../utils/HudStyle';
import { GeoUtil } from '../utils/GeoUtil';
import { MoonPhaseUtil } from '../utils/MoonPhaseUtil';
import { useCaptureSize } from '../utils/useCaptureSize';
import { LineShapeUtil } from '../utils/LineShapeUtil';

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
const SPRITE_SCALE = MoonPhaseUtil.SPRITE_SCALE;
/**
 * the unlit part of the disc, so the moon stands out against bright ground
 */
const DARK_FILL = 'rgba(0, 0, 0, 0.5)';

/**
 * the moon's track covers one lunar day, the time until it is in the same direction again, in this many steps
 */
const LUNAR_DAY_MS = 24.8412 * 3600000;
const TRACK_SEGMENTS = 128;
/**
 * the track is not drawn while the moon is farther than this (it moves out to infinity towards the full globe, where the track is faded out anyway)
 */
const TRACK_MAX_DISTANCE = 50;
const UP = new Vector3(0, 1, 0);

/**
 * the moon's track on the flat disc over one lunar day around the instant, like the sun's daily path (see AxisComponent): dashed, the past half day behind the moon, the next half day ahead of it
 * both ends meet opposite the moon, where the track ends in an arrowhead with a short gap before the start, so the offset between the ends (the moon's height changes within a day) shows there, away from the moon
 * undefined where the moon is too far out
 */
const toTrack = (instant: number, degS: number): { path: Vector3[], arrow: Vector3[] } | undefined => {
    const points: Vector3[] = [];
    for (let i = 0; i <= TRACK_SEGMENTS; i++) {
        const point = GeoUtil.toMoonFePosition(instant + (i / TRACK_SEGMENTS - 0.5) * LUNAR_DAY_MS, degS);
        if (!Number.isFinite(point.length()) || point.length() > TRACK_MAX_DISTANCE) {
            return undefined;
        }
        points.push(point);
    }
    // the arrowhead at the end of the track, half a lunar day ahead, pointing the way the moon moves, in the plane of the track
    const tip = points[TRACK_SEGMENTS];
    const tangent = tip.clone().sub(points[TRACK_SEGMENTS - 1]).normalize();
    const side = new Vector3().crossVectors(UP, tangent).normalize();
    const arrow = LineShapeUtil.toChevron(tip, tangent, side, 0.06, 0.06);
    // the track starts half a lunar day back, leaving a short gap in front of the arrowhead
    let start = 0;
    while (start < TRACK_SEGMENTS / 2 && points[start].distanceTo(tip) < LineShapeUtil.PATH_GAP) {
        start++;
    }
    return { path: points.slice(start), arrow };
};

const moonScene = new Vector3();
const sunScene = new Vector3();
const moonScreen = new Vector3();
const sunScreen = new Vector3();

/**
 * the moon, constructed on the bent surface like the sun (see GeoUtil.toMoonFePosition), it does not light the scene
 * shown as a small version of the moon phase graphic (see MoonPhaseUtil.drawDisc), turned on screen so its lit side faces the sun
 * the sprite moves out with the constructed position, as far as the sun towards the full globe, where it is then out of view
 * on the globe a dashed line shows the moon's direction (with the axis layer), from the point where the moon is in zenith, at most GeoUtil.DIRECTION_LINE_MAX_DISTANCE long, faded out towards the flat disc like the earth's axis
 * on the flat disc the moon's track over one lunar day around the instant shows instead (with the axis layer), like the sun's daily path
 * placed inside the tilted group of the scene, like the sun
 *
 * @author deprojected
 * @since 08.12.2026
 */
function MoonComponent(props: IMoonProps) {

    const captureSize = useCaptureSize();
    const { instant, degS, lineVisible } = props;

    const spriteRef = useRef<Sprite>(null);

    // the disc is drawn into a canvas, the texture follows the phase
    const texture = useMemo(() => MoonPhaseUtil.createSpriteTexture(), []);
    useEffect(() => () => texture.dispose(), [texture]);

    const moon = useMemo(() => MoonPhaseUtil.toPhase(instant), [instant]);
    const { phase } = moon;
    useEffect(() => {
        MoonPhaseUtil.drawSpriteTexture(texture, context => {
            context.strokeStyle = HUD_COLOR;
            context.fillStyle = HUD_COLOR;
            MoonPhaseUtil.drawDisc(context, moon, MoonPhaseUtil.SPRITE_RADIUS, DARK_FILL);
        });
        invalidate();
    }, [texture, moon]);

    // the direction from the moon to the sun in the frame of the globe, the sun's constructed position where it is finite, its real direction otherwise (towards the full globe)
    const sunDirection = useMemo(() => {
        const moon = GeoUtil.toMoonFePosition(instant, degS);
        const sun = GeoUtil.toSunFePosition(instant, degS);
        const direction = sun.clone().sub(moon);
        return Number.isFinite(direction.lengthSq()) && direction.lengthSq() > 0 ? direction.normalize() : GeoUtil.getSunDirection(instant);
    }, [instant, degS]);

    // size the sprite and turn it on screen, so the lit side (right in the texture while waxing, left while waning) faces the sun
    useFrame(({ camera, size }) => {
        const sprite = spriteRef.current;
        if (!sprite?.parent) {
            return;
        }
        sprite.getWorldPosition(moonScene);
        // a minimum size on screen, so the disc stays readable when zoomed out
        sprite.scale.setScalar(MoonPhaseUtil.toSpriteScale(moonScene, camera, captureSize));
        sunScene.copy(sprite.position).addScaledVector(sunDirection, SPRITE_SCALE);
        sprite.parent.localToWorld(sunScene);
        moonScreen.copy(moonScene).project(camera);
        sunScreen.copy(sunScene).project(camera);
        // in pixels, y up, so the angle is counterclockwise like the sprite's rotation
        const angle = Math.atan2((sunScreen.y - moonScreen.y) * size.height, (sunScreen.x - moonScreen.x) * size.width);
        sprite.material.rotation = phase < 0.5 ? angle : angle + Math.PI;
    });

    const globeShare = GeoUtil.toGlobeShare(degS);

    const { position, line } = useMemo(() => {
        const position = GeoUtil.toMoonFePosition(instant, degS);
        // the moon lies on the line from the cap's center through the sublunar point (both observers are placed symmetrically around it), the line starts on the surface there
        const [lon, lat] = GeoUtil.getSublunarPoint(instant);
        const ground = GeoUtil.toCapPosition(lon, lat, GeoUtil.toSphereCapGeo(degS, 0));
        return { position, line: [ground, GeoUtil.toMoonScenePosition(instant, degS)] };
    }, [instant, degS]);

    const flatShare = 1 - globeShare;
    const flatVisible = flatShare > 0;
    const track = useMemo(() => lineVisible && flatVisible ? toTrack(instant, degS) : undefined, [instant, degS, lineVisible, flatVisible]);

    // the canvas renders on demand
    useEffect(() => {
        invalidate();
    }, [position, texture, globeShare, lineVisible, track]);

    return (
        <group frustumCulled={false}>
            {
                lineVisible && globeShare > 0 ? <Line points={line} color={LINE_COLOR} lineWidth={1} transparent={true} opacity={0.5 * globeShare} dashed={true} dashSize={0.02} gapSize={0.02} renderOrder={3} /> : null
            }
            {
                track ? <group>
                    <Line points={track.path} color={LINE_COLOR} lineWidth={1} transparent={true} opacity={0.35 * flatShare} dashed={true} dashSize={0.03} gapSize={0.03} renderOrder={3} />
                    <Line points={track.arrow} color={LINE_COLOR} lineWidth={1} transparent={true} opacity={0.35 * flatShare} renderOrder={3} />
                </group> : null
            }
            {
                <sprite ref={spriteRef} renderOrder={MoonPhaseUtil.SPRITE_RENDER_ORDER} position={position} scale={[SPRITE_SCALE, SPRITE_SCALE, SPRITE_SCALE]}>
                    <spriteMaterial transparent={true} depthWrite={false} opacity={1} map={texture} />
                </sprite>
            }
        </group>
    );

}

export default MoonComponent;

import { Quaternion, Vector3 } from 'three';
import { TVec3 } from './IKeyframe';
import { GeoUtil } from './GeoUtil';

const UP = new Vector3(0, 1, 0);
const IDENTITY = new Quaternion();

/**
 * orientation of the geographic content (globe, sun, layers) in the scene
 * on the full globe the content is turned so that the ecliptic plane is horizontal, the earth's axis then shows its tilt (about 23.44 degrees)
 * on the flat disc the content stays upright, the vertical axis is the axis the local sun turns around
 * in between the rotation is blended by the curvature, so the scene changes continuously with degS
 *
 * the smallest rotation that turns the ecliptic pole up is used: the geography stays roughly in view while time passes,
 * as the earth is fixed in the geographic frame the axis then leans to a direction that circles once per sidereal day
 *
 * @author deprojected
 * @since 08.12.2026
 */
export class EclipticTiltUtil {

    /**
     * name of the scene group that holds the geographic content and carries the tilt
     */
    static readonly GEO_FRAME_NAME = 'geo-frame';

    /**
     * share of the full tilt applied at a curvature, 0 on the flat disc, 1 on the full globe, eased at both ends
     */
    static toWeight(degS: number): number {
        const t = Math.min(1, Math.max(0, Math.abs(degS) / 180));
        return t * t * (3 - 2 * t);
    }

    /**
     * direction of the sun around the vertical while the earth is shown rotating (see toQuaternion), as atan2(x, z) in radians
     * -90 degrees puts the sun towards -x, about 35 degrees to the side of the initial camera (see ControlsComponent), so the globe is mostly lit with the terminator in view
     */
    static readonly SUN_AZIMUTH = -Math.PI / 2;

    /**
     * the horizontal direction the north end of the axis leans to on the resting globe (see toQuaternion)
     * to the right in the initial view (see ControlsComponent), like on a desk globe
     */
    static readonly RESTING_LEAN = new Vector3(-2.0413587367693737, 0, 2.992298147113632).normalize();

    /**
     * rotation from the geographic frame (the group holding globe, sun and layers) to the scene
     * resting (not rotating) tilts the axis by the obliquity towards RESTING_LEAN, independent of the time of day: the globe holds still and the sun and the terminator move around it
     * the obliquity barely changes over centuries, so the globe stays put over any range of time, on the flat disc it is upright and the sun circles above it
     * rotating turns the ecliptic pole up and the content around the vertical so the sun stays at SUN_AZIMUTH: the earth then spins under a resting sun, its axis only moves with the seasons
     * the turn around the vertical keeps the ecliptic horizontal, on the flat disc it turns the disc under the sun's daily circle
     */
    static toQuaternion(instant: number, degS: number, rotating: boolean = false, target: Quaternion = new Quaternion()): Quaternion {
        const full = rotating
            ? new Quaternion().setFromUnitVectors(GeoUtil.getEclipticPole(instant), UP)
            : new Quaternion().setFromUnitVectors(UP, EclipticTiltUtil.toRestingAxis(instant));
        target.copy(IDENTITY).slerp(full, EclipticTiltUtil.toWeight(degS));
        if (rotating) {
            // the sun is at most about 47 degrees above or below the horizontal here (declination and partial tilt), so its azimuth is always defined
            const sun = GeoUtil.getSunDirection(instant).applyQuaternion(target);
            const spin = new Quaternion().setFromAxisAngle(UP, EclipticTiltUtil.SUN_AZIMUTH - Math.atan2(sun.x, sun.z));
            target.premultiply(spin);
        }
        return target;
    }

    /**
     * the earth's axis on the resting full globe, tilted from the vertical by the obliquity towards RESTING_LEAN
     */
    static toRestingAxis(instant: number): Vector3 {
        const obliquity = GeoUtil.getEclipticPole(instant).angleTo(UP);
        return UP.clone().multiplyScalar(Math.cos(obliquity)).addScaledVector(EclipticTiltUtil.RESTING_LEAN, Math.sin(obliquity));
    }

    /**
     * the sun relative to the earth's axis, in the geographic frame, all directions in the ecliptic plane except the pole
     * - pole: the ecliptic pole (vertical when the globe is tilted)
     * - lean: the direction the north end of the axis leans to, the trace of the vertical plane through the axis
     * - side: across the lean, the normal of that plane
     * - sun: the direction to the sun
     * - angle: between the sun and the plane through the axis in degrees, about 0 at the solstices (the axis leans towards or away from the sun), about 90 at the equinoxes (sideways to it)
     * the angle does not change over a day: the axis and the sun turn together in the geographic frame
     */
    static toAxisPlane(instant: number): { pole: Vector3, lean: Vector3, side: Vector3, sun: Vector3, angle: number } {
        const pole = GeoUtil.getEclipticPole(instant);
        const lean = UP.clone().addScaledVector(pole, -UP.dot(pole)).normalize();
        const side = new Vector3().crossVectors(pole, lean).normalize();
        const sunDir = GeoUtil.getSunDirection(instant);
        const sun = sunDir.addScaledVector(pole, -sunDir.dot(pole)).normalize();
        const angle = Math.asin(Math.min(1, Math.abs(sun.dot(side)))) * GeoUtil.RAD_TO_GRAD;
        return { pole, lean, side, sun, angle };
    }

    /**
     * a camera view in the geographic frame
     */
    static toLocalView(view: { position: TVec3, target: TVec3 }, quaternion: Quaternion): { position: TVec3, target: TVec3 } {
        return { position: EclipticTiltUtil.toLocal(view.position, quaternion), target: EclipticTiltUtil.toLocal(view.target, quaternion) };
    }

    /**
     * a camera view given in the geographic frame in the scene
     */
    static toSceneView(view: { position: TVec3, target: TVec3 }, quaternion: Quaternion): { position: TVec3, target: TVec3 } {
        return { position: EclipticTiltUtil.toScene(view.position, quaternion), target: EclipticTiltUtil.toScene(view.target, quaternion) };
    }

    /**
     * a scene position in the geographic frame
     */
    static toLocal(position: TVec3, quaternion: Quaternion): TVec3 {
        return new Vector3(...position).applyQuaternion(quaternion.clone().invert()).toArray() as TVec3;
    }

    /**
     * a geographic frame position in the scene
     */
    static toScene(position: TVec3, quaternion: Quaternion): TVec3 {
        return new Vector3(...position).applyQuaternion(quaternion).toArray() as TVec3;
    }

}

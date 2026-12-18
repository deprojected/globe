import { Vector3 } from "three";
import { GeoUtil } from "./GeoUtil";
import { TVec3 } from "./IKeyframe";
import { EclipticTiltUtil } from "./EclipticTiltUtil";
import { IViewApi } from "../components/types/IControlsProps";

/**
 * sampling of the globe surface for its outline on screen, in degrees
 */
const SAMPLE_STEP_DEG = 3;

/**
 * how far the view is moved along the ground at most, in scene units (the flat disk has a radius of about 1.4)
 */
const MAX_SHIFT = 3;

/**
 * bisection steps, 3 / 2^40 is far below a pixel
 */
const BISECTION_STEPS = 40;

/**
 * how far a target may be from the centered one and still count as centered, in scene units (well above the bisection's precision, well below a pixel)
 */
const CENTERED_TOLERANCE = 1e-4;

/**
 * points on the globe surface (no terrain) for the given curvature, the rim included
 */
const toSurfaceSamples = (degS: number): Vector3[] => {
    const sphereCapGeo = GeoUtil.toSphereCapGeo(degS, 0);
    const samples: Vector3[] = [];
    for (let lat = -90; lat <= 90; lat += SAMPLE_STEP_DEG) {
        // a single point at the pole, the rim and every other latitude as a full circle
        const lonStep = lat === 90 ? 360 : SAMPLE_STEP_DEG;
        for (let lon = 0; lon < 360; lon += lonStep) {
            samples.push(GeoUtil.degToSphereCapPos(lon, lat, sphereCapGeo));
        }
    }
    return samples;
};

/**
 * vertical middle of the outline on screen, as the tangent of the angle from the view direction (0 = centered)
 * independent of the camera's field of view and aspect, the camera's up is +y (like OrbitControls)
 * points behind the camera are left out, they are not on screen
 */
const toOutlineMiddle = (samples: Vector3[], position: Vector3, target: Vector3): number => {
    const forward = target.clone().sub(position).normalize();
    const right = forward.clone().cross(new Vector3(0, 1, 0)).normalize();
    const up = right.clone().cross(forward);
    let min = Infinity;
    let max = -Infinity;
    const v = new Vector3();
    for (const sample of samples) {
        v.subVectors(sample, position);
        const z = v.dot(forward);
        if (z <= 1e-6) {
            continue;
        }
        const y = v.dot(up) / z;
        min = Math.min(min, y);
        max = Math.max(max, y);
    }
    return min <= max ? (min + max) / 2 : 0;
};

/**
 * centering of the globe in the view (the "center" button)
 *
 * @author deprojected
 * @since 07.12.2026
 */
export class CenterViewUtil {

    /**
     * a view with the globe's outline centered on screen, at the same camera angles and distance
     * the target first goes back to the globe's center, which centers a sphere
     * a tilted flat disk (or curved cap) then still looks off-center, since its near part appears larger than its far part, so camera and target are moved together along the ground (towards or away from the camera) until the outline is centered vertically
     * sideways the outline is centered already, the view is symmetric to the plane through the camera and the globe's axis
     */
    static toCenteredView(position: TVec3, target: TVec3, degS: number): { position: TVec3, target: TVec3 } {

        // relative to the target, kept while moving
        const offset = new Vector3(position[0] - target[0], position[1] - target[1], position[2] - target[2]);
        const centered = { position: [offset.x, offset.y, offset.z] as TVec3, target: [0, 0, 0] as TVec3 };

        // direction along the ground towards the camera, none when looking straight down or up
        const ground = new Vector3(offset.x, 0, offset.z);
        if (ground.length() < 1e-9 * offset.length()) {
            return centered;
        }
        ground.normalize();

        const samples = toSurfaceSamples(degS);
        const middleAt = (shift: number) => {
            const shiftedTarget = ground.clone().multiplyScalar(shift);
            return toOutlineMiddle(samples, shiftedTarget.clone().add(offset), shiftedTarget);
        };

        let lo = -MAX_SHIFT;
        let hi = MAX_SHIFT;
        let middleLo = middleAt(lo);
        const middleHi = middleAt(hi);
        if (Math.sign(middleLo) === Math.sign(middleHi)) {
            // no centered view within reach, the globe's center is the best guess
            return centered;
        }
        for (let i = 0; i < BISECTION_STEPS; i++) {
            const mid = (lo + hi) / 2;
            const middleMid = middleAt(mid);
            if (Math.sign(middleMid) === Math.sign(middleLo)) {
                lo = mid;
                middleLo = middleMid;
            } else {
                hi = mid;
            }
        }

        const shift = (lo + hi) / 2;
        const shiftedTarget = ground.multiplyScalar(shift);
        return {
            position: [shiftedTarget.x + offset.x, shiftedTarget.y + offset.y, shiftedTarget.z + offset.z],
            target: [shiftedTarget.x, shiftedTarget.y, shiftedTarget.z],
        };

    }

    /**
     * true if the view is centered as toCenteredView would center it (i.e. after the "center" button, not panned since)
     */
    static isCentered(position: TVec3, target: TVec3, degS: number): boolean {
        const centered = CenterViewUtil.toCenteredView(position, target, degS);
        return Math.hypot(centered.target[0] - target[0], centered.target[1] - target[1], centered.target[2] - target[2]) < CENTERED_TOLERANCE;
    }

    /**
     * center the globe in the view (panning moves it away), azimuth, polar and distance stay the same
     * the target goes back to the globe's center, for a tilted flat or curved display it is then moved along the ground until the outline is centered on screen (see toCenteredView)
     * centering works in the geographic frame, which is turned in the scene (see EclipticTiltUtil)
     * @param viewApi the camera, nothing happens while it is not available yet
     * @param rotation whether the earth turns under a resting sun (see ILayerSettings.rotation)
     */
    static centerView(viewApi: IViewApi | undefined, instant: number, degS: number, rotation: boolean): void {
        const view = viewApi?.getView();
        if (!viewApi || !view) {
            return;
        }
        const tilt = EclipticTiltUtil.toQuaternion(instant, degS, rotation);
        const local = EclipticTiltUtil.toLocalView(view, tilt);
        viewApi.setView(EclipticTiltUtil.toSceneView(CenterViewUtil.toCenteredView(local.position, local.target, degS), tilt));
    }

}

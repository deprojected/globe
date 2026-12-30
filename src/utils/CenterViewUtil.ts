import { Vector3 } from "three";
import { CameraHeightUtil } from "./CameraHeightUtil";
import { ICaptureSize } from "./CaptureFrameUtil";
import { GeoUtil } from "./GeoUtil";
import { GreatCircleUtil } from "./GreatCircleUtil";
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
 * bisection steps for the distance of the full view, each centers the view anew; below a pixel too
 */
const FULL_STEPS = 16;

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
 * points behind the camera count as infinitely far up or down, so centering moves towards a view that has the whole surface in front of the camera (left out, a view with all of it behind the camera would count as centered)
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
        const y = z > 1e-6 ? v.dot(up) / z : v.dot(up) < 0 ? -Infinity : Infinity;
        min = Math.min(min, y);
        max = Math.max(max, y);
    }
    // infinitely far both up and down there is no middle, infinitely far to one side the middle is there too
    return min <= max && !(min === -Infinity && max === Infinity) ? (min + max) / 2 : 0;
};

/**
 * how far the outline reaches from the middle of the view, as the largest tangent of the angle from the view direction, Infinity where a part of the surface is not in front of the camera
 * independent of the field of view: on screen the outline reaches this divided by the tangent of half the field of view, so keeping that share keeps its size
 */
const toOutlineReach = (samples: Vector3[], position: Vector3, forward: Vector3): number => {
    let reach = 0;
    const v = new Vector3();
    for (const sample of samples) {
        v.subVectors(sample, position);
        const z = v.dot(forward);
        if (z <= 1e-6) {
            return Infinity;
        }
        reach = Math.max(reach, Math.sqrt(Math.max(0, v.lengthSq() - z * z)) / z);
    }
    return reach;
};

/**
 * how much of the capture frame the outline takes, 1 where it touches an edge of the frame, Infinity where a part of the surface is not in front of the camera
 * the field of view spans the frame's shorter side (see CaptureFrameUtil.toCameraFov)
 */
const toFrameFill = (samples: Vector3[], view: { position: TVec3, target: TVec3 }, fov: number, size: ICaptureSize): number => {
    const position = new Vector3(...view.position);
    const forward = new Vector3(...view.target).sub(position).normalize();
    const right = forward.clone().cross(new Vector3(0, 1, 0));
    if (right.lengthSq() < 1e-18) {
        // straight down or up
        right.set(1, 0, 0);
    }
    right.normalize();
    const up = right.clone().cross(forward);
    const unit = Math.tan(fov * Math.PI / 360) / Math.min(size.width, size.height);
    let fill = 0;
    const v = new Vector3();
    for (const sample of samples) {
        v.subVectors(sample, position);
        const z = v.dot(forward);
        if (z <= 1e-6) {
            return Infinity;
        }
        fill = Math.max(fill, Math.abs(v.dot(right)) / z / (unit * size.width), Math.abs(v.dot(up)) / z / (unit * size.height));
    }
    return fill;
};

/**
 * true if the whole surface is in front of the camera, so it has an outline on screen
 */
const isInFront = (samples: Vector3[], view: { position: TVec3, target: TVec3 }): boolean => {
    const position = new Vector3(...view.position);
    const forward = new Vector3(...view.target).sub(position).normalize();
    const v = new Vector3();
    return samples.every(sample => v.subVectors(sample, position).dot(forward) > 1e-6);
};

/**
 * centering of the globe in the view (the "center" button) and showing all of it (the "zoom full" button)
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
     * close to a curved cap there may be no such view with the whole surface in front of the camera, the target then is the globe's center
     * @param surface the surface (see toSurfaceSamples), given by toFullView, which centers many times
     */
    static toCenteredView(position: TVec3, target: TVec3, degS: number, surface?: Vector3[]): { position: TVec3, target: TVec3 } {

        // relative to the target, kept while moving
        const offset = new Vector3(position[0] - target[0], position[1] - target[1], position[2] - target[2]);
        const centered = { position: [offset.x, offset.y, offset.z] as TVec3, target: [0, 0, 0] as TVec3 };

        // the full globe is centered on its center, without the error of the sampled outline
        if (Math.abs(degS) >= 180) {
            return centered;
        }

        // direction along the ground towards the camera, none when looking straight down or up
        const ground = new Vector3(offset.x, 0, offset.z);
        if (ground.length() < 1e-9 * offset.length()) {
            return centered;
        }
        ground.normalize();

        const samples = surface ?? toSurfaceSamples(degS);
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
        const shifted = {
            position: [shiftedTarget.x + offset.x, shiftedTarget.y + offset.y, shiftedTarget.z + offset.z] as TVec3,
            target: [shiftedTarget.x, shiftedTarget.y, shiftedTarget.z] as TVec3,
        };
        return isInFront(samples, shifted) ? shifted : centered;

    }

    /**
     * a centered view (see toCenteredView) at the same camera angles, from the distance where the whole globe takes FULL_SHARE of the capture frame, so it is whole in captures too
     * @param view in the geographic frame (see EclipticTiltUtil)
     * @param fov the field of view set (see CaptureFrameUtil.toCameraFov)
     */
    static toFullView(view: { position: TVec3, target: TVec3 }, degS: number, fov: number, size: ICaptureSize): { position: TVec3, target: TVec3 } {
        const direction = new Vector3(...view.position).sub(new Vector3(...view.target));
        if (direction.length() < 1e-12) {
            return view;
        }
        direction.normalize();
        const samples = toSurfaceSamples(degS);
        // the middle of a tilted disk moves with the distance, so each distance is tried centered
        const viewAt = (distance: number) => CenterViewUtil.toCenteredView([direction.x * distance, direction.y * distance, direction.z * distance], [0, 0, 0], degS, samples);
        const isWhole = (distance: number) => toFrameFill(samples, viewAt(distance), fov, size) <= CenterViewUtil.FULL_SHARE;
        let lo = 0;
        let hi = 1;
        while (!isWhole(hi) && hi < 1e4) {
            lo = hi;
            hi *= 2;
        }
        for (let i = 0; i < FULL_STEPS; i++) {
            const mid = (lo + hi) / 2;
            if (isWhole(mid)) {
                hi = mid;
            } else {
                lo = mid;
            }
        }
        return viewAt(hi);
    }

    /**
     * the share of the capture frame the whole globe takes after "zoom full", the rest is a margin for the relief, the atmosphere and labels at the edge
     */
    static readonly FULL_SHARE = 0.9;

    /**
     * true if the view is centered as toCenteredView would center it (i.e. after the "center" button, not panned since)
     */
    static isCentered(position: TVec3, target: TVec3, degS: number): boolean {
        const centered = CenterViewUtil.toCenteredView(position, target, degS);
        return Math.hypot(centered.target[0] - target[0], centered.target[1] - target[1], centered.target[2] - target[2]) < CENTERED_TOLERANCE;
    }

    /**
     * the view for another curvature with the surface at the same place on screen, at the same camera angles and distance
     * perspective shows the near half of a tilted flat disk larger than its far half, so with an unchanged camera its outline is lower on screen than the globe's (the geometry itself is centered at every curvature)
     * the view moves by as much as the centered view moves from one curvature to the other: a centered view stays centered, a panned one keeps its pan, switching back restores the view
     * where the surface reaches behind the camera (zoomed in) there is no outline to keep in place, the view is left as it is
     * @param view in the scene
     * @param rotation whether the earth turns under a resting sun (see ILayerSettings.rotation)
     */
    static toViewAtDegS(view: { position: TVec3, target: TVec3 }, instant: number, degSFrom: number, degSTo: number, rotation: boolean): { position: TVec3, target: TVec3 } {
        const targets: TVec3[] = [];
        for (const degS of [degSFrom, degSTo]) {
            const tilt = EclipticTiltUtil.toQuaternion(instant, degS, rotation);
            const local = EclipticTiltUtil.toLocalView(view, tilt);
            const centered = CenterViewUtil.toCenteredView(local.position, local.target, degS);
            // zoomed in is where the surface reaches behind the camera with the target at the globe's center, the centered view moves back from the surface until it does not
            const atCenter = { position: local.position.map((v, i) => v - local.target[i]) as TVec3, target: [0, 0, 0] as TVec3 };
            const samples = toSurfaceSamples(degS);
            if (!isInFront(samples, atCenter) || !isInFront(samples, centered)) {
                return view;
            }
            targets.push(EclipticTiltUtil.toScene(centered.target, tilt));
        }
        const [from, to] = targets;
        const move = (v: TVec3): TVec3 => [v[0] + to[0] - from[0], v[1] + to[1] - from[1], v[2] + to[2] - from[2]];
        return { position: move(view.position), target: move(view.target) };
    }

    /**
     * the view for another field of view with the globe at the same size on screen, the camera moved along its line of sight (the angles stay)
     * while the whole surface is in front of the camera its outline keeps its size; zoomed in further the ground in the middle of the view does (its distance is scaled), the view is left as it is where the middle misses the ground
     * the camera stays MIN_GROUND_DISTANCE before the ground in the middle, and the target, where the camera would come close to it or pass it, moves along by as much
     * @param view in the geographic frame (see EclipticTiltUtil)
     * @param groundDistance from the camera to the ground in the middle of the view, undefined where the line of sight misses it
     */
    static toViewAtFov(view: { position: TVec3, target: TVec3 }, degS: number, fovFrom: number, fovTo: number, groundDistance?: number): { position: TVec3, target: TVec3 } {
        // on screen a size is its tangent over the tangent of half the field of view
        const share = Math.tan(fovTo * Math.PI / 360) / Math.tan(fovFrom * Math.PI / 360);
        const position = new Vector3(...view.position);
        const toTarget = new Vector3(...view.target).sub(position);
        const targetDistance = toTarget.length();
        if (!Number.isFinite(share) || Math.abs(share - 1) < 1e-9 || targetDistance < 1e-12) {
            return view;
        }
        const forward = toTarget.clone().normalize();

        // how far the camera moves towards the target
        let move: number;
        const samples = toSurfaceSamples(degS);
        const reach = toOutlineReach(samples, position, forward);
        if (Number.isFinite(reach)) {
            // the reach grows the closer the camera comes (every point's tangent does), find where it is share times as far
            const wanted = reach * share;
            const reachAt = (m: number) => toOutlineReach(samples, position.clone().addScaledVector(forward, m), forward);
            let lo = 0;
            let hi = 0;
            if (share > 1) {
                // closer: at most to the ground in the middle, or to the target where it misses the ground
                hi = (groundDistance ?? targetDistance) - CenterViewUtil.MIN_GROUND_DISTANCE;
                if (hi <= 0) {
                    return view;
                }
            } else {
                // farther: double the step back until the outline is small enough
                lo = -targetDistance;
                for (let i = 0; i < 60 && reachAt(lo) > wanted; i++) {
                    lo *= 2;
                }
            }
            for (let i = 0; i < BISECTION_STEPS; i++) {
                const mid = (lo + hi) / 2;
                if (reachAt(mid) > wanted) {
                    hi = mid;
                } else {
                    lo = mid;
                }
            }
            move = (lo + hi) / 2;
        } else if (groundDistance !== undefined) {
            move = Math.min(groundDistance * (1 - 1 / share), groundDistance - CenterViewUtil.MIN_GROUND_DISTANCE);
        } else {
            return view;
        }

        const moved = position.addScaledVector(forward, move);
        // the camera keeps a tenth of its distance to the target at least, else the target moves along
        const target = move > targetDistance * 0.9 ? new Vector3(...view.target).addScaledVector(forward, move) : new Vector3(...view.target);
        return { position: [moved.x, moved.y, moved.z], target: [target.x, target.y, target.z] };
    }

    /**
     * the closest the camera comes to the ground in the middle of the view when the field of view widens (see toViewAtFov), the lowest height the controls allow
     */
    static readonly MIN_GROUND_DISTANCE = CameraHeightUtil.MIN_HEIGHT;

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

    /**
     * a view with a place on the ground in the middle, from about as far as the ground in the middle was before
     * the full globe is looked at from straight above the place, its center stays the target, so it turns around it as before; a flat or curved cap is moved instead, seen from the angles before, or closer to straight above where the ground there is seen at a slant
     * @param view in the geographic frame (see EclipticTiltUtil)
     * @param sizeKm what lies at the place is this large, all of it is in the view
     * @param fov the field of view set (see CaptureFrameUtil.toCameraFov)
     */
    static toViewAtPlace(view: { position: TVec3, target: TVec3 }, degS: number, { lon, lat }: { lon: number, lat: number }, sizeKm: number, fov: number): { position: TVec3, target: TVec3 } {
        const cap = GeoUtil.toSphereCapGeo(degS, 0);
        const place = GeoUtil.toCapPosition(lon, lat, cap);
        const normal = GeoUtil.toCapNormal(lon, lat, cap).normalize();
        const position = new Vector3(...view.position);
        const offset = position.clone().sub(new Vector3(...view.target));
        const ground = GeoUtil.intersectSphereCap(position, offset.clone().negate(), degS);
        const distance = ground ? GeoUtil.toCapPosition(ground.lon, ground.lat, cap).distanceTo(position) : offset.length();
        // the length of the size as drawn, along the meridian there
        const toPole = lat > 0 ? -1 : 1;
        const kmPerUnit = GreatCircleUtil.EARTH_RADIUS_KM * GeoUtil.GRAD_TO_RAD / GeoUtil.toCapPosition(lon, lat + toPole, cap).distanceTo(place);
        const nearest = sizeKm / kmPerUnit * CenterViewUtil.PLACE_MARGIN / 2 / Math.tan(fov * Math.PI / 360);
        const isGlobe = Math.abs(degS) >= 180;
        const direction = isGlobe ? normal.clone() : offset.clone().normalize();
        const slant = direction.angleTo(normal);
        if (slant > CenterViewUtil.MAX_SLANT) {
            const axis = direction.clone().cross(normal);
            direction.applyAxisAngle(axis.lengthSq() > 1e-12 ? axis.normalize() : new Vector3(1, 0, 0), slant - CenterViewUtil.MAX_SLANT);
        }
        const moved = place.clone().addScaledVector(direction, Math.max(distance, nearest));
        return { position: moved.toArray(), target: isGlobe ? [0, 0, 0] : place.toArray() };
    }

    /**
     * the view takes this many times the size of what lies at a place (see toViewAtPlace), and sees the ground there at most this far from straight above, in radians
     */
    static readonly PLACE_MARGIN = 1.6;
    static readonly MAX_SLANT = 50 * Math.PI / 180;

    /**
     * bring a place into the middle of the view (see toViewAtPlace), in the geographic frame like centerView
     * @param viewApi the camera, nothing happens while it is not available yet
     * @param rotation whether the earth turns under a resting sun (see ILayerSettings.rotation)
     */
    static goTo(viewApi: IViewApi | undefined, instant: number, degS: number, rotation: boolean, fov: number, place: { lon: number, lat: number }, sizeKm: number): void {
        const view = viewApi?.getView();
        if (!viewApi || !view) {
            return;
        }
        const tilt = EclipticTiltUtil.toQuaternion(instant, degS, rotation);
        const local = EclipticTiltUtil.toLocalView(view, tilt);
        viewApi.setView(EclipticTiltUtil.toSceneView(CenterViewUtil.toViewAtPlace(local, degS, place, sizeKm, fov), tilt));
    }

    /**
     * show the whole globe, centered, from the same camera angles (see toFullView), in the geographic frame like centerView
     * @param viewApi the camera, nothing happens while it is not available yet
     * @param rotation whether the earth turns under a resting sun (see ILayerSettings.rotation)
     */
    static zoomFull(viewApi: IViewApi | undefined, instant: number, degS: number, rotation: boolean, fov: number, size: ICaptureSize): void {
        const view = viewApi?.getView();
        if (!viewApi || !view) {
            return;
        }
        const tilt = EclipticTiltUtil.toQuaternion(instant, degS, rotation);
        const local = EclipticTiltUtil.toLocalView(view, tilt);
        viewApi.setView(EclipticTiltUtil.toSceneView(CenterViewUtil.toFullView(local, degS, fov, size), tilt));
    }

}

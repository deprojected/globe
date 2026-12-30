import { PerspectiveCamera, Vector3 } from 'three';
import { CenterViewUtil } from './CenterViewUtil';
import { CaptureFrameUtil } from './CaptureFrameUtil';
import { EclipticTiltUtil } from './EclipticTiltUtil';
import { GeoUtil } from './GeoUtil';
import { TVec3 } from './IKeyframe';

/**
 * screen y (tangent from the view direction) of a point, camera up is +y
 */
const toScreenY = (point: Vector3, position: TVec3, target: TVec3): number => {
    const p = new Vector3(...position);
    const forward = new Vector3(...target).sub(p).normalize();
    const right = forward.clone().cross(new Vector3(0, 1, 0)).normalize();
    const up = right.clone().cross(forward);
    const v = point.clone().sub(p);
    return v.dot(up) / v.dot(forward);
};

describe('CenterViewUtil', () => {

    it('brings a place into the middle, facing the camera, from as far as before, or far enough for its size', () => {
        for (const degS of [0, 60, 150, 180]) {
            const cap = GeoUtil.toSphereCapGeo(degS, 0);
            for (const [lon, lat] of [[0, 89.9], [170, 10], [-60, -50]]) {
                const from = { position: [1, 2, 3] as TVec3, target: [0.1, 0, 0] as TVec3 };
                const place = GeoUtil.toCapPosition(lon, lat, cap);
                const view = CenterViewUtil.toViewAtPlace(from, degS, { lon, lat }, 1000, 40);
                const position = new Vector3(...view.position);
                const forward = new Vector3(...view.target).sub(position).normalize();
                const toPlace = place.clone().sub(position);
                expect(toPlace.angleTo(forward)).toBeLessThan(1e-5);
                expect(toPlace.negate().angleTo(GeoUtil.toCapNormal(lon, lat, cap))).toBeLessThan(CenterViewUtil.MAX_SLANT + 1e-6);
                expect(position.distanceTo(place)).toBeGreaterThan(1);
                // again changes nothing
                const again = CenterViewUtil.toViewAtPlace(view, degS, { lon, lat }, 1000, 40);
                expect(new Vector3(...again.position).distanceTo(position)).toBeLessThan(1e-6);
                // zoomed in close to it, a larger one is still in the view
                const close = { position: place.clone().addScaledVector(GeoUtil.toCapNormal(lon, lat, cap), 0.01).toArray() as TVec3, target: place.toArray() as TVec3 };
                const [small, large] = [10, 3000].map(km => new Vector3(...CenterViewUtil.toViewAtPlace(close, degS, { lon, lat }, km, 40).position).distanceTo(place));
                expect(large).toBeGreaterThan(small * 5);
            }
        }
    });

    it('zoomed in, centers a tilted disc or cap with all of it in front of the camera, or goes back to the center of the globe', () => {
        const direction = new Vector3(0.1, 2.4, 3.7).normalize();
        for (const degS of [0, 30, 90]) {
            const cap = GeoUtil.toSphereCapGeo(degS, 0);
            for (const distance of [1.5, 1.2, 1, 0.8, 0.5, 0.2]) {
                const from = direction.clone().multiplyScalar(distance);
                const view = CenterViewUtil.toCenteredView([from.x, from.y, from.z], [0, 0, 0], degS);
                const p = new Vector3(...view.position);
                expect(p.clone().sub(new Vector3(...view.target)).distanceTo(from)).toBeLessThan(1e-9);
                if (Math.hypot(...view.target) === 0) {
                    // only close to a curved cap
                    expect(degS).toBeGreaterThan(0);
                    expect(distance).toBeLessThan(0.8);
                    continue;
                }
                const forward = new Vector3(...view.target).sub(p).normalize();
                const ys: number[] = [];
                for (let lat = -90; lat <= 90; lat += 3) {
                    for (let lon = 0; lon < 360; lon += 3) {
                        const point = GeoUtil.degToSphereCapPos(lon, lat, cap);
                        expect(point.clone().sub(p).dot(forward)).toBeGreaterThan(0);
                        ys.push(toScreenY(point, view.position, view.target));
                    }
                }
                expect(Math.max(...ys) + Math.min(...ys)).toBeCloseTo(0, 5);
            }
        }
    });

    it('leaves a zoomed in view of a tilted disc as it is when the curvature changes', () => {
        const close = { position: [0.3, 0.27, 0.6] as TVec3, target: [0.3, 0, 0.18] as TVec3 };
        expect(CenterViewUtil.toViewAtDegS(close, Date.UTC(2026, 11, 28), 0, 30, false)).toBe(close);
    });

    describe('toFullView', () => {

        const from = { position: [0.4, 2.5, 3.2] as TVec3, target: [0.3, 0.1, -0.5] as TVec3 };
        const toDirection = (view: { position: TVec3, target: TVec3 }) => new Vector3(...view.position).sub(new Vector3(...view.target)).normalize();

        it('shows the whole globe from the same direction, at any curvature, field of view and shape of the frame', () => {
            for (const degS of [0, 90, 180]) {
                const cap = GeoUtil.toSphereCapGeo(degS, 0);
                for (const fov of [10, 40, 120]) {
                    for (const size of CaptureFrameUtil.SIZES) {
                        const view = CenterViewUtil.toFullView(from, degS, fov, size);
                        expect(toDirection(view).distanceTo(toDirection(from))).toBeLessThan(1e-9);
                        // the outline against the frame, as three.js projects it
                        const camera = new PerspectiveCamera(CaptureFrameUtil.toCameraFov(fov, size.width / size.height, size), size.width / size.height, 0.001, 1000);
                        camera.position.set(...view.position);
                        camera.lookAt(...view.target);
                        camera.updateMatrixWorld();
                        let reach = 0;
                        let behind = 0;
                        for (let lat = -90; lat <= 90; lat += 3) {
                            for (let lon = 0; lon < 360; lon += 3) {
                                const point = GeoUtil.degToSphereCapPos(lon, lat, cap);
                                behind += point.clone().applyMatrix4(camera.matrixWorldInverse).z >= 0 ? 1 : 0;
                                const p = point.project(camera);
                                reach = Math.max(reach, Math.abs(p.x), Math.abs(p.y));
                            }
                        }
                        expect(behind).toBe(0);
                        if (degS === 90 && fov === 120) {
                            // seen that wide the near part of a curved map would get behind the camera before the map fills the frame
                            expect(reach).toBeLessThan(CenterViewUtil.FULL_SHARE);
                        } else {
                            expect(reach).toBeCloseTo(CenterViewUtil.FULL_SHARE, 2);
                        }
                    }
                }
            }
        });

        it('gives the same view again, also looking straight down', () => {
            const size = CaptureFrameUtil.DEFAULT_SIZE;
            const full = CenterViewUtil.toFullView(from, 0, 40, size);
            CenterViewUtil.toFullView(full, 0, 40, size).position.forEach((v, i) => expect(v).toBeCloseTo(full.position[i], 6));
            const down = CenterViewUtil.toFullView({ position: [0, 1.2, 0], target: [0, 0, 0] }, 0, 40, size);
            expect(down.position[1]).toBeGreaterThan(1.2);
            expect(down.position.every(Number.isFinite)).toBe(true);
        });

    });

    // camera tilted 50° from straight down, panned away from the center
    const position: TVec3 = [0.4, 2.5, 3.2];
    const target: TVec3 = [0.4, 0.1, 0.2];

    it('centers the rim of a tilted flat disk on screen, at the same angles and distance', () => {
        const view = CenterViewUtil.toCenteredView(position, target, 0.01);
        const rim = GeoUtil.toSphereCapGeo(0.01, 0);
        // the near and far points of the rim (the camera looks along -z), the extremes of the outline on screen
        const near = GeoUtil.degToSphereCapPos(90, -90, rim);
        const far = GeoUtil.degToSphereCapPos(270, -90, rim);
        expect(near.z).toBeGreaterThan(1.4);
        expect(far.z).toBeLessThan(-1.4);
        const ys = [near, far].map(p => toScreenY(p, view.position, view.target));
        expect(ys[0] + ys[1]).toBeCloseTo(0, 6);
        // the disk's center itself was in the middle before, it is now above it (the near half appears larger)
        expect(toScreenY(new Vector3(), view.position, view.target)).toBeGreaterThan(0);
        // camera relative to the target unchanged
        expect(view.position.map((c, i) => c - view.target[i])).toEqual(position.map((c, i) => expect.closeTo(c - target[i], 10)));
        // moved along the ground only
        expect(view.target[1]).toBe(0);
    });

    it('tells a centered view from a panned one', () => {
        const view = CenterViewUtil.toCenteredView(position, target, 0.01);
        expect(CenterViewUtil.isCentered(view.position, view.target, 0.01)).toBe(true);
        expect(CenterViewUtil.isCentered(position, target, 0.01)).toBe(false);
    });

    it('centers a sphere on its center', () => {
        const view = CenterViewUtil.toCenteredView(position, target, 180);
        // within the sampling of the surface (3°), far below a pixel
        view.target.forEach(c => expect(c).toBeCloseTo(0, 4));
    });

    describe('toViewAtDegS', () => {

        const instant = Date.UTC(2026, 11, 18, 12);
        const start = { position: [-2.99, 2.17, -2.04] as TVec3, target: [0, 0, 0] as TVec3 };

        it('keeps a centered view centered from the globe to the flat disc and back', () => {
            for (const rotation of [false, true]) {
                const flat = CenterViewUtil.toViewAtDegS(start, instant, 180, 0, rotation);
                const tilt = EclipticTiltUtil.toQuaternion(instant, 0, rotation);
                const local = EclipticTiltUtil.toLocalView(flat, tilt);
                expect(CenterViewUtil.isCentered(local.position, local.target, 0)).toBe(true);
                // moved towards the camera, whose angles and distance stay
                expect(Math.hypot(...flat.target)).toBeGreaterThan(0.2);
                flat.position.forEach((c, i) => expect(c - flat.target[i]).toBeCloseTo(start.position[i], 9));
                const back = CenterViewUtil.toViewAtDegS(flat, instant, 0, 180, rotation);
                back.position.forEach((c, i) => expect(c).toBeCloseTo(start.position[i], 9));
                back.target.forEach(c => expect(c).toBeCloseTo(0, 9));
            }
        });

        it('keeps the pan', () => {
            const pan = [0.3, 0.1, -0.2];
            const panned = { position: start.position.map((c, i) => c + pan[i]) as TVec3, target: pan as TVec3 };
            const flat = CenterViewUtil.toViewAtDegS(start, instant, 180, 0, false);
            const flatPanned = CenterViewUtil.toViewAtDegS(panned, instant, 180, 0, false);
            flatPanned.target.forEach((c, i) => expect(c - flat.target[i]).toBeCloseTo(pan[i], 9));
        });

        it('leaves a view the surface reaches behind as it is', () => {
            const close = { position: [0, 0.6, 1.0] as TVec3, target: [0, 0, 0] as TVec3 };
            expect(CenterViewUtil.toViewAtDegS(close, instant, 180, 0, false)).toBe(close);
        });

    });

    it('keeps the target at the center when looking straight down', () => {
        const view = CenterViewUtil.toCenteredView([0.3, 3, 0.2], [0.3, 0, 0.2], 0.01);
        expect(view).toEqual({ position: [0, 3, 0], target: [0, 0, 0] });
    });

    describe('toViewAtFov', () => {

        /**
         * how far the outline of the full globe reaches on screen, as a share of half the view's height
         */
        const toScreenReach = (view: { position: TVec3, target: TVec3 }, fov: number) => {
            const p = new Vector3(...view.position);
            const forward = new Vector3(...view.target).sub(p).normalize();
            const cap = GeoUtil.toSphereCapGeo(180, 0);
            let reach = 0;
            for (let lat = -90; lat <= 90; lat += 3) {
                for (let lon = 0; lon < 360; lon += 3) {
                    const v = GeoUtil.degToSphereCapPos(lon, lat, cap).sub(p);
                    const z = v.dot(forward);
                    reach = Math.max(reach, Math.sqrt(v.lengthSq() - z * z) / z);
                }
            }
            return reach / Math.tan(fov * Math.PI / 360);
        };
        const far = { position: [0, 2.4, 3.6] as TVec3, target: [0, 0, 0] as TVec3 };

        it('keeps the globe at its size on screen, the camera moved along its line of sight', () => {
            // the real distance to the ground, the widest view comes close to it
            const ground = new Vector3(...far.position).length() - GeoUtil.toSphereCapGeo(180, 0).radius;
            for (const fov of [10, 25, 70, 100, 120]) {
                const view = CenterViewUtil.toViewAtFov(far, 180, 40, fov, ground);
                expect(toScreenReach(view, fov)).toBeCloseTo(toScreenReach(far, 40), 4);
                expect(view.target).toEqual(far.target);
                const direction = new Vector3(...view.position).normalize();
                expect(direction.distanceTo(new Vector3(...far.position).normalize())).toBeLessThan(1e-9);
            }
        });

        it('moves closer for a wider view and back again', () => {
            const wide = CenterViewUtil.toViewAtFov(far, 180, 40, 90, 3);
            expect(new Vector3(...wide.position).length()).toBeLessThan(new Vector3(...far.position).length());
            const back = CenterViewUtil.toViewAtFov(wide, 180, 90, 40, 3);
            back.position.forEach((v, i) => expect(v).toBeCloseTo(far.position[i], 6));
        });

        it('zoomed in, keeps the ground in the middle at its size and stays before it', () => {
            // just above the north pole, looking down at a slant, the surface behind the camera too
            const top = GeoUtil.toSphereCapGeo(180, 0);
            const close = { position: [0, top.center + top.radius + 0.02, 0] as TVec3, target: [0, top.center + top.radius - 0.2, -0.5] as TVec3 };
            const ground = 0.1;
            const view = CenterViewUtil.toViewAtFov(close, 180, 40, 60, ground);
            const moved = new Vector3(...close.position).distanceTo(new Vector3(...view.position));
            // the distance to the ground times the tangent of half the field of view stays the same
            expect((ground - moved) * Math.tan(30 * Math.PI / 180)).toBeCloseTo(ground * Math.tan(20 * Math.PI / 180), 9);
            const widest = CenterViewUtil.toViewAtFov(close, 180, 10, 100, ground);
            expect(new Vector3(...close.position).distanceTo(new Vector3(...widest.position))).toBeLessThan(ground);
            expect(CenterViewUtil.toViewAtFov(close, 180, 40, 60)).toBe(close);
        });

        it('leaves the view as it is for the same field of view', () => {
            expect(CenterViewUtil.toViewAtFov(far, 180, 40, 40, 3)).toBe(far);
        });

    });

});

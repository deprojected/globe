import { Vector3 } from 'three';
import { CenterViewUtil } from './CenterViewUtil';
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

    it('keeps the target at the center when looking straight down', () => {
        const view = CenterViewUtil.toCenteredView([0.3, 3, 0.2], [0.3, 0, 0.2], 0.01);
        expect(view).toEqual({ position: [0, 3, 0], target: [0, 0, 0] });
    });

});

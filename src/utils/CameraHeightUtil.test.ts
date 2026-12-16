import { Vector3 } from "three";
import { CameraHeightUtil } from "./CameraHeightUtil";
import { GeoUtil } from "./GeoUtil";
import { GroundLabelUtil } from "./GroundLabelUtil";

describe('CameraHeightUtil', () => {

    it('measures the height over the sea of the globe', () => {
        const { radius, center } = GeoUtil.toSphereCapGeo(180, 0);
        const sea = radius + GroundLabelUtil.toOffH(0, 0);
        const { height, overCap } = CameraHeightUtil.toHeight(new Vector3(0, center + sea + 0.01, 0), 180);
        expect(height).toBeCloseTo(0.01, 9);
        expect(overCap).toBe(true);
        expect(CameraHeightUtil.toHeight(new Vector3(sea - 0.01, center, 0), 180).height).toBeCloseTo(-0.01, 9);
    });

    it('takes the height as the distance where the camera is above the drawn surface', () => {
        const { radius, center } = GeoUtil.toSphereCapGeo(180, 0);
        const sea = radius + GroundLabelUtil.toOffH(0, 0);
        expect(CameraHeightUtil.toHeight(new Vector3(0, center + sea + 0.01, 0), 180).distance).toBeCloseTo(0.01, 9);
        expect(CameraHeightUtil.toHeight(new Vector3(0, 4, 0), 0).distance).toBeCloseTo(CameraHeightUtil.toHeight(new Vector3(0, 4, 0), 0).height, 9);
    });

    it('measures to the rim beside a flat disc, not to the plane it lies in', () => {
        // the rim of the disc at sea level
        const rim = GeoUtil.degToSphereCapPos(0, -90, GeoUtil.toSphereCapGeo(0, GroundLabelUtil.toOffH(0, 0)));
        const rimRadius = Math.hypot(rim.x, rim.z);
        [0.1, 0.01, 0, -0.1].forEach(y => {
            const { overCap, distance } = CameraHeightUtil.toHeight(new Vector3(5, y, 0), 0);
            expect(overCap).toBe(false);
            expect(distance).toBeCloseTo(Math.hypot(5 - rimRadius, y - rim.y), 4);
        });
        // looking at it edge-on, the steps are as far from the disc as above it
        const side = CameraHeightUtil.toHeight(new Vector3(5, 0.01, 0), 0).distance;
        expect(CameraHeightUtil.toRotateSpeed(side, 5)).toBeCloseTo(5 / 15, 3);
        expect(CameraHeightUtil.toZoomSpeed(side, 5)).toBe(CameraHeightUtil.ZOOM_SPEED);
    });

    it('measures to the underside below a flat disc', () => {
        const { height, distance } = CameraHeightUtil.toHeight(new Vector3(0, -4, 0), 0);
        expect(height).toBeLessThan(0);
        expect(distance).toBeCloseTo(4, 2);
        expect(CameraHeightUtil.toNear(distance)).toBe(CameraHeightUtil.NEAR_MAX);
        expect(CameraHeightUtil.toRotateSpeed(distance, 4)).toBeCloseTo(4 / 15, 3);
    });

    it('keeps the distance to a curved cap and the full globe', () => {
        const geo = GeoUtil.toSphereCapGeo(90, 0);
        const sea = geo.radius + GroundLabelUtil.toOffH(0, 0);
        // straight below the cap of 90°, the rim is nearest: sideways at the height of the center
        const below = new Vector3(0, geo.center - 4, 0);
        expect(CameraHeightUtil.toHeight(below, 90).distance).toBeCloseTo(Math.hypot(4, sea), 6);
        // inside the full globe
        const inside = CameraHeightUtil.toHeight(new Vector3(0, 0.5, 0), 180);
        expect(inside.distance).toBeCloseTo(-inside.height, 6);
    });

    it('brings the near plane closer with the height, never farther than before', () => {
        expect(CameraHeightUtil.toNear(3)).toBe(CameraHeightUtil.NEAR_MAX);
        expect(CameraHeightUtil.toNear(0.01)).toBeCloseTo(0.005);
        expect(CameraHeightUtil.toNear(-1)).toBe(CameraHeightUtil.NEAR_MIN);
    });

    it('makes wheel steps a share of the height near the surface, as before far from it', () => {
        expect(CameraHeightUtil.toZoomSpeed(3, 4)).toBe(CameraHeightUtil.ZOOM_SPEED);
        const targetDistance = 1.001;
        const height = 0.001;
        const step = targetDistance * (1 - Math.pow(0.95, CameraHeightUtil.toZoomSpeed(height, targetDistance)));
        expect(step / height).toBeCloseTo(CameraHeightUtil.ZOOM_STEP_SHARE);
    });

    it('slows rotation near the surface, as before far from it', () => {
        expect(CameraHeightUtil.toRotateSpeed(2, 3)).toBeCloseTo(3 / 15);
        expect(CameraHeightUtil.toRotateSpeed(0.001, 1)).toBeCloseTo(0.001 * CameraHeightUtil.ROTATE_PER_HEIGHT);
    });

});

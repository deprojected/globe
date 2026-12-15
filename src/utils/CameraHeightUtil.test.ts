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

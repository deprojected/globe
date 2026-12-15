import { Vector3 } from "three";
import { IRasterData } from "../raster/IRasterData";
import { GeoUtil } from "./GeoUtil";
import { GroundLabelUtil } from "./GroundLabelUtil";

/**
 * the camera's height over the visible surface (the sea, or the terrain at its relief), and what follows from it:
 * how close the near plane may be, how far a wheel step and a drag move, and how low the camera may go
 *
 * @author deprojected
 * @since 15.12.2026
 */
export class CameraHeightUtil {

    /**
     * the lowest the camera goes over the surface (about 3 km on the globe)
     */
    static readonly MIN_HEIGHT = 0.0005;

    /**
     * the near plane as a share of the height, everything on the surface below the camera stays in front of it
     */
    static readonly NEAR_SHARE = 0.5;

    /**
     * the near plane far from the globe, and the closest it gets
     */
    static readonly NEAR_MAX = 0.1;
    static readonly NEAR_MIN = 0.00005;

    /**
     * the zoom speed of the orbit controls far from the globe
     */
    static readonly ZOOM_SPEED = 2;

    /**
     * a wheel step moves the camera at most this share of its height
     */
    static readonly ZOOM_STEP_SHARE = 0.3;

    /**
     * the rotate speed by height, so the ground keeps up with the pointer near the surface (with a field of view of 40°)
     */
    static readonly ROTATE_PER_HEIGHT = 0.12;

    /**
     * height of a position (in the geographic frame) over the surface, overCap false where the position is beyond the drawn part of a flattened globe (nothing below it)
     */
    static toHeight(position: Vector3, degS: number, rasterData?: IRasterData, reliefHeight = 1): { height: number, overCap: boolean } {
        const sphereCapGeo = GeoUtil.toSphereCapGeo(degS, 0);
        const offset = position.clone().sub(new Vector3(0, sphereCapGeo.center, 0));
        const { lon, lat, rawLat } = GeoUtil.capOffsetToDeg(offset, sphereCapGeo);
        const height = offset.length() - sphereCapGeo.radius - GroundLabelUtil.toOffH(lon, lat, rasterData, reliefHeight);
        return { height, overCap: rawLat >= -90 - 1e-6 };
    }

    /**
     * the near plane for a camera at this height
     */
    static toNear(height: number): number {
        return Math.max(CameraHeightUtil.NEAR_MIN, Math.min(CameraHeightUtil.NEAR_MAX, height * CameraHeightUtil.NEAR_SHARE));
    }

    /**
     * the zoom speed for a camera at this height and this distance to the target of the controls (a wheel step scales the distance by 0.95 ^ zoomSpeed)
     */
    static toZoomSpeed(height: number, targetDistance: number): number {
        const share = Math.min(0.9, Math.max(1e-6, height) * CameraHeightUtil.ZOOM_STEP_SHARE / Math.max(1e-6, targetDistance));
        return Math.min(CameraHeightUtil.ZOOM_SPEED, Math.log(1 - share) / Math.log(0.95));
    }

    /**
     * the rotate speed for a camera at this height and this distance to the target of the controls
     */
    static toRotateSpeed(height: number, targetDistance: number): number {
        return Math.min(targetDistance / 15, Math.max(1e-6, height) * CameraHeightUtil.ROTATE_PER_HEIGHT);
    }

}

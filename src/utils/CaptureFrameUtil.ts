/**
 * a size of captured frames, in pixels
 */
export interface ICaptureSize {
    /**
     * the shape, width to height, as stored and shown
     */
    id: string;
    width: number;
    height: number;
}

/**
 * the capture frame: the part of the view that ends up in captured frames, of the shape of the size chosen, and the camera's field of view that makes the frame show the field of view set
 * the frame's shorter side is what everything is measured by: the field of view spans it, labels and the frame info are sized to it, so the globe is whole in an upright frame too
 * without dependencies, so the scene's utils can use it (ScreenshotUtil imports FrameInfoUtil, which imports MoonPhaseUtil)
 *
 * @author deprojected
 * @since 24.12.2026
 */
export class CaptureFrameUtil {

    /**
     * the sizes to choose from, even numbers, as video encoders need them
     */
    static readonly SIZES: ICaptureSize[] = [
        { id: '16:10', width: 1280, height: 800 },
        { id: '16:9', width: 1920, height: 1080 },
        { id: '1:1', width: 1080, height: 1080 },
        { id: '9:16', width: 1080, height: 1920 },
    ];
    static readonly DEFAULT_SIZE: ICaptureSize = CaptureFrameUtil.SIZES[0];
    /**
     * the frame's shorter side in layout units: the frame info and the labels are laid out for a frame of 1280 x 800 pixels and scaled to larger ones (see toLayout)
     */
    static readonly LAYOUT_SIDE = 800;
    /**
     * the widest the camera's field of view gets on a very narrow view, in degrees
     */
    static readonly FOV_CAMERA_MAX = 170;

    /**
     * the size of an id, i.e. as stored, the default for an unknown one
     */
    static toSize(id: string | null | undefined): ICaptureSize {
        return CaptureFrameUtil.SIZES.find(size => size.id === id) ?? CaptureFrameUtil.DEFAULT_SIZE;
    }

    /**
     * width over height
     */
    static toAspect(size: ICaptureSize): number {
        return size.width / size.height;
    }

    /**
     * the frame in layout units, its shorter side LAYOUT_SIDE, and the pixels of the output per unit
     */
    static toLayout(size: ICaptureSize): { width: number, height: number, scale: number } {
        const scale = Math.min(size.width, size.height) / CaptureFrameUtil.LAYOUT_SIDE;
        return { width: size.width / scale, height: size.height / scale, scale };
    }

    /**
     * the part of a view (of the given size, in css pixels or in pixels of the canvas) that ends up in a capture, the frame, of the output's shape and centered:
     * the view's full height where it is wider than the output (cropped left and right), its full width where it is narrower (a band, cropped above and below, i.e. a phone held upright)
     * the camera's field of view applies to the frame's shorter side (see toCameraFov), so a frame shows the same on any screen
     */
    static getCaptureRect(viewW: number, viewH: number, size: ICaptureSize): { x: number, y: number, w: number, h: number } {
        const aspect = CaptureFrameUtil.toAspect(size);
        const w = Math.min(viewW, viewH * aspect);
        const h = viewH * CaptureFrameUtil.toHeightShare(viewH > 0 ? viewW / viewH : aspect, size);
        return { x: (viewW - w) / 2, y: (viewH - h) / 2, w, h };
    }

    /**
     * the pixel ratio at which the frame (see getCaptureRect, in css pixels) has the pixels of the output, undefined where the canvas has as many already: scaling those down is smoother than drawing fewer
     * a trace larger than exact, as the renderer rounds the pixels down
     * @param pixelRatio the canvas's current pixel ratio
     */
    static toCaptureRatio(rect: { w: number, h: number }, size: ICaptureSize, pixelRatio: number): number | undefined {
        if (!(rect.w > 0 && rect.h > 0)) {
            return undefined;
        }
        const ratio = size.width / rect.w;
        return ratio > pixelRatio ? ratio * (1 + 1e-9) : undefined;
    }

    /**
     * the share of a view's height the frame's height takes, 1 where the view is at least as wide as the output, less in a band
     */
    private static toHeightShare(aspect: number, size: ICaptureSize): number {
        return Number.isFinite(aspect) && aspect > 0 ? Math.min(1, aspect / CaptureFrameUtil.toAspect(size)) : 1;
    }

    /**
     * the frame's shorter side as a share of the view's height (see getCaptureRect), 1 for a frame at least as wide as high in a view at least as wide as the frame, less in a band or for an upright frame
     * sizes on screen measured in layout units (labels, axis letters, the sun and the moon) take it into account, LAYOUT_SIDE is the frame's shorter side, not the view's height
     * @param aspect width over height of the view (i.e. the camera's aspect)
     */
    static toFrameShare(aspect: number, size: ICaptureSize): number {
        return CaptureFrameUtil.toHeightShare(aspect, size) * Math.min(1, CaptureFrameUtil.toAspect(size));
    }

    /**
     * the camera's vertical field of view for a view, so the frame's shorter side spans the field of view set (in a band or around an upright frame the camera sees more), in degrees
     * the same as the field of view set where the frame's shorter side is the view's height; kept below FOV_CAMERA_MAX for views of extreme narrowness
     * @param aspect width over height of the view (i.e. the camera's aspect)
     */
    static toCameraFov(fov: number, aspect: number, size: ICaptureSize): number {
        const share = CaptureFrameUtil.toFrameShare(aspect, size);
        if (share >= 1) {
            return fov;
        }
        return Math.min(CaptureFrameUtil.FOV_CAMERA_MAX, Math.atan(Math.tan(fov * Math.PI / 360) / share) * 360 / Math.PI);
    }

}

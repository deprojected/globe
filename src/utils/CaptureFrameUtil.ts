/**
 * the capture frame: the part of the view that ends up in captured frames, always of the output's aspect (16:10), and the camera's field of view that makes the frame show the field of view set
 * without dependencies, so the scene's utils can use it (ScreenshotUtil imports FrameInfoUtil, which imports MoonPhaseUtil)
 *
 * @author deprojected
 * @since 24.12.2026
 */
export class CaptureFrameUtil {

    /**
     * the size of captured frames in pixels
     */
    static readonly OUTPUT_DIM_X = 1280;
    static readonly OUTPUT_DIM_Y = 800;
    /**
     * width over height of captured frames, 16:10
     */
    static readonly OUTPUT_ASPECT = CaptureFrameUtil.OUTPUT_DIM_X / CaptureFrameUtil.OUTPUT_DIM_Y;
    /**
     * the widest the camera's field of view gets on a very narrow view, in degrees
     */
    static readonly FOV_CAMERA_MAX = 170;

    /**
     * the part of a view (of the given size, in css pixels or in pixels of the canvas) that ends up in a capture, the frame, always of the output's aspect (16:10) and centered:
     * the view's full height where it is wider than the output (cropped left and right), its full width where it is narrower (a band, cropped above and below, i.e. a phone held upright)
     * the camera's field of view applies to the frame's height (see toCameraFov), so a frame shows the same on any screen
     */
    static getCaptureRect(viewW: number, viewH: number): { x: number, y: number, w: number, h: number } {
        const share = CaptureFrameUtil.toFrameShare(viewH > 0 ? viewW / viewH : CaptureFrameUtil.OUTPUT_ASPECT);
        const w = Math.min(viewW, viewH * CaptureFrameUtil.OUTPUT_ASPECT);
        const h = viewH * share;
        return { x: (viewW - w) / 2, y: (viewH - h) / 2, w, h };
    }

    /**
     * the share of a view's height the frame takes (see getCaptureRect), 1 where the view is at least as wide as the output, less in a band
     * sizes on screen measured in output pixels (labels, the frame info) take it into account, OUTPUT_DIM_Y is the frame's height, not the view's
     * @param aspect width over height of the view (i.e. the camera's aspect)
     */
    static toFrameShare(aspect: number): number {
        return Number.isFinite(aspect) && aspect > 0 ? Math.min(1, aspect / CaptureFrameUtil.OUTPUT_ASPECT) : 1;
    }

    /**
     * the camera's vertical field of view for a view, so the frame's height spans the field of view set (in a band the camera sees more above and below), in degrees
     * the same as the field of view set where the view is at least as wide as the output; kept below FOV_CAMERA_MAX for views of extreme narrowness
     * @param aspect width over height of the view (i.e. the camera's aspect)
     */
    static toCameraFov(fov: number, aspect: number): number {
        const share = CaptureFrameUtil.toFrameShare(aspect);
        if (share >= 1) {
            return fov;
        }
        return Math.min(CaptureFrameUtil.FOV_CAMERA_MAX, Math.atan(Math.tan(fov * Math.PI / 360) / share) * 360 / Math.PI);
    }

}

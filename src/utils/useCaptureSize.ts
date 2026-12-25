import { createContext, useContext } from "react";
import { CaptureFrameUtil, ICaptureSize } from "./CaptureFrameUtil";

/**
 * the size of captured frames chosen in the capture tab, provided by the UserInterfaceComponent, also inside the canvas (r3f passes contexts on)
 * a context, as the frame, the overlay, the camera and everything sized in output pixels (labels, axis letters, the sun and the moon) take it, deep in the scene
 *
 * @author deprojected
 * @since 25.12.2026
 */
export const CaptureSizeContext = createContext<ICaptureSize>(CaptureFrameUtil.DEFAULT_SIZE);

export const useCaptureSize = (): ICaptureSize => useContext(CaptureSizeContext);

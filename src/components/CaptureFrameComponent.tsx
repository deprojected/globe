import { useEffect, useRef, useState } from "react";
import { CaptureFrameUtil } from "../utils/CaptureFrameUtil";
import { useCaptureSize } from "../utils/useCaptureSize";

/**
 * overlay marking the part of the view that ends up in frames captured by the ScreenshotUtil, always shown
 * rendered as dom (outside the webgl canvas), so it does not appear in captured frames
 * covers the same area as the scene canvas (both fill their parent) and follows its size
 * the frame info is previewed by the HudComponent
 *
 * @author deprojected
 * @since 05.12.2026
 */
function CaptureFrameComponent() {

    const containerRef = useRef<HTMLDivElement>(null);
    const [viewSize, setViewSize] = useState<{ w: number, h: number }>({ w: 0, h: 0 });

    useEffect(() => {
        const container = containerRef.current;
        if (!container) {
            return;
        }
        const resizeObserver = new ResizeObserver(() => {
            setViewSize({ w: container.clientWidth, h: container.clientHeight });
        });
        resizeObserver.observe(container);
        return () => resizeObserver.disconnect();
    }, []);

    const captureSize = useCaptureSize();
    const rect = CaptureFrameUtil.getCaptureRect(viewSize.w, viewSize.h, captureSize);

    // cropped left and right on a wide view, above and below on a narrow one
    const cropped = rect.w < viewSize.w - 0.5 || rect.h < viewSize.h - 0.5;

    return (
        <div
            ref={containerRef}
            style={{
                position: 'absolute',
                top: 0,
                left: 0,
                width: '100%',
                height: '100%',
                overflow: 'hidden',
                pointerEvents: 'none',
                userSelect: 'none',
                zIndex: 5,
            }}
        >
            <div
                style={{
                    position: 'absolute',
                    left: `${rect.x}px`,
                    top: `${rect.y}px`,
                    width: `${rect.w}px`,
                    height: `${rect.h}px`,
                    boxSizing: 'border-box',
                    border: '1px dashed rgba(230, 200, 74, 0.6)',
                    // dim everything outside the capture area
                    boxShadow: cropped ? '0 0 0 100vmax rgba(0, 0, 0, 0.35)' : 'none',
                }}
            />
        </div>
    );

}

export default CaptureFrameComponent;

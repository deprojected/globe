import { useEffect, useRef, useState } from "react";
import { ScreenshotUtil } from "../utils/ScreenshotUtil";

/**
 * overlay marking the part of the view that ends up in frames captured by the ScreenshotUtil
 * rendered as dom (outside the webgl canvas), so it does not appear in captured frames
 * covers the same area as the scene canvas (both fill their parent) and follows its size
 *
 * @author deprojected
 * @since 05.12.2026
 */
function CaptureFrameComponent(props: { visible: boolean }) {

    const { visible } = props;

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

    const rect = ScreenshotUtil.getCaptureRect(viewSize.w, viewSize.h);
    const cropped = rect.w < viewSize.w - 0.5;
    const labelStyle: React.CSSProperties = {
        position: 'absolute',
        bottom: '6px',
        right: '8px',
        color: 'rgba(230, 200, 74, 0.8)',
        fontFamily: 'Consolas, "Courier New", monospace',
        fontSize: '11px',
    };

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
                display: visible ? 'block' : 'none',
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
            >
                <span style={labelStyle}>
                    capture {ScreenshotUtil.OUTPUT_DIM_X} × {ScreenshotUtil.OUTPUT_DIM_Y}{cropped ? '' : ' (full view, side bars)'} [b]
                </span>
            </div>
        </div>
    );

}

export default CaptureFrameComponent;

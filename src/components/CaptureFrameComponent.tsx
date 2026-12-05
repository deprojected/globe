import { useEffect, useRef, useState } from "react";
import { FrameInfoUtil, IFrameInfo } from "../utils/FrameInfoUtil";
import { ScreenshotUtil } from "../utils/ScreenshotUtil";
import { FONT_FAMILY } from "../utils/FontUtil";

/**
 * overlay marking the part of the view that ends up in frames captured by the ScreenshotUtil
 * rendered as dom (outside the webgl canvas), so it does not appear in captured frames
 * covers the same area as the scene canvas (both fill their parent) and follows its size
 * also previews the frame info, drawn with the same function as the captured frames, so position, size and font match the output
 *
 * @author deprojected
 * @since 05.12.2026
 */
function CaptureFrameComponent(props: { visible: boolean, frameInfo?: IFrameInfo }) {

    const { visible, frameInfo } = props;

    const containerRef = useRef<HTMLDivElement>(null);
    const infoCanvasRef = useRef<HTMLCanvasElement>(null);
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
    // the whole output, wider than the view when the output has side bars
    const outputRect = ScreenshotUtil.getOutputRect(viewSize.w, viewSize.h);

    // draw the frame info in output pixels, scaled to the output area on screen (sharp on high dpi screens)
    useEffect(() => {
        const canvas = infoCanvasRef.current;
        if (!canvas || !frameInfo || !visible || outputRect.w <= 0 || outputRect.h <= 0) {
            return;
        }
        const dpr = window.devicePixelRatio || 1;
        canvas.width = Math.round(outputRect.w * dpr);
        canvas.height = Math.round(outputRect.h * dpr);
        const context = canvas.getContext('2d');
        if (!context) {
            return;
        }
        context.setTransform(canvas.width / ScreenshotUtil.OUTPUT_DIM_X, 0, 0, canvas.height / ScreenshotUtil.OUTPUT_DIM_Y, 0, 0);
        context.clearRect(0, 0, ScreenshotUtil.OUTPUT_DIM_X, ScreenshotUtil.OUTPUT_DIM_Y);
        FrameInfoUtil.draw(context, frameInfo, ScreenshotUtil.OUTPUT_DIM_X, ScreenshotUtil.OUTPUT_DIM_Y);
    }, [frameInfo, visible, outputRect.w, outputRect.h]);

    const cropped = rect.w < viewSize.w - 0.5;
    const labelStyle: React.CSSProperties = {
        position: 'absolute',
        top: '6px',
        left: '8px',
        color: 'rgba(230, 200, 74, 0.8)',
        fontFamily: FONT_FAMILY,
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
            {frameInfo ? (
                <canvas
                    ref={infoCanvasRef}
                    style={{
                        position: 'absolute',
                        left: `${outputRect.x}px`,
                        top: `${outputRect.y}px`,
                        width: `${outputRect.w}px`,
                        height: `${outputRect.h}px`,
                    }}
                />
            ) : null}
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

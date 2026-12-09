import { useEffect, useRef, useState } from "react";
import { MoonPhaseUtil } from "../utils/MoonPhaseUtil";
import { ScreenshotUtil } from "../utils/ScreenshotUtil";
import { KeyframeUtil } from "../utils/KeyframeUtil";
import { IViewApi } from "./types/IControlsProps";

/**
 * the moon's phase over the scene, along the right border of the area captured into frames, following the polar angle of the view (see MoonPhaseUtil)
 * drawn with the same function as the captured frames (see ScreenshotUtil), so position, size and lines match the output
 * covers the same area as the scene canvas (both fill their parent) and follows its size, clicks go through to the scene
 *
 * @author deprojected
 * @since 09.12.2026
 */
function MoonPhaseComponent(props: { visible: boolean, instant: number, getViewApi: () => IViewApi | undefined }) {

    const { visible, instant, getViewApi } = props;

    // the polar angle of the view, followed while the camera moves (mouse, keyframes, view panel)
    const [polar, setPolar] = useState<number>(0);
    useEffect(() => {
        // the canvas mounts after this component, retry until the camera is available
        let unsubscribe: (() => void) | undefined;
        let timeout: ReturnType<typeof setTimeout> | undefined;
        const sync = () => {
            const view = getViewApi()?.getView();
            if (view) {
                setPolar(KeyframeUtil.toOrbit(view.position, view.target)[1]);
            }
        };
        const trySubscribe = () => {
            const viewApi = getViewApi();
            if (viewApi) {
                unsubscribe = viewApi.subscribe(sync);
                sync();
            } else {
                timeout = setTimeout(trySubscribe, 100);
            }
        };
        trySubscribe();
        return () => {
            clearTimeout(timeout);
            unsubscribe?.();
        };
    }, [getViewApi]);

    const containerRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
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

    // the whole output, wider than the view when the output has side bars (the graphic is then clipped, like the frame info)
    const outputRect = ScreenshotUtil.getOutputRect(viewSize.w, viewSize.h);

    // drawn in output pixels, scaled to the output area on screen (sharp on high dpi screens)
    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas || !visible || outputRect.w <= 0 || outputRect.h <= 0) {
            return;
        }
        const dpr = window.devicePixelRatio || 1;
        const width = Math.round(outputRect.w * dpr);
        const height = Math.round(outputRect.h * dpr);
        // resizing clears the canvas, so it is only done when the size changes
        if (canvas.width !== width || canvas.height !== height) {
            canvas.width = width;
            canvas.height = height;
        }
        const context = canvas.getContext('2d');
        if (!context) {
            return;
        }
        context.setTransform(1, 0, 0, 1, 0, 0);
        context.clearRect(0, 0, canvas.width, canvas.height);
        context.setTransform(canvas.width / ScreenshotUtil.OUTPUT_DIM_X, 0, 0, canvas.height / ScreenshotUtil.OUTPUT_DIM_Y, 0, 0);
        MoonPhaseUtil.draw(context, instant, ScreenshotUtil.OUTPUT_DIM_X, ScreenshotUtil.OUTPUT_DIM_Y, polar);
    }, [instant, polar, visible, outputRect.w, outputRect.h]);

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
                // below the capture frame (5) and the panels
                zIndex: 4,
            }}
        >
            {visible ? (
                <canvas
                    ref={canvasRef}
                    style={{
                        position: 'absolute',
                        left: `${outputRect.x}px`,
                        top: `${outputRect.y}px`,
                        width: `${outputRect.w}px`,
                        height: `${outputRect.h}px`,
                    }}
                />
            ) : null}
        </div>
    );

}

export default MoonPhaseComponent;

import { useEffect, useRef, useState } from "react";
import { FrameInfoUtil, IFrameInfo, IFrameView } from "../utils/FrameInfoUtil";
import { MoonPhaseUtil } from "../utils/MoonPhaseUtil";
import { ScreenshotUtil } from "../utils/ScreenshotUtil";
import { KeyframeUtil } from "../utils/KeyframeUtil";
import { useHudFont } from "../utils/FontUtil";
import { IViewApi } from "./types/IControlsProps";

/**
 * the frame info over the scene, in the area captured into frames: always the moon's phase, along the right border, following the polar angle of the view (see MoonPhaseUtil)
 * with full set also title, instruments (azimuth, polar angle, curvature), time and signature, as they appear in captured frames (see FrameInfoUtil)
 * drawn with the same functions as the captured frames (see ScreenshotUtil), so position, size and lines match the output
 * covers the same area as the scene canvas (both fill their parent) and follows its size, clicks go through to the scene
 *
 * @author deprojected
 * @since 09.12.2026
 */
function HudComponent(props: { frameInfo: IFrameInfo, full: boolean, getViewApi: () => IViewApi | undefined }) {

    const { frameInfo, full, getViewApi } = props;

    // the camera's angles, followed while the camera moves (mouse, keyframes, view panel)
    const [view, setView] = useState<IFrameView>({ polar: 0, azimuth: 0 });
    useEffect(() => {
        // the canvas mounts after this component, retry until the camera is available
        let unsubscribe: (() => void) | undefined;
        let timeout: ReturnType<typeof setTimeout> | undefined;
        const sync = () => {
            const current = getViewApi()?.getView();
            if (current) {
                const orbit = KeyframeUtil.toOrbit(current.position, current.target);
                setView(previous => previous.polar === orbit[1] && previous.azimuth === orbit[2] ? previous : { polar: orbit[1], azimuth: orbit[2] });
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

    // canvas text does not wait for the font, draw again once it is there
    const fontLoaded = useHudFont();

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

    // the whole output, wider than the view when the output has side bars (the graphic is then clipped)
    const outputRect = ScreenshotUtil.getOutputRect(viewSize.w, viewSize.h);

    // drawn in output pixels, scaled to the output area on screen (sharp on high dpi screens)
    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas || outputRect.w <= 0 || outputRect.h <= 0) {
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
        if (full) {
            FrameInfoUtil.draw(context, frameInfo, view, ScreenshotUtil.OUTPUT_DIM_X, ScreenshotUtil.OUTPUT_DIM_Y);
        } else {
            MoonPhaseUtil.draw(context, frameInfo.instant, ScreenshotUtil.OUTPUT_DIM_X, ScreenshotUtil.OUTPUT_DIM_Y, view.polar);
        }
    }, [frameInfo, full, view, fontLoaded, outputRect.w, outputRect.h]);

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
        </div>
    );

}

export default HudComponent;

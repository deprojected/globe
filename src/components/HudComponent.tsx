import { useEffect, useRef, useState } from "react";
import { FrameInfoUtil, IFrameInfo, IFrameView } from "../utils/FrameInfoUtil";
import { CaptureFrameUtil } from "../utils/CaptureFrameUtil";
import { useCaptureSize } from "../utils/useCaptureSize";
import { KeyframeUtil } from "../utils/KeyframeUtil";
import { useTextFonts } from "../utils/FontUtil";
import { IViewApi } from "./types/IControlsProps";

/**
 * the frame info over the scene, in the area captured into frames: title, instruments (azimuth, polar angle, curvature, field of view), time, signature and the moon's phase, or a cartouche in their place, as they appear in captured frames (see FrameInfoUtil)
 * drawn with the same functions as the captured frames (see ScreenshotUtil), so position, size and lines match the output
 * covers the same area as the scene canvas (both fill their parent) and follows its size, clicks go through to the scene
 *
 * @author deprojected
 * @since 09.12.2026
 */
function HudComponent(props: { frameInfo: IFrameInfo, getViewApi: () => IViewApi | undefined }) {

    const { frameInfo, getViewApi } = props;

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
    const fontLoaded = useTextFonts(frameInfo.cartouche ? ['fell'] : ['hud']);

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

    // the whole output, the frame on screen
    const captureSize = useCaptureSize();
    const outputRect = CaptureFrameUtil.getCaptureRect(viewSize.w, viewSize.h, captureSize);

    // drawn in layout units, scaled to the output area on screen (sharp on high dpi screens)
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
        const layout = CaptureFrameUtil.toLayout(captureSize);
        context.setTransform(canvas.width / layout.width, 0, 0, canvas.height / layout.height, 0, 0);
        FrameInfoUtil.draw(context, frameInfo, view, layout.width, layout.height);
    }, [frameInfo, view, fontLoaded, captureSize, outputRect.w, outputRect.h]);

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

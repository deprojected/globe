import { Camera } from '@react-three/fiber';
// mediabunny is only needed for video export, it is loaded on demand so it does not add to the initial download
import type { BufferTarget, CanvasSource, Mp4OutputFormat, Output, VideoCodec } from 'mediabunny';

const loadMediabunny = () => import('mediabunny');
import { Scene, Vector3, WebGLRenderer } from 'three';
import { FrameInfoUtil, IFrameInfo } from "./FrameInfoUtil";
import { NotificationUtil } from "./NotificationUtil";
import { FONT_FAMILY, loadHudFont } from "./FontUtil";

/**
 * output of a rendered sequence, one mp4 file (encoded in the browser) or numbered png files
 */
export type TSequenceOutput = 'mp4' | 'png';

/**
 * a video being encoded, frames are drawn into one fixed canvas and taken from there by the encoder
 */
interface IVideoExport {
    output: Output<Mp4OutputFormat, BufferTarget>;
    source: CanvasSource;
    canvas: HTMLCanvasElement;
    fps: number;
    frameIndex: number;
    fileName: string;
    /**
     * the configuration the encoder was created with, known once the first frame is encoded
     * mediabunny reports every configuration it tries in order and uses the first supported one, so the last reported one is in use
     */
    encoderConfig?: VideoEncoderConfig;
    quantizer?: number;
}

/**
 * the codec of mp4 export and the encoder asked for (see ScreenshotUtil.getVideoCodec)
 */
export interface IVideoEncoderChoice {
    codec: VideoCodec;
    hardwareAcceleration: HardwareAcceleration;
}

/**
 * summary of the most recent export
 */
export interface IScreenshotExport {
    type: 'png' | 'mp4';
    frameCount: number;
    sizeBytes: number;
    /**
     * wall clock time of the export in milliseconds
     */
    instant: number;
    /**
     * file name, only set for sequence exports
     */
    fileName?: string;
}


/**
 * utility type for taking snapshots of the current scene and exporting them as PNG
 *
 * @author deprojected
 * @since 13.01.2021
 */
export class ScreenshotUtil {

    static readonly OUTPUT_DIM_X = 1280; // 1280
    static readonly OUTPUT_DIM_Y = 800; // 800
    /**
     * zero padding of sequence file names, 4 => globe_20261205-153000_0000.png ... _9999.png
     */
    static readonly SEQUENCE_DIGITS = 4;

    /**
     * file name prefix of a sequence started at the given time, local date and time to the second, i.e. globe_20261205-153000
     * every render gets its own names, so a second render into the same folder does not end up as "export_0000 (1).png" next to the old frames
     */
    static createSequencePrefix(date: Date = new Date()): string {
        const pad = (value: number) => value.toString().padStart(2, '0');
        const day = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`;
        const time = `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
        return `globe_${day}-${time}`;
    }

    static toSequenceFileName(prefix: string, index: number): string {
        return `${prefix}_${index.toString().padStart(ScreenshotUtil.SEQUENCE_DIGITS, '0')}.png`;
    }

    /**
     * ffmpeg command joining the frames of the given sequence into an mp4 video
     */
    static toFfmpegCommand(prefix: string, fps: number): string {
        return `ffmpeg -framerate ${fps} -i ${prefix}_%0${ScreenshotUtil.SEQUENCE_DIGITS}d.png -c:v libx264 -pix_fmt yuv420p ${prefix}.mp4`;
    }

    static getInstance(): ScreenshotUtil {
        if (!this.instance) {
            this.instance = new ScreenshotUtil();
        }
        return this.instance;
    }

    private static instance: ScreenshotUtil;

    /**
     * codecs for mp4 export, in order of preference (h.264 plays everywhere)
     */
    private static readonly VIDEO_CODECS: VideoCodec[] = ['avc', 'hevc', 'vp9', 'av1'];
    /**
     * the encoders tried for each codec, in order: the software encoder first, hardware encoders (on windows those of the graphics driver) wrote h.264 that decoded with damaged blocks now and then,
     * black or from other frames, spreading until the next key frame; a frame is only encoded once the scene is ready, so encoding fast does not matter
     */
    private static readonly VIDEO_ACCELERATIONS: HardwareAcceleration[] = ['prefer-software', 'no-preference'];
    private static videoCodecPromise: Promise<IVideoEncoderChoice | null> | undefined;

    /**
     * constant quality per codec, lower is better (like ffmpeg's crf, h.264 18 is close to visually lossless)
     * the scales differ: 0-51 for h.264 / hevc, 0-255 for vp9 (chromium 145+) and av1
     */
    private static readonly VIDEO_QUANTIZERS: Partial<Record<VideoCodec, number>> = {
        avc: 18,
        hevc: 20,
        vp9: 72,
        av1: 72,
    };
    /**
     * bitrate for encoders without constant quality support, generous for the thin lines of graticule, borders and routes
     * about 10 times the default of the browser encoders at 1280 x 800, roughly 90 MB per minute
     */
    private static readonly VIDEO_BITRATE = 12_000_000;
    /**
     * seconds between key frames, longer intervals leave more bits for the other frames (seeking is not important here)
     */
    private static readonly VIDEO_KEY_FRAME_INTERVAL = 5;

    /**
     * the first codec this browser can encode at the output size into mp4, null if none (no WebCodecs, i.e. older browsers)
     */
    static getVideoCodec(): Promise<IVideoEncoderChoice | null> {
        if (!ScreenshotUtil.videoCodecPromise) {
            ScreenshotUtil.videoCodecPromise = typeof VideoEncoder === 'undefined'
                ? Promise.resolve(null)
                : loadMediabunny().then(async ({ canEncodeVideo, QUALITY_HIGH }) => {
                    // the preferred codec with any encoder before the next codec: h.264 from the hardware plays more widely than vp9 from software
                    for (const codec of ScreenshotUtil.VIDEO_CODECS) {
                        for (const hardwareAcceleration of ScreenshotUtil.VIDEO_ACCELERATIONS) {
                            if (await canEncodeVideo(codec, { width: ScreenshotUtil.OUTPUT_DIM_X, height: ScreenshotUtil.OUTPUT_DIM_Y, quality: QUALITY_HIGH, hardwareAcceleration })) {
                                return { codec, hardwareAcceleration };
                            }
                        }
                    }
                    return null;
                }).catch(() => null);
        }
        return ScreenshotUtil.videoCodecPromise;
    }

    /**
     * the part of a view (canvas of the given size, in css pixels) that ends up in a capture
     * mirrors renderToCanvas: the canvas is scaled to OUTPUT_DIM_Y and centered horizontally,
     * so a view wider than the output aspect is cropped left and right, a narrower view is fully captured (with side bars in the output)
     */
    static getCaptureRect(viewW: number, viewH: number): { x: number, y: number, w: number, h: number } {
        const w = Math.min(viewW, viewH * ScreenshotUtil.OUTPUT_DIM_X / ScreenshotUtil.OUTPUT_DIM_Y);
        return { x: (viewW - w) / 2, y: 0, w, h: viewH };
    }

    private counter: number;
    private lastExport: IScreenshotExport | undefined;
    private readonly listeners: Set<() => void>;
    private sequenceIndex: number;
    private sequencePrefix: string;
    /**
     * set while a sequence is encoded into a video instead of being downloaded as png files
     */
    private video: IVideoExport | undefined;
    /**
     * information drawn onto captured frames, undefined for none
     */
    private frameInfo: IFrameInfo | undefined;

    /**
     * the area an output frame covers in a view (canvas of the given size, in css pixels)
     * unlike getCaptureRect this is not clamped to the view, for a view narrower than the output aspect it extends beyond the view (the side bars of the output)
     */
    static getOutputRect(viewW: number, viewH: number): { x: number, y: number, w: number, h: number } {
        const w = viewH * ScreenshotUtil.OUTPUT_DIM_X / ScreenshotUtil.OUTPUT_DIM_Y;
        return { x: (viewW - w) / 2, y: 0, w, h: viewH };
    }

    /**
     * set the information drawn onto captured frames, undefined for none
     * the instant passed to the capture methods takes precedence over info.instant
     */
    setFrameInfo(frameInfo: IFrameInfo | undefined): void {
        this.frameInfo = frameInfo;
    }

    private constructor() {
        this.counter = 0;
        this.sequenceIndex = 0;
        this.sequencePrefix = ScreenshotUtil.createSequencePrefix();
        this.listeners = new Set();
    }

    /**
     * register a listener that is called whenever a png is exported or the sequence is reset
     * @returns a function that removes the listener
     */
    subscribe(listener: () => void): () => void {
        this.listeners.add(listener);
        return () => {
            this.listeners.delete(listener);
        };
    }

    private notify(): void {
        this.listeners.forEach(listener => listener());
    }

    getLastExport(): IScreenshotExport | undefined {
        return this.lastExport;
    }

    /**
     * index of the next png in the numbered export sequence (..._0000.png, ..._0001.png, ...)
     */
    getSequenceIndex(): number {
        return this.sequenceIndex;
    }

    /**
     * file name prefix of the current sequence, i.e. globe_20261205-153000
     */
    getSequencePrefix(): string {
        return this.sequencePrefix;
    }

    /**
     * start a new numbered export sequence at ..._0000.png, with a new prefix
     * @returns the prefix of the new sequence
     */
    resetSequence(): string {
        this.sequenceIndex = 0;
        this.sequencePrefix = ScreenshotUtil.createSequencePrefix();
        this.notify();
        return this.sequencePrefix;
    }

    /**
     * render the scene and download it immediately as the next png of the numbered sequence
     * the frame is not kept in memory, so long sequences (i.e. 1440 frames for a day in 1 minute steps) are possible
     * assemble with ffmpeg, see toFfmpegCommand
     */
    captureToSequence(gl: WebGLRenderer, scene: Scene, camera: Camera, instant: number): Promise<void> {

        if (this.video) {
            return this.captureToVideo(this.video, gl, scene, camera, instant);
        }

        // rendering and drawImage are synchronous (drawImage waits for the gpu), only the png encoding is asynchronous
        const canvas = this.renderToCanvas(gl, scene, camera, instant);
        const fileName = ScreenshotUtil.toSequenceFileName(this.sequencePrefix, this.sequenceIndex);
        this.sequenceIndex++;

        // resolves once the png is encoded and the download has been handed to the browser (also on failure, so a loop can not get stuck)
        return new Promise<void>(resolve => canvas.toBlob(
            blob => {
                if (!blob) {
                    NotificationUtil.error(`frame ${fileName} could not be created, it is missing from the sequence`);
                    resolve();
                    return;
                }
                const url = URL.createObjectURL(blob);
                const anchor = document.createElement('a');
                anchor.href = url;
                anchor.download = fileName;
                anchor.click();
                // release the blob once the download has been handed to the browser
                window.setTimeout(() => URL.revokeObjectURL(url), 10000);

                this.lastExport = { type: 'png', frameCount: 1, sizeBytes: blob.size, instant: Date.now(), fileName };
                this.notify();
                resolve();
            },
            'image/png'
        ));

    }

    /**
     * render the scene and download it as a single png
     */
    exportToPng(gl: WebGLRenderer, scene: Scene, camera: Camera, instant: number) {

        this.renderToCanvas(gl, scene, camera, instant).toBlob(
            blob => {
                if (!blob) {
                    NotificationUtil.error('the screenshot could not be created');
                    return;
                }
                const a = document.createElement('a');
                const url = URL.createObjectURL(blob!);
                a.href = url;
                a.download = `canvas_3d_${this.counter.toString().padStart(3, '0')}.png`;
                a.click();
                this.counter++;
                this.lastExport = { type: 'png', frameCount: 1, sizeBytes: blob?.size ?? 0, instant: Date.now() };
                this.notify();
            },
            'image/png',
            1.0
        )

    }

    /**
     * start encoding the frames of the current sequence into an mp4 video, until finishVideo or cancelVideo
     * @throws Error if the browser can not encode video
     */
    async startVideo(fps: number): Promise<void> {

        await this.cancelVideo();
        // the frame info is drawn in the hud font, which is usually loaded long before, but must not fall back in the first frames
        await loadHudFont();

        const choice = await ScreenshotUtil.getVideoCodec();
        if (!choice) {
            throw new Error('this browser can not encode video, render png frames instead');
        }

        const { BufferTarget, CanvasSource, Mp4OutputFormat, Output, Quality } = await loadMediabunny();
        const canvas = this.createOutputCanvas();
        const output = new Output({
            format: new Mp4OutputFormat({ fastStart: 'in-memory' }), // playable while downloading / streaming
            target: new BufferTarget(),
        });
        // constant quality where the encoder supports it, a high bitrate otherwise
        const { codec, hardwareAcceleration } = choice;
        const quantizer = ScreenshotUtil.VIDEO_QUANTIZERS[codec];
        const quality = new Quality(quantizer !== undefined
            ? { quantizer, bitrate: ScreenshotUtil.VIDEO_BITRATE }
            : { bitrate: ScreenshotUtil.VIDEO_BITRATE });
        const source = new CanvasSource(canvas, {
            codec,
            quality,
            keyFrameInterval: ScreenshotUtil.VIDEO_KEY_FRAME_INTERVAL,
            latencyMode: 'quality',
            hardwareAcceleration,
            onEncoderConfig: config => {
                if (this.video?.source === source) {
                    this.video.encoderConfig = config;
                }
            },
        });
        output.addVideoTrack(source, { frameRate: fps });
        await output.start();

        this.video = { output, source, canvas, fps, frameIndex: 0, fileName: `${this.sequencePrefix}.mp4`, quantizer };
        console.log(`🎞 video export started (${codec}, ${hardwareAcceleration}, ${fps} fps)`);

    }

    /**
     * draw the frame into the video canvas and pass it to the encoder
     * resolves once the encoder is ready for the next frame (backpressure)
     */
    private async captureToVideo(video: IVideoExport, gl: WebGLRenderer, scene: Scene, camera: Camera, instant: number): Promise<void> {
        this.drawFrame(video.canvas, gl, scene, camera, instant);
        try {
            await video.source.add(video.frameIndex / video.fps, 1 / video.fps);
            if (video.frameIndex === 0) {
                console.log(`🎞 video encoder: ${this.getVideoEncoderDescription()}`);
            }
            video.frameIndex++;
            this.sequenceIndex++;
        } catch (error) {
            NotificationUtil.error(`frame ${video.frameIndex} could not be encoded: ${NotificationUtil.toMessage(error)}`, error);
        }
    }

    /**
     * rate control of the video being encoded, i.e. "avc1.640028, constant quality 18, software" or "avc1.640028, 12.0 Mbit/s" (", software" where the software encoder was asked for)
     * undefined before the first frame is encoded or when no video is being encoded
     */
    getVideoEncoderDescription(): string | undefined {
        const config = this.video?.encoderConfig;
        if (!config) {
            return undefined;
        }
        const rateControl = config.bitrateMode === 'quantizer'
            ? `constant quality ${this.video?.quantizer}`
            : `${((config.bitrate ?? 0) / 1_000_000).toFixed(1)} Mbit/s`;
        return `${config.codec}, ${rateControl}${config.hardwareAcceleration === 'prefer-software' ? ', software' : ''}`;
    }

    /**
     * complete the video and download it as one mp4 file
     * @returns the file name, undefined if no video was being encoded
     */
    async finishVideo(): Promise<string | undefined> {

        const video = this.video;
        this.video = undefined;
        if (!video) {
            return undefined;
        }

        await video.output.finalize();
        const buffer = video.output.target.buffer;
        if (!buffer) {
            throw new Error('the video is empty');
        }

        const blob = new Blob([buffer], { type: 'video/mp4' });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = video.fileName;
        anchor.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 10000);

        console.log(`🎞 video export complete (${video.frameIndex} frames, ${(blob.size / 1024 / 1024).toFixed(1)} MB)`);
        this.lastExport = { type: 'mp4', frameCount: video.frameIndex, sizeBytes: blob.size, instant: Date.now(), fileName: video.fileName };
        this.notify();
        return video.fileName;

    }

    /**
     * discard a video being encoded (i.e. when the render is stopped)
     */
    async cancelVideo(): Promise<void> {
        const video = this.video;
        this.video = undefined;
        if (video && video.output.state !== 'finalized' && video.output.state !== 'canceled') {
            await video.output.cancel().catch(error => console.warn('failed to cancel the video export', error));
        }
    }

    private createOutputCanvas(): HTMLCanvasElement {
        const outputCanvas = document.createElement('canvas');
        outputCanvas.width = ScreenshotUtil.OUTPUT_DIM_X;
        outputCanvas.height = ScreenshotUtil.OUTPUT_DIM_Y;
        outputCanvas.style.width = 'inherit'; // for correct width in the preview window
        return outputCanvas;
    }

    renderToCanvas(gl: WebGLRenderer, scene: Scene, camera: Camera, instant: number): HTMLCanvasElement {
        const outputCanvas = this.createOutputCanvas();
        this.drawFrame(outputCanvas, gl, scene, camera, instant);
        return outputCanvas;
    }

    /**
     * render the scene and draw it, with the frame info, into the given output canvas (OUTPUT_DIM_X x OUTPUT_DIM_Y)
     */
    private drawFrame(outputCanvas: HTMLCanvasElement, gl: WebGLRenderer, scene: Scene, camera: Camera, instant: number): void {

        gl.render(scene, camera);

        const outputContext = outputCanvas.getContext('2d')!;
        // the video canvas is reused for every frame, so the fill must not depend on the style left by the previous frame
        outputContext.fillStyle = document.body.style.backgroundColor || '#000000';
        outputContext.fillRect(0, 0, outputCanvas.width, outputCanvas.height);

        outputContext.fillStyle = 'white';

        const scaleY = outputCanvas.height / gl.domElement.height;
        const dimX = gl.domElement.width * scaleY;
        const dimY = gl.domElement.height * scaleY;
        const offX = (ScreenshotUtil.OUTPUT_DIM_X - dimX) / 2;
        const offY = (ScreenshotUtil.OUTPUT_DIM_Y - dimY) / 2;

        // const bgImage = document.getElementById('bgImage') as HTMLImageElement;
        // console.log('bgImage',  bgImage.src);
        // outputContext.drawImage(bgImage, 0, 0, dimX, dimY);

        outputContext.font = `36px ${FONT_FAMILY}`;
        outputContext.drawImage(gl.domElement, offX, offY, dimX, dimY);

        if (this.frameInfo) {
            const view = FrameInfoUtil.toView(camera.getWorldDirection(new Vector3()));
            FrameInfoUtil.draw(outputContext, { ...this.frameInfo, instant }, view, ScreenshotUtil.OUTPUT_DIM_X, ScreenshotUtil.OUTPUT_DIM_Y);
        }

        outputContext.fillStyle = 'yellow';
        outputContext.strokeStyle = 'yellow';
        outputContext.lineCap = 'round';
        outputContext.lineWidth = 2;
        // outputContext.globalAlpha = 0.33;
        // outputContext.fillText(new Date(instant).toISOString(), 12, 30); //.substring(0, 16).replace('T', ' '),);


        // outputContext.fillText(`coast length :: 0.0deg simplification :: ${window['polykm'].toFixed(2)}km`, 12, ScreenshotUtil.OUTPUT_DIM_Y - 10);
        // outputContext.fillText('FlightAware_QFA66_FAOR_YPPH_20261011', 12, ScreenshotUtil.OUTPUT_DIM_Y - 10); //.substring(0, 16).replace('T', ' '),);

        // const axisA = new Vector3(0, -0.90, 0);
        // const axisB = new Vector3(0, -1.70, 0);
        // axisA.applyAxisAngle(new Vector3(1,0,0), 1);
        // axisB.applyAxisAngle(new Vector3(1,0,0), 1);

        // Project the 3D vector onto the camera's NDC space (-1 to +1)
        // axisA.project(camera);
        // axisB.project(camera);

        // const width = gl.domElement.clientWidth;
        // const height = gl.domElement.clientHeight;
        // const widthHalf = width / 2;
        // const heightHalf = height / 2;

        // // Map NDC to 2D pixel coordinates
        // axisA.x = (axisA.x * widthHalf) + widthHalf + offX;
        // axisA.y = -(axisA.y * heightHalf) + heightHalf + offY;
        // axisB.x = (axisB.x * widthHalf) + widthHalf + offX;
        // axisB.y = -(axisB.y * heightHalf) + heightHalf + offY;

        // outputContext.font = '72px Consolas';
        // if (instant > 1798048800000 + 1000 * 60 * 60 * 1) {
        //     outputContext.fillText('nuh-uh', axisB.x + 12, axisB.y - 12); //.substring(0, 16).replace('T', ' '),);
        //     console.log('vector', axisA);
        //     outputContext.moveTo(axisA.x, axisA.y);
        //     outputContext.lineTo(axisB.x, axisB.y);
        //     outputContext.lineTo(axisB.x + 260, axisB.y);
        //     outputContext.stroke();
        // }

    }

}
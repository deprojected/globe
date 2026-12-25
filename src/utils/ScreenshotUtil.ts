import { Camera } from '@react-three/fiber';
// mediabunny is only needed for video export, it is loaded on demand so it does not add to the initial download
import type { BufferTarget, CanvasSource, Mp4OutputFormat, Output, VideoCodec } from 'mediabunny';

const loadMediabunny = () => import('mediabunny');
import { PerspectiveCamera, Scene, Vector2, Vector3, WebGLRenderer } from 'three';
import { CaptureFrameUtil, ICaptureSize } from "./CaptureFrameUtil";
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
    /**
     * the codec by size (its id), a larger size may take another one
     */
    private static readonly videoCodecPromises = new Map<string, Promise<IVideoEncoderChoice | null>>();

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
     * about 10 times the default of the browser encoders, at 1280 x 800 12 Mbit/s, roughly 90 MB per minute, larger sizes by their pixels
     */
    private static readonly VIDEO_BITS_PER_PIXEL = 12_000_000 / (1280 * 800);
    /**
     * seconds between key frames, longer intervals leave more bits for the other frames (seeking is not important here)
     */
    private static readonly VIDEO_KEY_FRAME_INTERVAL = 5;

    /**
     * the first codec this browser can encode at the given size into mp4, null if none (no WebCodecs, i.e. older browsers)
     */
    static getVideoCodec(size: ICaptureSize): Promise<IVideoEncoderChoice | null> {
        let promise = ScreenshotUtil.videoCodecPromises.get(size.id);
        if (!promise) {
            promise = typeof VideoEncoder === 'undefined'
                ? Promise.resolve(null)
                : loadMediabunny().then(async ({ canEncodeVideo, QUALITY_HIGH }) => {
                    // the preferred codec with any encoder before the next codec: h.264 from the hardware plays more widely than vp9 from software
                    for (const codec of ScreenshotUtil.VIDEO_CODECS) {
                        for (const hardwareAcceleration of ScreenshotUtil.VIDEO_ACCELERATIONS) {
                            if (await canEncodeVideo(codec, { width: size.width, height: size.height, quality: QUALITY_HIGH, hardwareAcceleration })) {
                                return { codec, hardwareAcceleration };
                            }
                        }
                    }
                    return null;
                }).catch(() => null);
            ScreenshotUtil.videoCodecPromises.set(size.id, promise);
        }
        return promise;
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
     * the size of captured frames
     */
    private size: ICaptureSize = CaptureFrameUtil.DEFAULT_SIZE;

    /**
     * whether a sequence is being captured, from resetSequence to endSequence
     */
    private sequenceActive = false;
    /**
     * set while the canvas holds the frame alone, at the pixels of the output (see enterCapture), with what it takes to go back
     */
    private capture: { gl: WebGLRenderer, scene: Scene, camera: PerspectiveCamera, viewSize: Vector2, pixelRatio: number, rectSize: Vector2, style: { width: string, height: string, transform: string } } | undefined;

    /**
     * set the size of the frames captured from now on, not to be changed while a sequence renders (the frames of a video are all of one size)
     */
    setSize(size: ICaptureSize): void {
        this.size = size;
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
     * the sequence is complete or was stopped, the canvas shows the whole view again
     */
    endSequence(): void {
        this.sequenceActive = false;
        this.leaveCapture();
    }

    /**
     * start a new numbered export sequence at ..._0000.png, with a new prefix
     * @returns the prefix of the new sequence
     */
    resetSequence(): string {
        this.sequenceActive = true;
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

        const choice = await ScreenshotUtil.getVideoCodec(this.size);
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
        const bitrate = Math.round(canvas.width * canvas.height * ScreenshotUtil.VIDEO_BITS_PER_PIXEL);
        const quality = new Quality(quantizer !== undefined
            ? { quantizer, bitrate }
            : { bitrate });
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
        outputCanvas.width = this.size.width;
        outputCanvas.height = this.size.height;
        outputCanvas.style.width = 'inherit'; // for correct width in the preview window
        return outputCanvas;
    }

    renderToCanvas(gl: WebGLRenderer, scene: Scene, camera: Camera, instant: number): HTMLCanvasElement {
        const outputCanvas = this.createOutputCanvas();
        this.drawFrame(outputCanvas, gl, scene, camera, instant);
        return outputCanvas;
    }

    /**
     * render the scene and draw the frame's part of it into the whole output
     * where the canvas on screen has fewer pixels in the frame than the output, the canvas holds the frame's part of the view alone, at the pixels of the output (see enterCapture)
     */
    private drawScene(outputContext: CanvasRenderingContext2D, gl: WebGLRenderer, scene: Scene, camera: Camera): void {

        const { width, height } = outputContext.canvas;
        const perspective = camera as PerspectiveCamera;

        // from the last frame of the sequence, unless the window was resized since: the view's size was set to the canvas again then
        if (this.capture && !gl.getSize(new Vector2()).equals(this.capture.rectSize)) {
            this.leaveCapture();
        }
        if (!this.capture && perspective.isPerspectiveCamera) {
            this.enterCapture(gl, scene, perspective);
        }
        if (!this.capture) {
            gl.render(scene, camera);
            const frame = CaptureFrameUtil.getCaptureRect(gl.domElement.width, gl.domElement.height, this.size);
            outputContext.drawImage(gl.domElement, frame.x, frame.y, frame.w, frame.h, 0, 0, width, height);
            return;
        }
        try {
            ScreenshotUtil.setLineResolution(scene, this.capture.rectSize);
            gl.render(scene, camera);
            outputContext.drawImage(gl.domElement, 0, 0, width, height);
        } finally {
            if (!this.sequenceActive) {
                this.leaveCapture();
            }
        }

    }

    /**
     * the canvas takes the frame's part of the view alone, at the pixels of the output, and shows it where the frame is on screen; nothing where the canvas has as many pixels already
     * its size in css pixels is that of the frame on screen, so lines are as wide in the frame as they are there
     * for a single picture it is left at once, so nothing of it shows, for a sequence after the last frame (see endSequence): a new size allocates the canvas anew, which takes long for every frame
     */
    private enterCapture(gl: WebGLRenderer, scene: Scene, camera: PerspectiveCamera): void {

        const viewSize = gl.getSize(new Vector2());
        const pixelRatio = gl.getPixelRatio();
        const rect = CaptureFrameUtil.getCaptureRect(viewSize.x, viewSize.y, this.size);
        const captureRatio = CaptureFrameUtil.toCaptureRatio(rect, this.size, pixelRatio);
        if (captureRatio === undefined) {
            return;
        }
        const { style } = gl.domElement;
        this.capture = { gl, scene, camera, viewSize, pixelRatio, rectSize: new Vector2(rect.w, rect.h), style: { width: style.width, height: style.height, transform: style.transform } };
        gl.setDrawingBufferSize(rect.w, rect.h, captureRatio);
        // sets the aspect to that of the view, which it is already
        camera.setViewOffset(viewSize.x, viewSize.y, rect.x, rect.y, rect.w, rect.h);
        style.width = `${rect.w}px`;
        style.height = `${rect.h}px`;
        style.transform = `translate(${rect.x}px, ${rect.y}px)`;

    }

    /**
     * back to the whole view on screen
     */
    private leaveCapture(): void {

        const capture = this.capture;
        if (!capture) {
            return;
        }
        this.capture = undefined;
        const { gl, scene, camera, viewSize, pixelRatio, style } = capture;
        camera.clearViewOffset();
        gl.domElement.style.transform = style.transform;
        // unless the window was resized since, the canvas has the new size of the view then
        if (gl.getSize(new Vector2()).equals(capture.rectSize)) {
            gl.domElement.style.width = style.width;
            gl.domElement.style.height = style.height;
            gl.setDrawingBufferSize(viewSize.x, viewSize.y, pixelRatio);
        }
        ScreenshotUtil.setLineResolution(scene, gl.getSize(new Vector2()));
        gl.render(scene, camera);

    }

    /**
     * the wide lines of drei keep the size of the view their width in pixels refers to (those of three take it from the renderer)
     */
    private static setLineResolution(scene: Scene, size: Vector2): void {
        scene.traverse(object => {
            const material = (object as { material?: any }).material;
            (Array.isArray(material) ? material : [material]).forEach(m => {
                if (m?.isLineMaterial) {
                    m.resolution.copy(size);
                }
            });
        });
    }

    /**
     * render the scene and draw it, with the frame info, into the given output canvas (of the size set)
     */
    private drawFrame(outputCanvas: HTMLCanvasElement, gl: WebGLRenderer, scene: Scene, camera: Camera, instant: number): void {

        const outputContext = outputCanvas.getContext('2d')!;
        // the video canvas is reused for every frame, so the fill must not depend on the style left by the previous frame
        outputContext.fillStyle = document.body.style.backgroundColor || '#000000';
        outputContext.fillRect(0, 0, outputCanvas.width, outputCanvas.height);

        outputContext.fillStyle = 'white';

        // const bgImage = document.getElementById('bgImage') as HTMLImageElement;
        // console.log('bgImage',  bgImage.src);
        // outputContext.drawImage(bgImage, 0, 0, dimX, dimY);

        outputContext.font = `36px ${FONT_FAMILY}`;
        this.drawScene(outputContext, gl, scene, camera);

        if (this.frameInfo) {
            const view = FrameInfoUtil.toView(camera.getWorldDirection(new Vector3()));
            const layout = CaptureFrameUtil.toLayout(this.size);
            outputContext.save();
            outputContext.scale(layout.scale, layout.scale);
            FrameInfoUtil.draw(outputContext, { ...this.frameInfo, instant }, view, layout.width, layout.height);
            outputContext.restore();
        }

        outputContext.fillStyle = 'yellow';
        outputContext.strokeStyle = 'yellow';
        outputContext.lineCap = 'round';
        outputContext.lineWidth = 2;
        // outputContext.globalAlpha = 0.33;
        // outputContext.fillText(new Date(instant).toISOString(), 12, 30); //.substring(0, 16).replace('T', ' '),);


        // outputContext.fillText(`coast length :: 0.0deg simplification :: ${window['polykm'].toFixed(2)}km`, 12, outputCanvas.height - 10);
        // outputContext.fillText('FlightAware_QFA66_FAOR_YPPH_20261011', 12, outputCanvas.height - 10); //.substring(0, 16).replace('T', ' '),);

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
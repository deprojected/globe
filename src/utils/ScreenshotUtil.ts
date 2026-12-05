import { Camera } from '@react-three/fiber';
import GIFEncoder from 'gif-encoder-2';
import { Scene, Vector3, WebGLRenderer } from 'three';
import { IScreenshot } from "./IScreenshot";

/**
 * summary of the most recent export
 */
export interface IScreenshotExport {
    type: 'png' | 'gif';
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
 * utility type for taking snapshots of the current scene and exporting it to either PNG or GIF
 *
 * @author deprojected
 * @since 13.01.2021
 */
export class ScreenshotUtil {

    static readonly OUTPUT_DIM_X = 1280; // 1280
    static readonly OUTPUT_DIM_Y = 800; // 800
    /**
     * zero padding of sequence file names, 4 => export_0000.png ... export_9999.png
     */
    static readonly SEQUENCE_DIGITS = 4;

    static getInstance(): ScreenshotUtil {
        if (!this.instance) {
            this.instance = new ScreenshotUtil();
        }
        return this.instance;
    }

    private static instance: ScreenshotUtil;

    /**
     * the part of a view (canvas of the given size, in css pixels) that ends up in a capture
     * mirrors renderToCanvas: the canvas is scaled to OUTPUT_DIM_Y and centered horizontally,
     * so a view wider than the output aspect is cropped left and right, a narrower view is fully captured (with side bars in the output)
     */
    static getCaptureRect(viewW: number, viewH: number): { x: number, y: number, w: number, h: number } {
        const w = Math.min(viewW, viewH * ScreenshotUtil.OUTPUT_DIM_X / ScreenshotUtil.OUTPUT_DIM_Y);
        return { x: (viewW - w) / 2, y: 0, w, h: viewH };
    }

    // private screenshotOptions: IScreenshotOptions | undefined;
    private readonly frames: IScreenshot[];
    private counter: number;
    private lastExport: IScreenshotExport | undefined;
    private readonly listeners: Set<() => void>;
    private sequenceIndex: number;

    private constructor() {
        this.frames = [];
        this.counter = 0;
        this.sequenceIndex = 0;
        this.listeners = new Set();
    }

    /**
     * register a listener that is called whenever frames are added, removed or exported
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

    setDelay(frameIndex: number, delay: number): void {
        this.frames[frameIndex].delay = delay;
    }

    getFrameCount(): number {
        return this.frames.length;
    }

    removeFrame(frameIndex: number): void {
        this.frames.splice(frameIndex, 1);
        this.notify();
    }

    clearFrames(): void {
        this.frames.length = 0;
        this.notify();
    }

    renderToFrame(gl: WebGLRenderer, scene: Scene, camera: Camera, instant: number) {

        // console.warn('renderToFrame');
        this.frames.push({
            canvas: this.renderToCanvas(gl, scene, camera, instant),
            delay: 100
        });
        this.notify();

        // console.log('frames', this.frames);

    }

    /**
     * index of the next png in the numbered export sequence (export_0000.png, export_0001.png, ...)
     */
    getSequenceIndex(): number {
        return this.sequenceIndex;
    }

    /**
     * restart the numbered export sequence at export_0000.png
     */
    resetSequence(): void {
        this.sequenceIndex = 0;
        this.notify();
    }

    /**
     * render the scene and download it immediately as the next png of the numbered sequence
     * the frame is not kept in memory, so long sequences (i.e. 1440 frames for a day in 1 minute steps) are possible
     * assemble with ffmpeg, i.e.: ffmpeg -framerate 30 -i export_%04d.png -c:v libx264 -pix_fmt yuv420p out.mp4
     */
    captureToSequence(gl: WebGLRenderer, scene: Scene, camera: Camera, instant: number): Promise<void> {

        // rendering and drawImage are synchronous (drawImage waits for the gpu), only the png encoding is asynchronous
        const canvas = this.renderToCanvas(gl, scene, camera, instant);
        const fileName = `export_${this.sequenceIndex.toString().padStart(ScreenshotUtil.SEQUENCE_DIGITS, '0')}.png`;
        this.sequenceIndex++;

        // resolves once the png is encoded and the download has been handed to the browser (also on failure, so a loop can not get stuck)
        return new Promise<void>(resolve => canvas.toBlob(
            blob => {
                if (!blob) {
                    console.error(`failed to encode ${fileName}`);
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

    exportToGif() {

        const gifEncoder = new GIFEncoder(ScreenshotUtil.OUTPUT_DIM_X, ScreenshotUtil.OUTPUT_DIM_Y, 'neuquant', false);
        gifEncoder.setDelay(25);

        gifEncoder.start();
        this.frames.forEach(gifFrame => {
            gifEncoder.setDelay(gifFrame.delay);
            gifEncoder.addFrame(gifFrame.canvas.getContext('2d'));
        });
        gifEncoder.finish();

        const data = gifEncoder.out.data;
        // console.log('data', data);
        const blob = new Blob([new Uint8Array(data)], {
            type: 'image/gif'
        });

        var anchor = document.createElement('a');
        anchor.href = URL.createObjectURL(blob);
        anchor.download = `canvas_3d_${Date.now()}.gif`;
        anchor.click();

        this.lastExport = { type: 'gif', frameCount: this.frames.length, sizeBytes: blob.size, instant: Date.now() };
        this.notify();

    }

    exportToPng() {

        this.frames[0].canvas.toBlob(
            blob => {
                var a = document.createElement('a');
                var url = URL.createObjectURL(blob!);
                a.href = url;
                a.download = `canvas_3d_${this.counter.toString().padStart(3, '0')}`;
                a.click();
                this.counter++;
                this.lastExport = { type: 'png', frameCount: 1, sizeBytes: blob?.size ?? 0, instant: Date.now() };
                this.notify();
            },
            'image/png',
            1.0
        )

    }

    renderToCanvas(gl: WebGLRenderer, scene: Scene, camera: Camera, instant: number): HTMLCanvasElement {

        gl.render(scene, camera);

        const outputCanvas = document.createElement('canvas');
        outputCanvas.width = ScreenshotUtil.OUTPUT_DIM_X;
        outputCanvas.height = ScreenshotUtil.OUTPUT_DIM_Y;
        outputCanvas.style.width = 'inherit'; // for correct width in the preview window
        const outputContext = outputCanvas.getContext('2d');
        outputContext.fillStyle = document.body.style.backgroundColor;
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

        outputContext.font = '36px Consolas';
        outputContext.drawImage(gl.domElement, offX, offY, dimX, dimY);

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

        return outputCanvas;

    }

}
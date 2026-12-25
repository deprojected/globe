import { LoadProgressUtil } from "../utils/LoadProgressUtil";
import { IRasterData } from "./IRasterData";

export class RasterLoader {

    /**
     * load from the given url and return a promise resolving to its samples (8 bit)
     * @param url
     */
    async load(url: string): Promise<IRasterData> {
        console.debug('☁ loading', url);
        // downloaded through the load progress, so the loading indicator can show received bytes
        return LoadProgressUtil.withObjectUrl(url, objectUrl => new Promise<IRasterData>(function (resolve, reject) {
            const image = new Image();
            image.src = objectUrl;
            image.addEventListener("load", () => {

                const canvasElement = document.createElement('canvas');
                canvasElement.width = image.width;
                canvasElement.height = image.height;
                const ctx = canvasElement.getContext("2d")!;
                ctx.drawImage(image, 0, 0, image.width, image.height);
                const imageData = ctx.getImageData(0, 0, image.width, image.height);

                // the canvas holds as much memory as the pixels read from it, zero size frees it
                canvasElement.width = 0;
                canvasElement.height = 0;

                // the red channel, the image is grey
                const samples = new Uint8Array(imageData.width * imageData.height);
                for (let i = 0; i < samples.length; i++) {
                    samples[i] = imageData.data[i * 4];
                }

                resolve({
                    width: imageData.width,
                    height: imageData.height,
                    samples
                });
                // console.log('image loaded', image.src, image.width, image.height, imageData);
            });
            image.addEventListener("error", () => {
                reject(new Error(`failed to decode image ${url}`));
            });

        }));
    }

}
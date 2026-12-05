import { LoadProgressUtil } from "../utils/LoadProgressUtil";
import { IRasterData } from "./IRasterData";

export class RasterLoader {

    /**
     * load from the given url and return a promise resolving to an instance of Uint8Array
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

                const values: number[] = [];

                let pixelIndex: number;
                let valR: number;
                // let valG: number;
                // let valB: number;
                for (let y = 0; y < image.height; y++) {
                    for (let x = 0; x < image.width; x++) {
                        pixelIndex = (y * image.width + x) * 4;
                        valR = imageData.data[pixelIndex + 0] / 255;
                        // valG = imageData.data[pixelIndex + 1] / 255;
                        // valB = imageData.data[pixelIndex + 2] / 255;
                        values.push(valR);
                    }
                }

                resolve({
                    width: image.width,
                    height: image.height,
                    values
                });
                // console.log('image loaded', image.src, image.width, image.height, imageData);
            });
            image.addEventListener("error", () => {
                reject(new Error(`failed to decode image ${url}`));
            });

        }));
    }

}
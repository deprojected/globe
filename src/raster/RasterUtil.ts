import { IRasterData } from "./IRasterData";
import { RasterLoader } from "./RasterLoader";

export class RasterUtil {

    /**
     * the rasters by url, kept as promises, so whoever asks while one is loading shares that load: decoding takes a while, and every label on the ground asks for the elevation
     */
    private static readonly RASTER_REPO = new Map<string, Promise<IRasterData>>();

    static getRasterData = (url: string): Promise<IRasterData> => {
        let rasterData = RasterUtil.RASTER_REPO.get(url);
        if (!rasterData) {
            rasterData = new RasterLoader().load(url);
            RasterUtil.RASTER_REPO.set(url, rasterData);
            // a failed load is tried again the next time
            rasterData.catch(() => RasterUtil.RASTER_REPO.delete(url));
        }
        return rasterData;
    }

    /**
     * the value (0..1) at a pixel position, interpolated between the pixels around it
     */
    static getRasterValue(rasterData: IRasterData, x: number, y: number) {

        const xA = Math.floor(x);
        const xB = Math.ceil(x);
        const xF = x - xA;

        const yA = Math.floor(y);
        const yB = Math.ceil(y);
        const yF = y - yA;

        const valXAYA = rasterData.samples[yA * rasterData.width + xA];
        const valXAYB = rasterData.samples[yB * rasterData.width + xA];
        const valXBYA = rasterData.samples[yA * rasterData.width + xB];
        const valXBYB = rasterData.samples[yB * rasterData.width + xB];

        const interpolateValue = (a: number, b: number, f: number) => {
            return a + (b - a) * f;
        };

        // between upper pixels
        const valFYA = interpolateValue(valXAYA, valXBYA, xF);
        // between lower pixels
        const valFYB = interpolateValue(valXAYB, valXBYB, xF);
        // final interpolation
        const valRes = interpolateValue(valFYA, valFYB, yF);

        // the samples are bytes
        return valRes / 255;

    }


}

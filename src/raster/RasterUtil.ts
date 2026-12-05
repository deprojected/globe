import { IRasterData } from "./IRasterData";
import { RasterLoader } from "./RasterLoader";

export class RasterUtil {

    static RASTER_REPO: { [K: string]: IRasterData } = {};

    static getRasterData = async (url: string): Promise<IRasterData> => {
        if (!RasterUtil.RASTER_REPO[url]) {
            const rasterData = await new RasterLoader().load(url);
            RasterUtil.RASTER_REPO[url] = rasterData;
        }
        return RasterUtil.RASTER_REPO[url];
    }

    static getRasterValue(rasterData: IRasterData, x: number, y: number) {

        const xA = Math.floor(x);
        const xB = Math.ceil(x);
        const xF = x - xA;

        const yA = Math.floor(y);
        const yB = Math.ceil(y);
        const yF = y - yA;

        const valXAYA = rasterData.values[yA * rasterData.width + xA];
        const valXAYB = rasterData.values[yB * rasterData.width + xA];
        const valXBYA = rasterData.values[yA * rasterData.width + xB];
        const valXBYB = rasterData.values[yB * rasterData.width + xB];

        const interpolateValue = (a: number, b: number, f: number) => {
            return a + (b - a) * f;
        };

        // between upper pixels
        const valFYA = interpolateValue(valXAYA, valXBYA, xF);
        // between lower pixels
        const valFYB = interpolateValue(valXAYB, valXBYB, xF);
        // final interpolation
        const valRes = interpolateValue(valFYA, valFYB, yF);

        return valRes;

    }


}

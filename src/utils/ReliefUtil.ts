import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, UnsignedByteType } from "three";
import { IGrayImage } from "./PngUtil";

/**
 * smallest cosine of latitude used for the east-west pixel spacing, near the poles the spacing goes to 0 and the slopes would explode
 */
const MIN_COS_LAT = 0.02;

/**
 * terrain shading from an equirectangular elevation image
 *
 * the displaced globe keeps the smooth normals of the sphere, so mountains only show through their shadows
 * a tangent space normal map derived from the elevation adds the shading of slopes facing toward or away from the sun
 *
 * @author deprojected
 * @since 06.12.2026
 */
export class ReliefUtil {

    /**
     * tangent space normals (x toward +u, y toward +v, z out of the surface) of an equirectangular elevation image
     * the slopes are measured in globe units: heightScale per full sample value (the displacementScale), the globe radius is 1
     * u is the image column, v runs from the bottom row (south) to the top row (north)
     *
     * @returns rgba bytes, rows from south (v = 0) to north (v = 1), as a texture without flipY expects them
     */
    static toNormals(image: IGrayImage, heightScale: number): Uint8Array {

        const { width, height, data } = image;
        const normals = new Uint8Array(width * height * 4);

        const unitHeight = heightScale / 65535;
        const dyWorld = Math.PI / height; // north-south pixel spacing

        for (let y = 0; y < height; y++) {

            const radLat = (0.5 - (y + 0.5) / height) * Math.PI;
            const dxWorld = 2 * Math.PI * Math.max(MIN_COS_LAT, Math.cos(radLat)) / width;

            const rowN = Math.max(0, y - 1) * width;
            const rowC = y * width;
            const rowS = Math.min(height - 1, y + 1) * width;
            const dyRows = (y > 0 && y < height - 1 ? 2 : 1) * dyWorld;

            const out = (height - 1 - y) * width * 4;

            for (let x = 0; x < width; x++) {

                // the image wraps east-west
                const xW = x > 0 ? x - 1 : width - 1;
                const xE = x < width - 1 ? x + 1 : 0;

                const dhdu = (data[rowC + xE] - data[rowC + xW]) * unitHeight / (2 * dxWorld);
                const dhdv = (data[rowN + x] - data[rowS + x]) * unitHeight / dyRows;

                const nx = -dhdu;
                const ny = -dhdv;
                const length = Math.sqrt(nx * nx + ny * ny + 1);

                const o = out + x * 4;
                normals[o] = Math.round((nx / length * 0.5 + 0.5) * 255);
                normals[o + 1] = Math.round((ny / length * 0.5 + 0.5) * 255);
                normals[o + 2] = Math.round((1 / length * 0.5 + 0.5) * 255);
                normals[o + 3] = 255;

            }

        }

        return normals;

    }

    /**
     * the image scaled down to fit maxSize on both sides, aspect kept, unchanged if it already fits
     * each target pixel averages the source pixels whose centers fall into its footprint
     */
    static toFitted(image: IGrayImage, maxSize: number): IGrayImage {

        const scale = Math.min(1, maxSize / image.width, maxSize / image.height);
        if (scale === 1) {
            return image;
        }

        const width = Math.floor(image.width * scale);
        const height = Math.floor(image.height * scale);
        const data = new Uint16Array(width * height);
        const fx = image.width / width;
        const fy = image.height / height;

        // source ranges per target column, the same for every row
        const x0s = new Int32Array(width), x1s = new Int32Array(width);
        for (let x = 0; x < width; x++) {
            x0s[x] = Math.ceil(x * fx - 0.5);
            x1s[x] = Math.max(x0s[x] + 1, Math.ceil((x + 1) * fx - 0.5));
        }

        for (let y = 0; y < height; y++) {
            const y0 = Math.ceil(y * fy - 0.5);
            const y1 = Math.max(y0 + 1, Math.ceil((y + 1) * fy - 0.5));
            for (let x = 0; x < width; x++) {
                let sum = 0;
                for (let sy = y0; sy < y1; sy++) {
                    const row = sy * image.width;
                    for (let sx = x0s[x]; sx < x1s[x]; sx++) {
                        sum += image.data[row + sx];
                    }
                }
                data[y * width + x] = Math.round(sum / ((y1 - y0) * (x1s[x] - x0s[x])));
            }
        }

        return { width, height, data };

    }

    /**
     * the normal map as a data texture, at most maxSize on either side
     * three.js scales oversized images down on upload, but not data textures, those fail to upload (the land then renders unlit, seen on phones with a 4096 limit)
     */
    static toNormalMap(image: IGrayImage, heightScale: number, maxSize: number = Number.POSITIVE_INFINITY): DataTexture {
        const fitted = ReliefUtil.toFitted(image, maxSize);
        const texture = new DataTexture(ReliefUtil.toNormals(fitted, heightScale), fitted.width, fitted.height, RGBAFormat, UnsignedByteType);
        // data textures default to nearest filtering without mipmaps
        texture.minFilter = LinearMipmapLinearFilter;
        texture.magFilter = LinearFilter;
        texture.generateMipmaps = true;
        texture.needsUpdate = true;
        return texture;
    }

}

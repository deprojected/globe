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

    static toNormalMap(image: IGrayImage, heightScale: number): DataTexture {
        const texture = new DataTexture(ReliefUtil.toNormals(image, heightScale), image.width, image.height, RGBAFormat, UnsignedByteType);
        // data textures default to nearest filtering without mipmaps
        texture.minFilter = LinearMipmapLinearFilter;
        texture.magFilter = LinearFilter;
        texture.generateMipmaps = true;
        texture.needsUpdate = true;
        return texture;
    }

}

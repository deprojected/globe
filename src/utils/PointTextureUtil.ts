import { CanvasTexture, Texture } from "three";

let pointTexture: Texture | undefined;

/**
 * the symbol of the points of layers and of the features of buffers
 *
 * @author deprojected
 * @since 27.12.2026
 */
export class PointTextureUtil {

    /**
     * a round dot with a darker rim, tinted by the color of the material or the vertices, one for all
     */
    static get(): Texture {
        if (!pointTexture) {
            const size = 64;
            const canvas = document.createElement('canvas');
            canvas.width = size;
            canvas.height = size;
            const context = canvas.getContext('2d')!;
            context.beginPath();
            context.arc(size / 2, size / 2, size / 2 - 1, 0, Math.PI * 2);
            context.fillStyle = '#333333';
            context.fill();
            context.beginPath();
            context.arc(size / 2, size / 2, size / 2 - 7, 0, Math.PI * 2);
            context.fillStyle = '#ffffff';
            context.fill();
            pointTexture = new CanvasTexture(canvas);
        }
        return pointTexture;
    }

}

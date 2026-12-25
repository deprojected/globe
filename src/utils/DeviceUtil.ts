/**
 * what the device the app runs on can be expected to take
 *
 * @author deprojected
 * @since 25.12.2026
 */
export class DeviceUtil {

    /**
     * a phone or tablet: its main pointer is a finger (a laptop with a touch screen has a fine one)
     * they have little memory, shared by the cpu and the gpu, and the browser ends the page ("Aw, Snap") when it runs out, so large textures are smaller there
     */
    static isTouch(): boolean {
        return typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;
    }

    /**
     * the side of a texture: the size wanted (another one on touch devices), at most the largest the gpu takes
     */
    static toTextureSize(size: number, touchSize: number, maxTextureSize: number, touch = DeviceUtil.isTouch()): number {
        return Math.min(touch ? touchSize : size, maxTextureSize);
    }

}

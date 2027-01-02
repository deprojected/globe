import { ThreeEvent } from "@react-three/fiber";
import { Object3D } from "three";

/**
 * the kinds of elements of the layers panel that can be selected by clicking them on the globe
 */
export type TSceneSelectKind = 'flight' | 'label' | 'circle' | 'triangle' | 'buffer' | 'sunPath' | 'eclipse' | 'drawing' | 'creature';

export interface ISceneSelection {
    kind: TSceneSelectKind;
    /**
     * the element's id
     */
    id: string;
}

/**
 * the pointer handlers of an object that can be clicked
 */
export interface ISelectHandlers {
    onClick: (e: ThreeEvent<MouseEvent>) => void;
    onPointerOver: (e: ThreeEvent<PointerEvent>) => void;
    onPointerOut: (e: ThreeEvent<PointerEvent>) => void;
}

/**
 * clicking an element on the globe selects it in the layers panel
 *
 * @author deprojected
 * @since 16.12.2026
 */
export class SceneSelectUtil {

    /**
     * a press and release further apart than this (in pixels) is a drag of the view, not a click
     */
    static readonly CLICK_TOLERANCE = 4;

    /**
     * whether an object is drawn: itself and all above it visible (the raycaster finds hidden objects too, i.e. a label behind the globe)
     */
    static isShown(object: Object3D | null): boolean {
        for (let o = object; o; o = o.parent) {
            if (!o.visible) {
                return false;
            }
        }
        return true;
    }

    /**
     * handlers that call onSelect on a click on a shown object, the pointer turns into a hand over it, none without onSelect
     * the nearest object takes the click (it does not pass on to those behind it)
     */
    static toHandlers(onSelect: (() => void) | undefined): ISelectHandlers | Record<string, never> {
        if (!onSelect) {
            return {};
        }
        const setCursor = (e: ThreeEvent<PointerEvent>, cursor: string) => {
            const target = e.nativeEvent.target;
            if (target instanceof HTMLElement) {
                target.style.cursor = cursor;
            }
        };
        return {
            onClick: e => {
                if (e.delta <= SceneSelectUtil.CLICK_TOLERANCE && SceneSelectUtil.isShown(e.object)) {
                    e.stopPropagation();
                    onSelect();
                }
            },
            onPointerOver: e => {
                if (SceneSelectUtil.isShown(e.object)) {
                    e.stopPropagation();
                    setCursor(e, 'pointer');
                }
            },
            onPointerOut: e => setCursor(e, ''),
        };
    }

}

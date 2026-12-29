import { useState } from "react";
import { IGeoJsonLayer } from "../components/types/IGeoJsonLayer";
import { ISnapContent, SnapContentUtil } from "./SnapContentUtil";
import { SnapUtil, TSnapSettings } from "./SnapUtil";

/**
 * snapping of everything placed on the globe by hand (see SnapUtil)
 */
export interface ISnapping {
    /**
     * which kinds are switched on, remembered in this browser
     */
    snap: TSnapSettings;
    setSnap: (snap: TSnapSettings) => void;
    /**
     * great circles, triangles and buffers as layers to snap to, asked for only while something is placed
     * @param exceptTriangleId a strip that is being extended, its own corners and sides are no places for another corner
     */
    getSnapContent: (exceptTriangleId?: string) => IGeoJsonLayer[];
}

/**
 * what labels, great circles, triangles and drawings snap to while they are placed: one setting for all, the content they snap to besides the layers
 *
 * @author deprojected
 * @since 29.12.2026
 */
export const useSnapping = (content: ISnapContent): ISnapping => {
    const [snap, setSnapState] = useState<TSnapSettings>(SnapUtil.load);
    const setSnap = (settings: TSnapSettings) => {
        setSnapState(settings);
        SnapUtil.save(settings);
    };
    const getSnapContent = (exceptTriangleId?: string) => SnapContentUtil.toLayers({ ...content, triangles: content.triangles.filter(t => t.id !== exceptTriangleId) });
    return { snap, setSnap, getSnapContent };
};

import { Dispatch, RefObject, SetStateAction, useEffect, useRef } from "react";
import { IViewApi } from "../components/types/IControlsProps";
import { IGeoJsonLayer } from "../components/types/IGeoJsonLayer";
import { MgrsViewUtil } from "./MgrsViewUtil";

/**
 * how long the camera rests before the mgrs grid is made for the view
 */
const MGRS_DELAY_MS = 250;

/**
 * the mgrs grid for the view: its cells are written into the built-in mgrs layer while it is shown
 * @returns a ref to the function that makes the grid for the view now, true if it changed (a rendered frame calls it rather than waiting for the camera to rest)
 *
 * @author deprojected
 * @since 24.12.2026
 */
export const useMgrsView = (geoJsonLayers: IGeoJsonLayer[], setGeoJsonLayers: Dispatch<SetStateAction<IGeoJsonLayer[]>>, viewApiRef: RefObject<IViewApi | undefined>, degSRef: RefObject<number>, degS: number) => {

    /**
     * the mgrs grid is made for the view while it is shown, once the camera has come to rest (and when the curvature changes)
     */
    const mgrsShown = geoJsonLayers.some(l => l.builtIn === 'mgrs' && l.visible);
    const mgrsKeyRef = useRef<string>('');
    /**
     * make the mgrs grid for the view now (while it is shown), true if it changed; a rendered frame calls it rather than waiting for the camera to rest (see renderKeyframes)
     */
    const mgrsUpdateRef = useRef<() => boolean>(undefined);
    useEffect(() => {
        if (!mgrsShown) {
            mgrsKeyRef.current = '';
            return;
        }
        let timeout: number | undefined;
        let frame = 0;
        let unsubscribe: (() => void) | undefined;
        const update = (): boolean => {
            window.clearTimeout(timeout);
            const viewApi = viewApiRef.current;
            if (!viewApi) {
                return false;
            }
            const started = performance.now();
            const grid = MgrsViewUtil.toGrid(viewApi, degSRef.current, mgrsKeyRef.current);
            const key = grid?.key ?? '';
            if (key === mgrsKeyRef.current) {
                return false;
            }
            mgrsKeyRef.current = key;
            console.log(`▦ mgrs grid ${key || 'none'} (${grid?.features?.length ?? 0} cells, ${Math.round(performance.now() - started)} ms)`);
            setGeoJsonLayers(prev => prev.map(l => l.builtIn === 'mgrs' ? { ...l, features: grid?.features ?? [] } : l));
            return true;
        };
        mgrsUpdateRef.current = update;
        const schedule = () => {
            window.clearTimeout(timeout);
            timeout = window.setTimeout(update, MGRS_DELAY_MS);
        };
        const attach = () => {
            const viewApi = viewApiRef.current;
            if (!viewApi) {
                frame = requestAnimationFrame(attach);
                return;
            }
            unsubscribe = viewApi.subscribe(schedule);
            schedule();
        };
        attach();
        return () => {
            cancelAnimationFrame(frame);
            unsubscribe?.();
            window.clearTimeout(timeout);
            mgrsUpdateRef.current = undefined;
        };
    }, [mgrsShown, degS]);
    return mgrsUpdateRef;

};

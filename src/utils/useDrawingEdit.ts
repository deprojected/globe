import { Position } from "geojson";
import { Dispatch, RefObject, SetStateAction, useEffect, useMemo, useRef, useState } from "react";
import { IViewApi } from "../components/types/IControlsProps";
import { IDrawing } from "../components/types/IDrawing";
import { IGeoJsonLayer } from "../components/types/IGeoJsonLayer";
import { DrawingUtil } from "./DrawingUtil";
import { GroundLabelUtil } from "./GroundLabelUtil";
import { NotificationUtil } from "./NotificationUtil";
import { PlacePickUtil } from "./PlacePickUtil";
import { RubberbandUtil } from "./RubberbandUtil";
import { SceneSelectUtil } from "./SceneSelectUtil";
import { SnapUtil, TSnapSettings } from "./SnapUtil";
import { IPickHover } from "./usePicking";

export interface IDrawingEditProps {
    viewApiRef: RefObject<IViewApi | undefined>;
    degSRef: RefObject<number>;
    reliefHeightRef: RefObject<number>;
    geoJsonLayers: IGeoJsonLayer[];
    /**
     * the other content the places snap to, asked for only when a drag starts
     */
    getSnapContent: () => IGeoJsonLayer[];
    snap: TSnapSettings;
    drawings: IDrawing[];
    setDrawings: Dispatch<SetStateAction<IDrawing[]>>;
}

/**
 * a vertex being dragged
 */
interface IDrag {
    pointerId: number;
    index: number;
    down: { x: number, y: number };
    /**
     * false until the pointer went further than a click does
     */
    moved: boolean;
    /**
     * what the vertex snaps to: everything but its own element, whose lines still run to its old place
     */
    layers: IGeoJsonLayer[];
}

/**
 * moving the vertices of one drawn element: its places have a dot, one is dragged to another place, a drag elsewhere still rotates the view
 * they snap like while drawing (see SnapUtil), not while shift is held; esc takes a drag back, without one it ends the moving
 *
 * @author deprojected
 * @since 29.12.2026
 */
export const useDrawingEdit = ({ viewApiRef, degSRef, reliefHeightRef, geoJsonLayers, getSnapContent, snap, drawings, setDrawings }: IDrawingEditProps) => {

    /**
     * the element whose places can be moved
     */
    const [id, setId] = useState<string>();
    /**
     * the vertex dragged and where to, null off the globe
     */
    const [moving, setMoving] = useState<{ index: number, place: Position | null }>();
    const [hover, setHover] = useState<IPickHover>();
    const drawing = id === undefined ? undefined : drawings.find(d => d.id === id);

    // read by the handlers, which are set up once per element
    const geoJsonLayersRef = useRef(geoJsonLayers);
    geoJsonLayersRef.current = geoJsonLayers;
    const stateRef = useRef({ drawing, snap, getSnapContent });
    stateRef.current = { drawing, snap, getSnapContent };

    // removed in the meantime
    const isGone = id !== undefined && !drawing;
    useEffect(() => {
        if (isGone) {
            setId(undefined);
        }
    }, [isGone]);

    useEffect(() => {
        if (id === undefined) {
            return;
        }
        const viewApi = viewApiRef.current;
        if (!viewApi) {
            setId(undefined);
            return;
        }
        const canvas = viewApi.getCanvas();
        const previousCursor = canvas.style.cursor;
        const picker = PlacePickUtil.create(viewApi, { degSRef, reliefHeightRef, geoJsonLayersRef });

        let drag: IDrag | undefined;
        let frame: number | undefined;
        let lastEvent: PointerEvent | undefined;
        // held shift places freely
        let free = false;

        const toNearest = (e: PointerEvent) => {
            const project = picker.toProjector();
            let nearest: { index: number, x: number, y: number, distance: number } | undefined;
            stateRef.current.drawing?.positions.forEach(([lon, lat], index) => {
                const at = project(lon, lat);
                const distance = at ? Math.hypot(at.x - e.clientX, at.y - e.clientY) : Infinity;
                if (at && distance <= SnapUtil.toTolerance(e.pointerType) && (!nearest || distance < nearest.distance)) {
                    nearest = { index, x: at.x, y: at.y, distance };
                }
            });
            return nearest;
        };

        const toPlace = (e: PointerEvent, layers: IGeoJsonLayer[]) => {
            const { ground } = picker.pick(e.clientX, e.clientY, false);
            if (!ground) {
                return undefined;
            }
            const found = free ? undefined : SnapUtil.find(layers, e.clientX, e.clientY, ground, picker.toProjector(), stateRef.current.snap, SnapUtil.toTolerance(e.pointerType));
            const { lon, lat } = found ?? ground;
            return { place: [lon, lat] as Position, text: found?.text ?? GroundLabelUtil.formatCoordinates(lon, lat), found };
        };

        const update = () => {
            const e = lastEvent;
            if (!e) {
                return;
            }
            if (drag?.moved) {
                const to = toPlace(e, drag.layers);
                canvas.style.cursor = 'grabbing';
                setMoving({ index: drag.index, place: to?.place ?? null });
                setHover({ x: e.clientX, y: e.clientY, text: to?.text, named: !!to?.found, marker: to?.found && { kind: to.found.kind, x: to.found.x, y: to.found.y } });
            } else if (!drag) {
                // not while the view is dragged
                const near = e.pointerType !== 'touch' && e.buttons === 0 ? toNearest(e) : undefined;
                canvas.style.cursor = near ? 'grab' : previousCursor;
                setHover(near && { x: e.clientX, y: e.clientY, text: 'drag to move this place', named: true, marker: { kind: 'vertex', x: near.x, y: near.y } });
            }
        };
        // once per frame at most while the pointer moves
        const updateSoon = () => {
            frame ??= requestAnimationFrame(() => {
                frame = undefined;
                update();
            });
        };
        const endDrag = () => {
            if (drag && canvas.hasPointerCapture(drag.pointerId)) {
                canvas.releasePointerCapture(drag.pointerId);
            }
            drag = undefined;
            setMoving(undefined);
            setHover(undefined);
            canvas.style.cursor = previousCursor;
        };

        // on the window and before anything else, so a drag that starts at a vertex does not rotate the view
        const handlePointerDown = (e: PointerEvent) => {
            if (e.target !== canvas) {
                return;
            }
            if (drag) {
                // a second finger neither rotates nor zooms while a vertex is dragged
                e.stopPropagation();
                return;
            }
            const near = e.button === 0 && e.isPrimary ? toNearest(e) : undefined;
            const { drawing: element, getSnapContent: getContent } = stateRef.current;
            if (!near || !element) {
                return;
            }
            e.stopPropagation();
            const own = DrawingUtil.toFeature(element);
            const layers = [...getContent(), ...geoJsonLayersRef.current].map(l => l.features.includes(own) ? { ...l, features: l.features.filter(f => f !== own) } : l);
            drag = { pointerId: e.pointerId, index: near.index, down: { x: e.clientX, y: e.clientY }, moved: false, layers };
            canvas.setPointerCapture(e.pointerId);
            canvas.style.cursor = 'grabbing';
        };
        const handlePointerMove = (e: PointerEvent) => {
            if (drag && e.pointerId !== drag.pointerId) {
                return;
            }
            lastEvent = e;
            free = e.shiftKey;
            if (drag && Math.hypot(e.clientX - drag.down.x, e.clientY - drag.down.y) > SceneSelectUtil.CLICK_TOLERANCE) {
                drag.moved = true;
            }
            updateSoon();
        };
        const handlePointerUp = (e: PointerEvent) => {
            if (!drag || e.pointerId !== drag.pointerId) {
                return;
            }
            const { index, moved, layers } = drag;
            free = e.shiftKey;
            const to = moved ? toPlace(e, layers) : undefined;
            const element = stateRef.current.drawing;
            endDrag();
            if (!moved || !element) {
                return;
            }
            if (!to) {
                NotificationUtil.info('that is off the globe, the place stays where it was');
                return;
            }
            const changed = DrawingUtil.moveVertex(element, index, to.place);
            if (!changed) {
                NotificationUtil.info('there is no line from there to the place next to it, it is the same or the opposite one; the place stays where it was');
                return;
            }
            // at once, for a second drag before the next render
            stateRef.current.drawing = changed;
            setDrawings(previous => previous.map(d => d.id === changed.id ? { ...d, positions: changed.positions } : d));
        };
        const handlePointerCancel = (e: PointerEvent) => {
            if (e.pointerId === drag?.pointerId) {
                endDrag();
            }
        };
        const handlePointerLeave = () => {
            if (!drag) {
                lastEvent = undefined;
                setHover(undefined);
            }
        };
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                if (drag) {
                    endDrag();
                } else {
                    setId(undefined);
                }
            }
        };
        const handleShift = (e: KeyboardEvent) => {
            if (e.key === 'Shift') {
                free = e.type === 'keydown';
                updateSoon();
            }
        };
        // the globe moves below a resting pointer, i.e. while zooming
        const unsubscribe = viewApi.subscribe(updateSoon);
        window.addEventListener('pointerdown', handlePointerDown, true);
        canvas.addEventListener('pointermove', handlePointerMove);
        canvas.addEventListener('pointerup', handlePointerUp);
        canvas.addEventListener('pointercancel', handlePointerCancel);
        canvas.addEventListener('pointerleave', handlePointerLeave);
        window.addEventListener('keydown', handleKeyDown, true);
        window.addEventListener('keydown', handleShift);
        window.addEventListener('keyup', handleShift);
        return () => {
            window.removeEventListener('pointerdown', handlePointerDown, true);
            canvas.removeEventListener('pointermove', handlePointerMove);
            canvas.removeEventListener('pointerup', handlePointerUp);
            canvas.removeEventListener('pointercancel', handlePointerCancel);
            canvas.removeEventListener('pointerleave', handlePointerLeave);
            window.removeEventListener('keydown', handleKeyDown, true);
            window.removeEventListener('keydown', handleShift);
            window.removeEventListener('keyup', handleShift);
            unsubscribe();
            if (frame !== undefined) {
                cancelAnimationFrame(frame);
            }
            endDrag();
        };
        // the handlers read the state through refs
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [id]);

    const rubberband = useMemo(() => {
        if (!drawing) {
            return undefined;
        }
        const moved = moving?.place ? DrawingUtil.moveVertex(drawing, moving.index, moving.place) : undefined;
        return RubberbandUtil.toMovingRubberband(moved ?? drawing, !!moved);
    }, [drawing, moving]);

    return { id, drawing, setId, hover, rubberband };

};

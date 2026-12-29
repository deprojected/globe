import { Position } from "geojson";
import { Dispatch, RefObject, SetStateAction, useEffect, useMemo, useRef, useState } from "react";
import { IViewApi } from "../components/types/IControlsProps";
import { IDrawing, TDrawingEdges } from "../components/types/IDrawing";
import { IGeoJsonLayer, TGeoJsonLayerKind } from "../components/types/IGeoJsonLayer";
import { DrawingUtil, TNearVertex } from "./DrawingUtil";
import { GroundLabelUtil } from "./GroundLabelUtil";
import { NotificationUtil } from "./NotificationUtil";
import { PlacePickUtil } from "./PlacePickUtil";
import { RubberbandUtil } from "./RubberbandUtil";
import { SceneSelectUtil } from "./SceneSelectUtil";
import { SnapUtil, TSnapSettings } from "./SnapUtil";
import { IPickHover } from "./usePicking";

/**
 * a click this close (in pixels) to the first or the last vertex means that vertex, more for a finger
 */
const VERTEX_TOLERANCE_PX = 8;
const VERTEX_TOLERANCE_TOUCH_PX = 18;
/**
 * a place this close (in pixels) to a point, a vertex, a crossing or a line snaps to it
 */
const SNAP_TOLERANCE_PX = 10;

export interface IDrawingProps {
    viewApiRef: RefObject<IViewApi | undefined>;
    degSRef: RefObject<number>;
    reliefHeightRef: RefObject<number>;
    geoJsonLayers: IGeoJsonLayer[];
    /**
     * the other content the places snap to, asked for only while drawing
     */
    getSnapContent: () => IGeoJsonLayer[];
    drawings: IDrawing[];
    setDrawings: Dispatch<SetStateAction<IDrawing[]>>;
}

/**
 * drawing points, lines and polygons by clicks on the globe: each click places a point or adds a vertex, a drag still rotates the view
 * the places snap to what is shown near them (see SnapUtil), not while shift is held
 * enter, or a click on the last vertex, finishes a line or a polygon, a click on its first vertex closes a polygon, backspace takes the last vertex back, esc cancels; points are placed one after the other until esc
 *
 * @author deprojected
 * @since 28.12.2026
 */
export const useDrawing = ({ viewApiRef, degSRef, reliefHeightRef, geoJsonLayers, getSnapContent, drawings, setDrawings }: IDrawingProps) => {

    /**
     * what is being drawn, undefined while nothing is
     */
    const [kind, setKind] = useState<TGeoJsonLayerKind>();
    const [positions, setPositions] = useState<Position[]>([]);
    /**
     * the group new elements go to, empty for the default one of their kind, and how their edges run
     */
    const [group, setGroup] = useState<string>('');
    const [edges, setEdges] = useState<TDrawingEdges>('shortest');
    /**
     * what the places snap to, remembered in this browser
     */
    const [snap, setSnapState] = useState<TSnapSettings>(SnapUtil.load);
    const setSnap = (settings: TSnapSettings) => {
        setSnapState(settings);
        SnapUtil.save(settings);
    };
    /**
     * the place a click would take, null off the globe, undefined without a mouse
     */
    const [mousePlace, setMousePlace] = useState<Position | null>();
    const [hover, setHover] = useState<IPickHover>();

    // read by the handlers, which are set up once per element
    const geoJsonLayersRef = useRef(geoJsonLayers);
    geoJsonLayersRef.current = geoJsonLayers;
    const getSnapContentRef = useRef(getSnapContent);
    getSnapContentRef.current = getSnapContent;
    const stateRef = useRef({ kind, positions, group, edges, drawings, snap });
    stateRef.current = { kind, positions, group, edges, drawings, snap };

    // at once, for a second click before the next render
    const changePositions = (next: Position[]) => {
        stateRef.current.positions = next;
        setPositions(next);
    };
    const start = (next?: TGeoJsonLayerKind) => {
        changePositions([]);
        setKind(next);
    };
    const complete = (vertices: Position[]) => {
        const state = stateRef.current;
        if (!state.kind) {
            return;
        }
        const drawing = DrawingUtil.create(state.kind, vertices, state.group, state.edges, state.drawings);
        console.log(`✎ ${drawing.name} drawn into ${drawing.group}`);
        state.drawings = [...state.drawings, drawing];
        setDrawings(previous => [...previous, drawing]);
        changePositions([]);
        if (state.kind !== 'point') {
            state.kind = undefined;
            setKind(undefined);
        }
    };
    const undo = () => changePositions(stateRef.current.positions.slice(0, -1));
    const finish = () => {
        const state = stateRef.current;
        if (state.kind === 'point') {
            start(undefined);
        } else if (state.kind && state.positions.length < DrawingUtil.MIN_POSITIONS[state.kind]) {
            NotificationUtil.info(DrawingUtil.toTooFew(state.kind));
        } else {
            complete(state.positions);
        }
    };

    useEffect(() => {
        if (!kind) {
            return;
        }
        const viewApi = viewApiRef.current;
        if (!viewApi) {
            setKind(undefined);
            return;
        }
        const canvas = viewApi.getCanvas();
        const previousCursor = canvas.style.cursor;
        canvas.style.cursor = 'crosshair';
        const picker = PlacePickUtil.create(viewApi, { degSRef, reliefHeightRef, geoJsonLayersRef });

        /**
         * the place under the pointer: the first or last vertex if it is close, else what it snaps to, else the ground
         */
        const toPlace = (e: PointerEvent, free: boolean): { place: Position, near?: TNearVertex, text: string, named: boolean, marker?: IPickHover['marker'] } | undefined => {
            const vertices = stateRef.current.positions;
            const project = picker.toProjector();
            const toScreen = (vertex: Position | undefined) => vertex && project(vertex[0], vertex[1]);
            const distanceTo = (vertex: Position | undefined) => {
                const at = toScreen(vertex);
                return at ? Math.hypot(at.x - e.clientX, at.y - e.clientY) : Infinity;
            };
            const toLast = distanceTo(vertices[vertices.length - 1]);
            const toFirst = vertices.length > 1 ? distanceTo(vertices[0]) : Infinity;
            if (Math.min(toFirst, toLast) <= (e.pointerType === 'touch' ? VERTEX_TOLERANCE_TOUCH_PX : VERTEX_TOLERANCE_PX)) {
                const near: TNearVertex = toFirst < toLast ? 'first' : 'last';
                const place = near === 'first' ? vertices[0] : vertices[vertices.length - 1];
                const ends = near === 'last' || kind === 'polygon';
                return {
                    near,
                    place,
                    marker: { kind: 'vertex', ...toScreen(place)! },
                    text: ends && vertices.length >= DrawingUtil.MIN_POSITIONS[kind] ? `finish the ${kind}` : near === 'first' ? 'the first place' : 'the last place',
                    named: true,
                };
            }
            const { ground } = picker.pick(e.clientX, e.clientY, false);
            if (!ground) {
                return undefined;
            }
            const found = free ? undefined : SnapUtil.find([...getSnapContentRef.current(), ...geoJsonLayersRef.current], e.clientX, e.clientY, ground, project, stateRef.current.snap, e.pointerType === 'touch' ? VERTEX_TOLERANCE_TOUCH_PX : SNAP_TOLERANCE_PX);
            const place = found ?? ground;
            return { place: [place.lon, place.lat], text: found?.text ?? GroundLabelUtil.formatCoordinates(place.lon, place.lat), named: !!found, marker: found && { kind: found.kind, x: found.x, y: found.y } };
        };

        // the search runs once per frame at most while the pointer moves
        let hoverFrame: number | undefined;
        let hoverEvent: PointerEvent | undefined;
        // held shift places freely
        let free = false;
        const updateHover = () => {
            hoverFrame ??= requestAnimationFrame(() => {
                hoverFrame = undefined;
                if (hoverEvent) {
                    const found = toPlace(hoverEvent, free);
                    setMousePlace(hoverEvent.pointerType === 'touch' ? undefined : found?.place ?? null);
                    setHover({ x: hoverEvent.clientX, y: hoverEvent.clientY, text: found?.text, named: found?.named, marker: hoverEvent.pointerType === 'touch' ? undefined : found?.marker });
                }
            });
        };
        const handlePointerMove = (e: PointerEvent) => {
            hoverEvent = e;
            free = e.shiftKey;
            updateHover();
        };
        // the globe moves below a resting pointer, i.e. while zooming
        const unsubscribe = viewApi.subscribe(updateHover);
        const handleShift = (e: KeyboardEvent) => {
            if (e.key === 'Shift') {
                free = e.type === 'keydown';
                updateHover();
            }
        };
        const handlePointerLeave = () => {
            hoverEvent = undefined;
            setHover(undefined);
            setMousePlace(previous => previous === undefined ? previous : null);
        };

        // a click is a press and release at (almost) the same place, anything more is a drag of the view
        let down: { x: number, y: number } | undefined;
        const handlePointerDown = (e: PointerEvent) => {
            // a second finger zooms
            down = e.button === 0 && e.isPrimary ? { x: e.clientX, y: e.clientY } : undefined;
        };
        const handlePointerUp = (e: PointerEvent) => {
            const clicked = down && e.button === 0 && Math.hypot(e.clientX - down.x, e.clientY - down.y) <= SceneSelectUtil.CLICK_TOLERANCE;
            down = undefined;
            // finished by an earlier click, before the handlers are gone
            if (!clicked || stateRef.current.kind !== kind) {
                return;
            }
            const found = toPlace(e, e.shiftKey);
            if (!found) {
                NotificationUtil.info(`click on the globe to draw the ${kind}`);
                return;
            }
            const click = DrawingUtil.toClicked(kind, stateRef.current.positions, found.place, found.near, stateRef.current.edges);
            if (click.refusal) {
                NotificationUtil.info(click.refusal);
            } else if (click.done) {
                complete(click.positions);
            } else {
                changePositions(click.positions);
            }
        };
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                start(undefined);
                return;
            }
            const target = e.target as HTMLElement | null;
            if ((e.key !== 'Enter' && e.key !== 'Backspace') || (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) {
                return;
            }
            // the button that started drawing still has the focus, enter would press it again
            e.preventDefault();
            e.stopPropagation();
            if (e.key === 'Backspace') {
                undo();
            } else if (!e.repeat) {
                finish();
            }
        };
        canvas.addEventListener('pointerdown', handlePointerDown);
        canvas.addEventListener('pointerup', handlePointerUp);
        canvas.addEventListener('pointermove', handlePointerMove);
        canvas.addEventListener('pointerleave', handlePointerLeave);
        window.addEventListener('keydown', handleKeyDown, true);
        window.addEventListener('keydown', handleShift);
        window.addEventListener('keyup', handleShift);
        return () => {
            canvas.removeEventListener('pointerdown', handlePointerDown);
            canvas.removeEventListener('pointerup', handlePointerUp);
            canvas.removeEventListener('pointermove', handlePointerMove);
            canvas.removeEventListener('pointerleave', handlePointerLeave);
            window.removeEventListener('keydown', handleKeyDown, true);
            window.removeEventListener('keydown', handleShift);
            window.removeEventListener('keyup', handleShift);
            unsubscribe();
            if (hoverFrame !== undefined) {
                cancelAnimationFrame(hoverFrame);
            }
            canvas.style.cursor = previousCursor;
            setHover(undefined);
            setMousePlace(undefined);
        };
        // the handlers read the state through refs
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [kind]);

    const rubberband = useMemo(
        () => kind ? RubberbandUtil.toDrawingRubberband(kind, positions, edges, mousePlace ?? undefined) : undefined,
        [kind, positions, edges, mousePlace]
    );

    return { kind, count: positions.length, start, undo, finish, group, setGroup, edges, setEdges, snap, setSnap, hover, rubberband };

};

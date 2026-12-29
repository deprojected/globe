import { Dispatch, RefObject, SetStateAction, useEffect, useMemo, useRef, useState } from "react";
import { IViewApi } from "../components/types/IControlsProps";
import { IDrawing } from "../components/types/IDrawing";
import { IGeoJsonLayer } from "../components/types/IGeoJsonLayer";
import { DrawingUtil } from "./DrawingUtil";
import { TLonLat } from "./GreatCircleUtil";
import { NotificationUtil } from "./NotificationUtil";
import { PlacePickUtil } from "./PlacePickUtil";
import { PolygonToolUtil, TParts, TPolygonTool } from "./PolygonToolUtil";
import { IRubberband } from "./RubberbandUtil";
import { SceneSelectUtil } from "./SceneSelectUtil";
import { IToolContent, IToolSource, ToolSourceUtil } from "./ToolSourceUtil";
import { IPickHover } from "./usePicking";

export type TToolSlot = 'a' | 'b';

/**
 * a polygon picked, and the others at the place clicked, to change to in the panel
 */
export interface IToolPick {
    source: IToolSource;
    others: IToolSource[];
}

const SYMBOLS: Record<TPolygonTool, string> = { intersect: '∩', union: '∪', difference: '−' };

export interface IToolsProps extends IToolContent {
    viewApiRef: RefObject<IViewApi | undefined>;
    degSRef: RefObject<number>;
    reliefHeightRef: RefObject<number>;
    setDrawings: Dispatch<SetStateAction<IDrawing[]>>;
    /**
     * true while the tools tab is shown, the outlines of the polygons picked are then drawn on the globe
     */
    active: boolean;
}

/**
 * the tools tab: two polygons picked by clicks on the globe, the tool, and the group its result goes to
 * a result is a drawn polygon of its own, it does not follow later changes of the two it was made from
 *
 * @author deprojected
 * @since 29.12.2026
 */
export const useTools = ({ viewApiRef, degSRef, reliefHeightRef, geoJsonLayers, triangles, buffers, setDrawings, active }: IToolsProps) => {

    const [tool, setTool] = useState<TPolygonTool>('intersect');
    const [picks, setPicks] = useState<Partial<Record<TToolSlot, IToolPick>>>({});
    const [group, setGroup] = useState<string>('');
    /**
     * which of the two the next click on the globe picks
     */
    const [slot, setSlot] = useState<TToolSlot>();
    const [hover, setHover] = useState<IPickHover>();
    /**
     * the element made last
     */
    const [result, setResult] = useState<{ id: string, name: string, group: string }>();

    // read by the handlers, which are set up once per pick
    const geoJsonLayersRef = useRef<IGeoJsonLayer[]>(geoJsonLayers);
    geoJsonLayersRef.current = geoJsonLayers;
    const stateRef = useRef({ content: { geoJsonLayers, triangles, buffers }, picks });
    stateRef.current = { content: { geoJsonLayers, triangles, buffers }, picks };

    useEffect(() => {
        if (!slot) {
            return;
        }
        const viewApi = viewApiRef.current;
        if (!viewApi) {
            setSlot(undefined);
            return;
        }
        const canvas = viewApi.getCanvas();
        const previousCursor = canvas.style.cursor;
        canvas.style.cursor = 'crosshair';
        const picker = PlacePickUtil.create(viewApi, { degSRef, reliefHeightRef, geoJsonLayersRef });

        /**
         * undefined off the globe; the one that is the other polygon already comes last
         */
        const find = (e: PointerEvent): IToolSource[] | undefined => {
            const { ground } = picker.pick(e.clientX, e.clientY, false);
            const { content, picks: current } = stateRef.current;
            const otherKey = current[slot === 'a' ? 'b' : 'a']?.source.key;
            const found = ground && ToolSourceUtil.find(content, ground.lon, ground.lat);
            return found && [...found.filter(s => s.key !== otherKey), ...found.filter(s => s.key === otherKey)];
        };

        let frame: number | undefined;
        let lastEvent: PointerEvent | undefined;
        const updateSoon = () => {
            frame ??= requestAnimationFrame(() => {
                frame = undefined;
                if (lastEvent) {
                    const found = find(lastEvent);
                    const more = found && found.length > 1 ? ` (+${found.length - 1})` : '';
                    setHover({ x: lastEvent.clientX, y: lastEvent.clientY, text: found && (found.length > 0 ? `${found[0].name}${more}` : 'no polygon here'), named: !!found?.length });
                }
            });
        };
        const handlePointerMove = (e: PointerEvent) => {
            lastEvent = e;
            updateSoon();
        };
        const handlePointerLeave = () => {
            lastEvent = undefined;
            setHover(undefined);
        };
        // the globe moves below a resting pointer, i.e. while zooming
        const unsubscribe = viewApi.subscribe(updateSoon);
        let down: { x: number, y: number } | undefined;
        const handlePointerDown = (e: PointerEvent) => {
            // a second finger zooms
            down = e.button === 0 && e.isPrimary ? { x: e.clientX, y: e.clientY } : undefined;
        };
        const handlePointerUp = (e: PointerEvent) => {
            const clicked = down && e.button === 0 && Math.hypot(e.clientX - down.x, e.clientY - down.y) <= SceneSelectUtil.CLICK_TOLERANCE;
            down = undefined;
            if (!clicked) {
                return;
            }
            const found = find(e);
            if (!found?.length) {
                NotificationUtil.info(found ? 'there is no polygon here, i.e. of a visible layer, a buffer, a triangle or a drawing' : 'click a polygon on the globe');
                return;
            }
            setPicks(previous => ({ ...previous, [slot]: { source: found[0], others: found.slice(1) } }));
            setResult(undefined);
            // the first one is followed by the second, until both are there
            setSlot(slot === 'a' && !stateRef.current.picks.b ? 'b' : undefined);
        };
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                setSlot(undefined);
            }
        };
        canvas.addEventListener('pointerdown', handlePointerDown);
        canvas.addEventListener('pointerup', handlePointerUp);
        canvas.addEventListener('pointermove', handlePointerMove);
        canvas.addEventListener('pointerleave', handlePointerLeave);
        window.addEventListener('keydown', handleKeyDown);
        return () => {
            canvas.removeEventListener('pointerdown', handlePointerDown);
            canvas.removeEventListener('pointerup', handlePointerUp);
            canvas.removeEventListener('pointermove', handlePointerMove);
            canvas.removeEventListener('pointerleave', handlePointerLeave);
            window.removeEventListener('keydown', handleKeyDown);
            unsubscribe();
            if (frame !== undefined) {
                cancelAnimationFrame(frame);
            }
            canvas.style.cursor = previousCursor;
            setHover(undefined);
        };
        // the handlers read the state through refs
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [slot]);

    const changePick = (changed: TToolSlot, key: string) => setPicks(previous => {
        const pick = previous[changed];
        const all = pick ? [pick.source, ...pick.others] : [];
        const source = all.find(s => s.key === key);
        return source ? { ...previous, [changed]: { source, others: all.filter(s => s !== source) } } : previous;
    });
    const swap = () => setPicks(previous => ({ a: previous.b, b: previous.a }));

    // the shapes are taken when the outlines are first shown, and stay so
    const a = picks.a?.source;
    const b = picks.b?.source;
    const partsA = useMemo(() => active || slot ? a?.toParts() : undefined, [a, active, slot]);
    const partsB = useMemo(() => active || slot ? b?.toParts() : undefined, [b, active, slot]);
    const rubberband = useMemo((): IRubberband | undefined => {
        const outlines = [partsA, partsB].flatMap(parts => parts ? PolygonToolUtil.toOutlines(parts) : []);
        return outlines.length > 0 ? { kind: 'drawing', lines: [], rings: outlines as TLonLat[][] } : undefined;
    }, [partsA, partsB]);

    const canRun = !!a && !!b && a.key !== b.key;
    const run = () => {
        if (!a || !b) {
            return;
        }
        let parts: TParts;
        try {
            parts = PolygonToolUtil.combine(tool, partsA ?? a.toParts(), partsB ?? b.toParts());
        } catch (error) {
            console.warn('failed to combine polygons', error);
            NotificationUtil.info(`${a.name} and ${b.name} could not be combined`);
            return;
        }
        if (parts.length === 0) {
            NotificationUtil.info(tool === 'intersect' ? `${a.name} and ${b.name} have no area in common` : `nothing of ${a.name} is left without ${b.name}`);
            return;
        }
        const drawing = DrawingUtil.createShape(`${a.name} ${SYMBOLS[tool]} ${b.name}`, group, parts);
        console.log(`✂ ${drawing.name} added to ${drawing.group}`);
        setDrawings(previous => [...previous, drawing]);
        setResult({ id: drawing.id, name: drawing.name, group: drawing.group });
        // ready for the next two, without a result the picks stay, to change one of them or the tool
        setPicks({});
    };

    return { tool, setTool, picks, changePick, swap, group, setGroup, slot, pick: setSlot, canRun, run, result, hover, rubberband };

};

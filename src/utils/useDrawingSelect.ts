import { RefObject, useEffect, useRef } from "react";
import { IViewApi } from "../components/types/IControlsProps";
import { IDrawing } from "../components/types/IDrawing";
import { IGeoJsonLayer } from "../components/types/IGeoJsonLayer";
import { IGroundPlace } from "../components/types/IGroundPrint";
import { DrawingUtil } from "./DrawingUtil";
import { IPlacePicker, PlacePickUtil } from "./PlacePickUtil";
import { ISceneSelection } from "./SceneSelectUtil";
import { SnapUtil } from "./SnapUtil";

export interface IDrawingSelectProps {
    viewApiRef: RefObject<IViewApi | undefined>;
    degSRef: RefObject<number>;
    reliefHeightRef: RefObject<number>;
    geoJsonLayers: IGeoJsonLayer[];
    drawings: IDrawing[];
    /**
     * false while clicks on the globe do something else
     */
    active: boolean;
    onSelect: (selection: ISceneSelection) => void;
    /**
     * what else lies on the ground at a place, looked for where there is no drawn element, undefined without any
     */
    findOnGround?: (place: IGroundPlace) => ISceneSelection | undefined;
}

/**
 * clicking a ship or creature (see CreatureUtil.findAt), or a drawn element on the globe, its point, line or outline, the inside of a polygon does not count, a large one would take every click
 * found by its distance on screen, the lines of a layer are one object without handlers of its own, unlike what SceneSelectUtil is for; the pointer turns into a hand over one
 *
 * @author deprojected
 * @since 29.12.2026
 * @returns the handler of clicks that hit none of the objects with handlers
 */
export const useDrawingSelect = (props: IDrawingSelectProps): (e: MouseEvent) => void => {

    const { viewApiRef, degSRef, reliefHeightRef, geoJsonLayers, drawings, active } = props;
    const propsRef = useRef(props);
    propsRef.current = props;
    const geoJsonLayersRef = useRef(geoJsonLayers);
    geoJsonLayersRef.current = geoJsonLayers;
    const pickerRef = useRef<{ viewApi: IViewApi, picker: IPlacePicker }>(undefined);

    const find = (x: number, y: number, pointerType: string): ISceneSelection | undefined => {
        const viewApi = viewApiRef.current;
        if (!viewApi) {
            return undefined;
        }
        if (pickerRef.current?.viewApi !== viewApi) {
            pickerRef.current = { viewApi, picker: PlacePickUtil.create(viewApi, { degSRef, reliefHeightRef, geoJsonLayersRef }) };
        }
        const { picker } = pickerRef.current;
        const { ground } = picker.pick(x, y, false);
        const layers = geoJsonLayersRef.current.filter(l => l.drawn);
        const found = ground && SnapUtil.find(layers, x, y, ground, picker.toProjector(), { point: true, vertex: false, crossing: false, edge: true }, SnapUtil.toTolerance(pointerType));
        const id = found && propsRef.current.drawings.find(d => DrawingUtil.toFeature(d) === found.feature)?.id;
        return id !== undefined ? { kind: 'drawing', id } : ground && propsRef.current.findOnGround?.(ground);
    };
    const findRef = useRef(find);
    findRef.current = find;

    const hasAny = drawings.length > 0 || !!props.findOnGround;
    useEffect(() => {
        if (!active || !hasAny) {
            return;
        }
        let frame: number | undefined;
        let hand: HTMLCanvasElement | undefined;
        const release = () => {
            if (hand) {
                hand.style.cursor = '';
                hand = undefined;
            }
        };
        // on the window, the canvas may not be there yet
        const handlePointerMove = (e: PointerEvent) => {
            // a drag of the view, or a finger, which has no cursor
            if (e.buttons !== 0 || e.pointerType === 'touch') {
                return;
            }
            const canvas = viewApiRef.current?.getCanvas();
            if (!canvas || e.target !== canvas) {
                release();
                return;
            }
            frame ??= requestAnimationFrame(() => {
                frame = undefined;
                if (findRef.current(e.clientX, e.clientY, e.pointerType)) {
                    hand = canvas;
                    canvas.style.cursor = 'pointer';
                } else {
                    release();
                }
            });
        };
        window.addEventListener('pointermove', handlePointerMove);
        return () => {
            window.removeEventListener('pointermove', handlePointerMove);
            if (frame !== undefined) {
                cancelAnimationFrame(frame);
            }
            release();
        };
    }, [active, hasAny, viewApiRef]);

    return e => {
        if (!active || !hasAny || e.type !== 'click') {
            return;
        }
        const selection = find(e.clientX, e.clientY, (e as PointerEvent).pointerType ?? 'mouse');
        if (selection) {
            props.onSelect(selection);
        }
    };

};

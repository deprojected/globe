import { Dispatch, RefObject, SetStateAction, useEffect, useMemo, useRef, useState } from "react";
import { IViewApi } from "../components/types/IControlsProps";
import { ICreature } from "../components/types/ICreature";
import { IBuffer } from "../components/types/IBuffer";
import { IGeoJsonLayer, TGeoJsonLayerGeometry } from "../components/types/IGeoJsonLayer";
import { IGroundLabel } from "../components/types/IGroundLabel";
import { IGreatCircle, IGreatCircleEnd, TPickMode } from "../components/types/IGreatCircle";
import { IGroundPlace } from "../components/types/IGroundPrint";
import { ISunPath } from "../components/types/ISunPath";
import { ITriangle } from "../components/types/ITriangle";
import { CreatureUtil } from "./CreatureUtil";
import { BufferUtil } from "./BufferUtil";
import { GreatCircleUtil } from "./GreatCircleUtil";
import { GroundLabelUtil } from "./GroundLabelUtil";
import { NotificationUtil } from "./NotificationUtil";
import { PlacePickUtil } from "./PlacePickUtil";
import { RubberbandUtil } from "./RubberbandUtil";
import { SnapUtil, TSnapKind, TSnapSettings } from "./SnapUtil";
import { SunPathUtil } from "./SunPathUtil";
import { TJoinRefusal, TriangleStripUtil } from "./TriangleStripUtil";
import { TFaceCorners, TriangleUtil } from "./TriangleUtil";

/**
 * why a corner can not be added to a strip of triangles (see TriangleStripUtil.toJoin)
 */
const JOIN_REFUSALS: Record<TJoinRefusal, string> = {
    corner: 'there is a corner of the strip already, pick another place',
    inside: 'that place is inside of the strip, pick one outside of it',
    overlap: 'a triangle to there would overlap the strip, pick another place',
};

/**
 * what the next click on the globe places, for the hints while picking
 */
export const PICK_SUBJECTS: Record<TPickMode, string> = {
    label: 'the label',
    circleFrom: 'the start of the great circle',
    circleTo: 'the end of the great circle',
    triangleA: 'corner A of the triangle',
    triangleB: 'corner B of the triangle',
    triangleC: 'corner C of the triangle',
    triangleNext: 'the next corner of the strip',
    bufferSource: 'the feature for the buffer',
    bufferRadius: 'the radius of the buffer',
    bufferNext: 'another radius of the buffer',
    sunPath: 'the sun path',
    scaleBar: 'the scale bar',
    tintKey: 'the key of the tints',
    compassRose: 'the compass rose',
    creature: 'the ship or creature',
};

export interface IPickHover {
    x: number;
    y: number;
    text?: string;
    named?: boolean;
    /**
     * the place it snaps to
     */
    marker?: { kind: TSnapKind, x: number, y: number };
}

export interface IPickingProps {
    viewApiRef: RefObject<IViewApi | undefined>;
    degSRef: RefObject<number>;
    reliefHeightRef: RefObject<number>;
    geoJsonLayers: IGeoJsonLayer[];
    /**
     * the other content to snap to, without the triangle of the given id, asked for only while picking
     */
    getSnapContent: (exceptTriangleId?: string) => IGeoJsonLayer[];
    snap: TSnapSettings;
    triangles: ITriangle[];
    buffers: IBuffer[];
    setGroundLabels: Dispatch<SetStateAction<IGroundLabel[]>>;
    setGreatCircles: Dispatch<SetStateAction<IGreatCircle[]>>;
    setTriangles: Dispatch<SetStateAction<ITriangle[]>>;
    setBuffers: Dispatch<SetStateAction<IBuffer[]>>;
    setSunPaths: Dispatch<SetStateAction<ISunPath[]>>;
    /**
     * where what can be moved is now, the ships and creatures by their id
     */
    places: Record<'scaleBar' | 'tintKey' | 'compassRose', IGroundPlace>;
    creatures: ICreature[];
    setScaleBar: Dispatch<SetStateAction<IGroundPlace>>;
    setTintKey: Dispatch<SetStateAction<IGroundPlace>>;
    setCompassRose: Dispatch<SetStateAction<IGroundPlace>>;
    setCreatures: Dispatch<SetStateAction<ICreature[]>>;
}

/**
 * placing content by clicks on the globe: a label, the ends of a great circle, the corners of a triangle and the next corners of a strip, a feature and the radii of the buffer around it, the place of a sun path
 * labels, ends, corners, sun paths and what is printed on the ground (scale bar, key of the tints, compass rose, ships and creatures) snap to what is shown near them (see SnapUtil), not while shift is held, the feature and the radii of a buffer do not
 * the handlers on the canvas are set up once per picking, the hover text by the pointer comes with the place's name or coordinates, the rubberband with the lines from the places picked so far, or from where something moved lies, to the mouse
 *
 * @author deprojected
 * @since 24.12.2026
 */
export const usePicking = ({ viewApiRef, degSRef, reliefHeightRef, geoJsonLayers, getSnapContent, snap, triangles, buffers, setGroundLabels, setGreatCircles, setTriangles, setBuffers, setSunPaths, places, creatures, setScaleBar, setTintKey, setCompassRose, setCreatures }: IPickingProps) => {

    /**
     * while set, the next click on the globe places a label, the start or the end of a great circle, or a corner of a triangle (a drag still rotates the view)
     */
    const [picking, setPicking] = useState<TPickMode>();
    /**
     * the places picked so far: the start of the great circle being placed, or the first corners of the triangle
     */
    const [picked, setPicked] = useState<IGreatCircleEnd[]>([]);
    useEffect(() => {
        if (picking !== 'circleTo' && picking !== 'triangleB' && picking !== 'triangleC') {
            setPicked(prev => prev.length > 0 ? [] : prev);
        }
    }, [picking]);
    /**
     * the feature picked for a buffer while its radius is picked, and the radius under the mouse (rounded, negative inside of a polygon, undefined off the globe, right on the feature and without a mouse)
     */
    const [bufferSource, setBufferSource] = useState<{ name: string, geometry: TGeoJsonLayerGeometry }>();
    const [mouseRadiusKm, setMouseRadiusKm] = useState<number>();
    useEffect(() => {
        if (picking !== 'bufferRadius') {
            setBufferSource(undefined);
        }
        if (picking !== 'bufferRadius' && picking !== 'bufferNext') {
            setMouseRadiusKm(undefined);
        }
    }, [picking]);
    /**
     * the buffer that gets further radii, one after the other until picking is stopped
     */
    const [extendBufferId, setExtendBufferId] = useState<string>();
    const buffersRef = useRef<IBuffer[]>(buffers);
    buffersRef.current = buffers;
    const handleExtendBuffer = (id?: string) => {
        setExtendBufferId(id);
        setPicking(id !== undefined ? 'bufferNext' : undefined);
    };
    const extendingBuffer = picking === 'bufferNext';
    const extendedBuffer = extendingBuffer ? buffers.find(b => b.id === extendBufferId) : undefined;
    const bufferGone = extendingBuffer && !extendedBuffer;
    useEffect(() => {
        if (bufferGone) {
            setPicking(undefined);
        }
    }, [bufferGone]);
    /**
     * what the radius being picked is measured from, the same while radii are added
     */
    const extendedName = extendedBuffer?.name;
    const extendedGeometry = extendedBuffer?.source;
    const radiusSource = useMemo(
        () => extendedGeometry ? { name: extendedName ?? '', geometry: extendedGeometry } : bufferSource,
        [extendedName, extendedGeometry, bufferSource]
    );
    /**
     * the triangle growing into a strip while its next corners are picked, one after the other until picking is stopped
     */
    const [extendTriangleId, setExtendTriangleId] = useState<string>();
    const trianglesRef = useRef<ITriangle[]>(triangles);
    trianglesRef.current = triangles;
    const handleExtendTriangle = (id?: string) => {
        setExtendTriangleId(id);
        setPicking(id !== undefined ? 'triangleNext' : undefined);
    };
    const extending = picking === 'triangleNext';
    const extendable = triangles.some(t => t.id === extendTriangleId);
    useEffect(() => {
        if (extending && !extendable) {
            setPicking(undefined);
        }
    }, [extending, extendable]);
    /**
     * the ship or creature whose new place is picked
     */
    const [moveCreatureId, setMoveCreatureId] = useState<string>();
    const handleMoveCreature = (id?: string) => {
        setMoveCreatureId(id);
        setPicking(id !== undefined ? 'creature' : undefined);
    };
    /**
     * the label just placed, its text field gets the focus
     */
    const [focusLabelId, setFocusLabelId] = useState<string>();
    /**
     * the name of the feature (see LabelPickUtil), or else the coordinates under the mouse while placing a label, shown next to the cursor (not part of captured frames)
     */
    const [pickHover, setPickHover] = useState<IPickHover>();
    /**
     * the place a click would take while the mouse hovers, null off the globe, undefined without a mouse: a finger has no place before it taps, so there is no rubberband
     * kept from one pick to the next, so the lines stay while the mouse rests after a click
     */
    const [mousePlace, setMousePlace] = useState<{ lon: number, lat: number } | null>();
    useEffect(() => {
        if (!picking) {
            setMousePlace(undefined);
        }
    }, [picking]);
    // from where to where something is moved
    const moved = picking === 'creature' ? creatures.find(c => c.id === moveCreatureId) : picking === 'scaleBar' || picking === 'tintKey' || picking === 'compassRose' ? places[picking] : undefined;
    const rubberband = useMemo(
        () => moved ? mousePlace !== undefined ? RubberbandUtil.toMoveRubberband(moved, mousePlace ?? undefined) : undefined : picking === 'bufferRadius' || picking === 'bufferNext' ? RubberbandUtil.toBufferRubberband(radiusSource?.geometry, mouseRadiusKm) : mousePlace !== undefined ? RubberbandUtil.toRubberband(picking, picked, triangles.find(t => t.id === extendTriangleId), mousePlace ?? undefined) : undefined,
        [picking, picked, moved, triangles, extendTriangleId, mousePlace, radiusSource, mouseRadiusKm]
    );
    /**
     * the layers as rendered, for the label search while picking (the picking handlers are set up once per picking)
     */
    const geoJsonLayersRef = useRef<IGeoJsonLayer[]>(geoJsonLayers);
    geoJsonLayersRef.current = geoJsonLayers;
    const snapRef = useRef({ snap, getSnapContent });
    snapRef.current = { snap, getSnapContent };
    useEffect(() => {
        if (!picking) {
            return;
        }
        const viewApi = viewApiRef.current;
        if (!viewApi) {
            setPicking(undefined);
            return;
        }
        const subject = PICK_SUBJECTS[picking];
        const pickingRadius = picking === 'bufferRadius' || picking === 'bufferNext';
        const pickingPrint = picking === 'scaleBar' || picking === 'tintKey' || picking === 'compassRose' || picking === 'creature';
        const canvas = viewApi.getCanvas();
        const previousCursor = canvas.style.cursor;
        canvas.style.cursor = 'crosshair';

        const picker = PlacePickUtil.create(viewApi, { degSRef, reliefHeightRef, geoJsonLayersRef });
        // the radius of a buffer goes to the ground clicked, not to a feature there
        const pick = (clientX: number, clientY: number) => picker.pick(clientX, clientY, !pickingRadius);
        /**
         * the radius of a buffer through a place, negative inside of a polygon, undefined right on its feature
         */
        const toRadiusKm = ({ lon, lat }: { lon: number, lat: number }): number | undefined => {
            const throughKm = radiusSource ? BufferUtil.toRadiusKm(radiusSource.geometry, lon, lat) : 0;
            return throughKm !== 0 ? BufferUtil.roundRadius(throughKm) : undefined;
        };
        /**
         * where a label, an end, a corner or something printed on the ground goes, and its name if there is one; a print has no use for names, it only goes where it snaps to
         */
        const pickPlace = (e: PointerEvent, free: boolean) => {
            const { ground, named } = pick(e.clientX, e.clientY);
            const project = picker.toProjector();
            const layers = [...snapRef.current.getSnapContent(picking === 'triangleNext' ? extendTriangleId : undefined), ...geoJsonLayersRef.current];
            const found = ground && !free ? SnapUtil.find(layers, e.clientX, e.clientY, ground, project, snapRef.current.snap, SnapUtil.toTolerance(e.pointerType)) : undefined;
            // a place at a crossing of the graticule is more than one of its lines, the coordinates say both
            const isOnGraticule = !!found && found.kind !== 'edge' && geoJsonLayersRef.current.some(l => l.id === named?.layerId && l.builtIn === 'graticule');
            return SnapUtil.toNamedPlace(ground, isOnGraticule || pickingPrint ? undefined : named, found, free);
        };
        // held shift places freely
        let free = false;
        // the search runs once per frame at most while the pointer moves
        let hoverFrame: number | undefined;
        let hoverEvent: PointerEvent | undefined;
        const updateHover = () => {
            if (hoverFrame === undefined) {
                hoverFrame = requestAnimationFrame(() => {
                    hoverFrame = undefined;
                    if (!hoverEvent) {
                        return;
                    }
                    if (picking === 'bufferSource' || pickingRadius) {
                        const { ground, named } = pick(hoverEvent.clientX, hoverEvent.clientY);
                        const at = { x: hoverEvent.clientX, y: hoverEvent.clientY };
                        const radiusKm = ground && pickingRadius ? toRadiusKm(ground) : undefined;
                        setMouseRadiusKm(hoverEvent.pointerType === 'touch' ? undefined : radiusKm);
                        const text = picking === 'bufferSource' ? named?.text ?? (ground ? 'no feature with a name here' : undefined)
                            : radiusKm !== undefined ? `${radiusSource?.name} · ${BufferUtil.formatRadius(radiusKm)}` : ground ? `on ${radiusSource?.name}` : undefined;
                        setPickHover({ ...at, text, named: !!named || radiusKm !== undefined });
                        return;
                    }
                    const place = pickPlace(hoverEvent, free);
                    if (hoverEvent.pointerType === 'touch') {
                        setMousePlace(undefined);
                    } else {
                        setMousePlace(place ? { lon: place.lon, lat: place.lat } : null);
                    }
                    const name = place && (place.name ?? GroundLabelUtil.formatCoordinates(place.lon, place.lat));
                    const snapped = hoverEvent.pointerType === 'touch' ? undefined : place?.snapped;
                    const marker = snapped && { kind: snapped.kind, x: snapped.x, y: snapped.y };
                    const strip = picking === 'triangleNext' ? trianglesRef.current.find(t => t.id === extendTriangleId) : undefined;
                    if (strip && place) {
                        // the side it would be joined to
                        const side = TriangleStripUtil.toJoin(strip, place);
                        const before = typeof side === 'string' ? '' : `${side.map(TriangleUtil.toCornerName).join('')} → `;
                        setPickHover({ x: hoverEvent.clientX, y: hoverEvent.clientY, text: `${before}${name}`, named: place.name !== undefined && typeof side !== 'string', marker });
                        return;
                    }
                    const before = picking === 'circleFrom' ? 'from ' : picking === 'triangleA' ? 'A: ' : picked.map(end => `${end.text} → `).join('');
                    const text = name !== undefined ? `${before}${name}` : name;
                    setPickHover({ x: hoverEvent.clientX, y: hoverEvent.clientY, text, named: place?.name !== undefined, marker });
                });
            }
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
            setPickHover(undefined);
            setMouseRadiusKm(undefined);
            setMousePlace(prev => prev === undefined ? prev : null);
        };

        // a click is a press and release at (almost) the same place, anything more is a drag of the view
        let down: { x: number, y: number } | undefined;
        const handlePointerDown = (e: PointerEvent) => {
            down = e.button === 0 ? { x: e.clientX, y: e.clientY } : undefined;
        };
        const handlePointerUp = (e: PointerEvent) => {
            if (!down || e.button !== 0 || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) {
                down = undefined;
                return;
            }
            down = undefined;
            const { ground, named } = pick(e.clientX, e.clientY);
            if (!named && !ground) {
                NotificationUtil.info(`click on the globe to place ${subject}`);
                return;
            }
            if (pickingPrint) {
                const place = pickPlace(e, e.shiftKey);
                if (!place) {
                    NotificationUtil.info(`click on the globe to place ${subject}`);
                    return;
                }
                const to: IGroundPlace = { lon: place.lon, lat: place.lat };
                if (picking === 'scaleBar') {
                    setScaleBar(to);
                } else if (picking === 'tintKey') {
                    setTintKey(to);
                } else if (picking === 'creature') {
                    setCreatures(prev => prev.map(c => c.id === moveCreatureId ? { ...c, ...CreatureUtil.toPlace(to), visible: true } : c));
                } else {
                    setCompassRose(to);
                }
                setPicking(undefined);
                return;
            }
            if (picking === 'bufferSource') {
                const layer = geoJsonLayersRef.current.find(l => l.id === named?.layerId);
                if (!named || !layer?.labelField) {
                    NotificationUtil.info('there is no feature with a name here, a buffer needs one of a visible layer with a name field');
                    return;
                }
                setBufferSource({ name: named.text, geometry: BufferUtil.toSourceGeometry(layer.features, named.feature, layer.labelField) });
                setPicking('bufferRadius');
                return;
            }
            if (pickingRadius) {
                const radiusKm = ground && toRadiusKm(ground);
                if (!radiusSource || !radiusKm || !BufferUtil.hasRing(radiusSource.geometry, radiusKm)) {
                    NotificationUtil.info(`click farther from ${radiusSource && BufferUtil.isArea(radiusSource.geometry) ? 'the border of ' : ''}${radiusSource?.name || 'the feature'} to set the radius of the buffer`);
                    return;
                }
                if (picking === 'bufferNext') {
                    const buffer = buffersRef.current.find(b => b.id === extendBufferId);
                    const extended = buffer && BufferUtil.addRadius(buffer, radiusKm);
                    if (!extended) {
                        NotificationUtil.info(`there is a ring at ${BufferUtil.formatRadius(radiusKm)} already, pick another place`);
                        return;
                    }
                    console.log(`◎ ring at ${BufferUtil.formatRadius(radiusKm)} added around ${extended.name}`);
                    // at once, for a second click before the next render
                    buffersRef.current = buffersRef.current.map(b => b.id === extended.id ? extended : b);
                    setBuffers(prev => prev.map(b => b.id === extended.id ? extended : b));
                    return;
                }
                console.log(`◎ buffer placed around ${radiusSource.name}, ${BufferUtil.formatRadius(radiusKm)}`);
                setBuffers(prev => [...prev, BufferUtil.create(radiusSource.name, radiusSource.geometry, radiusKm, [ground!.lon, ground!.lat])]);
                setPicking(undefined);
                return;
            }
            // onto what it snaps to, or a named point or line, else where clicked
            const { lon, lat, name: placeName } = pickPlace(e, e.shiftKey)!;
            const end: IGreatCircleEnd = { text: placeName ?? GroundLabelUtil.formatCoordinates(lon, lat), lon, lat };
            if (picking === 'label') {
                const label = GroundLabelUtil.create(end.lon, end.lat, end.text);
                console.log(`🏷 label placed at ${label.text}`);
                setGroundLabels(prev => [...prev, label]);
                setFocusLabelId(label.id);
                setPicking(undefined);
            } else if (picking === 'sunPath') {
                console.log(`☀ sun path placed at ${end.text}`);
                setSunPaths(prev => [...prev, SunPathUtil.create(end.lon, end.lat, end.text)]);
                setPicking(undefined);
            } else if (picking === 'circleFrom') {
                setPicked([end]);
                setPicking('circleTo');
            } else if (picking === 'circleTo') {
                const [from] = picked;
                if (!GreatCircleUtil.isDefined(from, end)) {
                    NotificationUtil.info('the end must not be the start or opposite to it, pick another place');
                    return;
                }
                console.log(`◯ great circle placed from ${from.text} to ${end.text}`);
                setGreatCircles(prev => [...prev, GreatCircleUtil.create(from, end)]);
                setPicking(undefined);
            } else if (picking === 'triangleNext') {
                const strip = trianglesRef.current.find(t => t.id === extendTriangleId);
                if (!strip) {
                    setPicking(undefined);
                    return;
                }
                const side = TriangleStripUtil.toJoin(strip, end);
                if (typeof side === 'string') {
                    NotificationUtil.info(JOIN_REFUSALS[side]);
                    return;
                }
                const name = TriangleUtil.toCornerName(strip.corners.length);
                const extended = TriangleStripUtil.extend(strip, placeName !== undefined ? end : { ...end, text: name }, side);
                console.log(`△ corner ${name} joined to ${side.map(TriangleUtil.toCornerName).join('')}`);
                // at once, for a second click before the next render
                trianglesRef.current = trianglesRef.current.map(t => t.id === strip.id ? extended : t);
                setTriangles(prev => prev.map(t => t.id === strip.id ? extended : t));
            } else {
                // a corner without a named place is just A, B or C, its coordinates show in the panel
                const corner: IGreatCircleEnd = placeName !== undefined ? end : { ...end, text: TriangleUtil.toCornerName(picked.length) };
                if (picked.some(other => !GreatCircleUtil.isDefined(other, corner))) {
                    NotificationUtil.info('a corner must not be another corner or opposite to it, pick another place');
                    return;
                }
                if (picked.length < 2) {
                    setPicked([...picked, corner]);
                    setPicking(picked.length === 0 ? 'triangleB' : 'triangleC');
                    return;
                }
                const corners: TFaceCorners = [picked[0], picked[1], corner];
                if (!TriangleUtil.isDefined(corners)) {
                    NotificationUtil.info('the three corners lie on one great circle, pick another place');
                    return;
                }
                const triangle = TriangleUtil.create(corners);
                console.log(`△ triangle placed at ${TriangleUtil.toListText(triangle)}`);
                setTriangles(prev => [...prev, triangle]);
                setPicking(undefined);
            }
        };
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                setPicking(undefined);
            }
        };
        canvas.addEventListener('pointerdown', handlePointerDown);
        canvas.addEventListener('pointerup', handlePointerUp);
        canvas.addEventListener('pointermove', handlePointerMove);
        canvas.addEventListener('pointerleave', handlePointerLeave);
        window.addEventListener('keydown', handleKeyDown);
        window.addEventListener('keydown', handleShift);
        window.addEventListener('keyup', handleShift);
        return () => {
            canvas.removeEventListener('pointerdown', handlePointerDown);
            canvas.removeEventListener('pointerup', handlePointerUp);
            canvas.removeEventListener('pointermove', handlePointerMove);
            canvas.removeEventListener('pointerleave', handlePointerLeave);
            window.removeEventListener('keydown', handleKeyDown);
            window.removeEventListener('keydown', handleShift);
            window.removeEventListener('keyup', handleShift);
            unsubscribe();
            if (hoverFrame !== undefined) {
                cancelAnimationFrame(hoverFrame);
            }
            canvas.style.cursor = previousCursor;
            setPickHover(undefined);
        };
        // the refs and setters passed in keep their identity
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [picking, picked, extendTriangleId, extendBufferId, moveCreatureId, radiusSource]);
    return { picking, setPicking, extendTriangleId, extending, handleExtendTriangle, extendBufferId, extendingBuffer, handleExtendBuffer, moveCreatureId: picking === 'creature' ? moveCreatureId : undefined, handleMoveCreature, focusLabelId, setFocusLabelId, pickHover, rubberband };

};

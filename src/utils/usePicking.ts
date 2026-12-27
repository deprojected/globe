import { Dispatch, RefObject, SetStateAction, useEffect, useMemo, useRef, useState } from "react";
import { Vector3 } from "three";
import { IViewApi } from "../components/types/IControlsProps";
import { IBuffer } from "../components/types/IBuffer";
import { IGeoJsonLayer, TGeoJsonLayerGeometry } from "../components/types/IGeoJsonLayer";
import { IGroundLabel } from "../components/types/IGroundLabel";
import { IGreatCircle, IGreatCircleEnd, TPickMode } from "../components/types/IGreatCircle";
import { ITriangle } from "../components/types/ITriangle";
import { IRasterData } from "../raster/IRasterData";
import { RasterUtil } from "../raster/RasterUtil";
import { AssetUtil } from "./AssetUtil";
import { BufferUtil } from "./BufferUtil";
import { GeoUtil } from "./GeoUtil";
import { GreatCircleUtil } from "./GreatCircleUtil";
import { GroundLabelUtil } from "./GroundLabelUtil";
import { LabelPickUtil, TLabelProjector } from "./LabelPickUtil";
import { NotificationUtil } from "./NotificationUtil";
import { RubberbandUtil } from "./RubberbandUtil";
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
};

export interface IPickHover {
    x: number;
    y: number;
    text?: string;
    named?: boolean;
}

export interface IPickingProps {
    viewApiRef: RefObject<IViewApi | undefined>;
    degSRef: RefObject<number>;
    reliefHeightRef: RefObject<number>;
    geoJsonLayers: IGeoJsonLayer[];
    triangles: ITriangle[];
    setGroundLabels: Dispatch<SetStateAction<IGroundLabel[]>>;
    setGreatCircles: Dispatch<SetStateAction<IGreatCircle[]>>;
    setTriangles: Dispatch<SetStateAction<ITriangle[]>>;
    setBuffers: Dispatch<SetStateAction<IBuffer[]>>;
}

/**
 * placing content by clicks on the globe: a label, the ends of a great circle, the corners of a triangle and the next corners of a strip, a feature and the radius of the buffer around it
 * the handlers on the canvas are set up once per picking, the hover text by the pointer comes with the place's name or coordinates, the rubberband with the lines from the places picked so far to the mouse
 *
 * @author deprojected
 * @since 24.12.2026
 */
export const usePicking = ({ viewApiRef, degSRef, reliefHeightRef, geoJsonLayers, triangles, setGroundLabels, setGreatCircles, setTriangles, setBuffers }: IPickingProps) => {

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
     * the feature picked for a buffer while its radius is picked, and the radius under the mouse (rounded, undefined off the globe, inside of the feature and without a mouse)
     */
    const [bufferSource, setBufferSource] = useState<{ name: string, geometry: TGeoJsonLayerGeometry }>();
    const [mouseRadiusKm, setMouseRadiusKm] = useState<number>();
    useEffect(() => {
        if (picking !== 'bufferRadius') {
            setBufferSource(undefined);
            setMouseRadiusKm(undefined);
        }
    }, [picking]);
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
    const rubberband = useMemo(
        () => picking === 'bufferRadius' ? RubberbandUtil.toBufferRubberband(bufferSource?.geometry, mouseRadiusKm) : mousePlace !== undefined ? RubberbandUtil.toRubberband(picking, picked, triangles.find(t => t.id === extendTriangleId), mousePlace ?? undefined) : undefined,
        [picking, picked, triangles, extendTriangleId, mousePlace, bufferSource, mouseRadiusKm]
    );
    /**
     * the layers as rendered, for the label search while picking (the picking handlers are set up once per picking)
     */
    const geoJsonLayersRef = useRef<IGeoJsonLayer[]>(geoJsonLayers);
    geoJsonLayersRef.current = geoJsonLayers;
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
        const canvas = viewApi.getCanvas();
        const previousCursor = canvas.style.cursor;
        canvas.style.cursor = 'crosshair';

        // positions are found on the terrain, where the layers' points and lines are drawn (at sea level until the elevation is loaded)
        let rasterData: IRasterData | undefined;
        RasterUtil.getRasterData(AssetUtil.url(GroundLabelUtil.ELEVATION_PATH)).then(data => {
            rasterData = data;
        }).catch(e => console.warn('elevation for labels not loaded', e));

        /**
         * screen positions of geographic positions on the surface at the labels' height, none on the far side of the globe (its surface facing away from the camera)
         */
        const toProjector = (): TLabelProjector => {
            const baseGeo = GeoUtil.toSphereCapGeo(degSRef.current, 0);
            const sphereCapGeo = { ...baseGeo };
            const camera = new Vector3(...viewApi.getGeoCamera());
            const project = viewApi.getProjector();
            const position = new Vector3();
            const normal = new Vector3();
            const toCamera = new Vector3();
            return (lon, lat) => {
                sphereCapGeo.scale = (baseGeo.radius + GroundLabelUtil.toOffH(lon, lat, rasterData, reliefHeightRef.current)) / baseGeo.radius;
                GeoUtil.toCapPosition(lon, lat, sphereCapGeo, position);
                GeoUtil.toCapNormal(lon, lat, sphereCapGeo, normal);
                if (normal.dot(toCamera.copy(camera).sub(position)) <= 0) {
                    return undefined;
                }
                return project(position.x, position.y, position.z);
            };
        };
        /**
         * the ground under the pointer, and the feature there with its name (searched top down through the layers with a label field)
         */
        const pick = (clientX: number, clientY: number) => {
            const { origin, direction } = viewApi.getRay(clientX, clientY);
            const ground = GroundLabelUtil.intersectSurface(new Vector3(...origin), new Vector3(...direction), degSRef.current, rasterData, reliefHeightRef.current);
            // the radius of a buffer goes to the ground clicked, not to a feature there
            const named = picking === 'bufferRadius' ? undefined : LabelPickUtil.pick(geoJsonLayersRef.current, clientX, clientY, ground, toProjector());
            return { ground, named };
        };
        /**
         * the radius of a buffer through a place, undefined inside of its feature
         */
        const toRadiusKm = ({ lon, lat }: { lon: number, lat: number }): number | undefined => {
            const distanceKm = bufferSource ? BufferUtil.toDistanceKm(bufferSource.geometry, lon, lat) : 0;
            return distanceKm > 0 ? BufferUtil.roundRadius(distanceKm) : undefined;
        };
        // the search runs once per frame at most while the pointer moves
        let hoverFrame: number | undefined;
        let hoverEvent: PointerEvent | undefined;
        const handlePointerMove = (e: PointerEvent) => {
            hoverEvent = e;
            if (hoverFrame === undefined) {
                hoverFrame = requestAnimationFrame(() => {
                    hoverFrame = undefined;
                    if (!hoverEvent) {
                        return;
                    }
                    const { ground, named } = pick(hoverEvent.clientX, hoverEvent.clientY);
                    if (picking === 'bufferSource' || picking === 'bufferRadius') {
                        const at = { x: hoverEvent.clientX, y: hoverEvent.clientY };
                        const radiusKm = ground && picking === 'bufferRadius' ? toRadiusKm(ground) : undefined;
                        setMouseRadiusKm(hoverEvent.pointerType === 'touch' ? undefined : radiusKm);
                        const text = picking === 'bufferSource' ? named?.text ?? (ground ? 'no feature with a name here' : undefined)
                            : radiusKm !== undefined ? `${bufferSource?.name} · ${BufferUtil.formatRadius(radiusKm)}` : ground ? `inside of ${bufferSource?.name}` : undefined;
                        setPickHover({ ...at, text, named: !!named || radiusKm !== undefined });
                        return;
                    }
                    if (hoverEvent.pointerType === 'touch') {
                        setMousePlace(undefined);
                    } else {
                        setMousePlace(named ? { lon: named.lon, lat: named.lat } : ground ? { lon: ground.lon, lat: ground.lat } : null);
                    }
                    const name = named?.text ?? (ground ? GroundLabelUtil.formatCoordinates(ground.lon, ground.lat) : undefined);
                    const strip = picking === 'triangleNext' ? trianglesRef.current.find(t => t.id === extendTriangleId) : undefined;
                    if (strip && (named || ground)) {
                        // the side it would be joined to
                        const side = TriangleStripUtil.toJoin(strip, named ?? ground!);
                        const before = typeof side === 'string' ? '' : `${side.map(TriangleUtil.toCornerName).join('')} → `;
                        setPickHover({ x: hoverEvent.clientX, y: hoverEvent.clientY, text: `${before}${name}`, named: !!named && typeof side !== 'string' });
                        return;
                    }
                    const before = picking === 'circleFrom' ? 'from ' : picking === 'triangleA' ? 'A: ' : picked.map(end => `${end.text} → `).join('');
                    const text = name !== undefined ? `${before}${name}` : name;
                    setPickHover({ x: hoverEvent.clientX, y: hoverEvent.clientY, text, named: !!named });
                });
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
            if (picking === 'bufferRadius') {
                const radiusKm = ground && toRadiusKm(ground);
                if (!bufferSource || !radiusKm) {
                    NotificationUtil.info(`click outside of ${bufferSource?.name ?? 'the feature'} to set the radius of the buffer`);
                    return;
                }
                console.log(`◎ buffer placed around ${bufferSource.name}, ${BufferUtil.formatRadius(radiusKm)}`);
                setBuffers(prev => [...prev, BufferUtil.create(bufferSource.name, bufferSource.geometry, radiusKm)]);
                setPicking(undefined);
                return;
            }
            // on a point the label goes onto the point, on a line onto its closest place, in a polygon or elsewhere where clicked
            const end: IGreatCircleEnd = named ? { text: named.text, lon: named.lon, lat: named.lat } : { text: GroundLabelUtil.formatCoordinates(ground!.lon, ground!.lat), lon: ground!.lon, lat: ground!.lat };
            if (picking === 'label') {
                const label = GroundLabelUtil.create(end.lon, end.lat, end.text);
                console.log(`🏷 label placed at ${label.text}`);
                setGroundLabels(prev => [...prev, label]);
                setFocusLabelId(label.id);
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
                const extended = TriangleStripUtil.extend(strip, named ? end : { ...end, text: name }, side);
                console.log(`△ corner ${name} joined to ${side.map(TriangleUtil.toCornerName).join('')}`);
                // at once, for a second click before the next render
                trianglesRef.current = trianglesRef.current.map(t => t.id === strip.id ? extended : t);
                setTriangles(prev => prev.map(t => t.id === strip.id ? extended : t));
            } else {
                // a corner without a named place is just A, B or C, its coordinates show in the panel
                const corner: IGreatCircleEnd = named ? end : { ...end, text: TriangleUtil.toCornerName(picked.length) };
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
        return () => {
            canvas.removeEventListener('pointerdown', handlePointerDown);
            canvas.removeEventListener('pointerup', handlePointerUp);
            canvas.removeEventListener('pointermove', handlePointerMove);
            canvas.removeEventListener('pointerleave', handlePointerLeave);
            window.removeEventListener('keydown', handleKeyDown);
            if (hoverFrame !== undefined) {
                cancelAnimationFrame(hoverFrame);
            }
            canvas.style.cursor = previousCursor;
            setPickHover(undefined);
        };
        // the refs and setters passed in keep their identity
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [picking, picked, extendTriangleId, bufferSource]);
    return { picking, setPicking, extendTriangleId, extending, handleExtendTriangle, focusLabelId, setFocusLabelId, pickHover, rubberband };

};

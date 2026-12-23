import { useEffect, useRef, useState } from "react";
import { Vector3 } from "three";
import { ElevationUtil } from "../utils/ElevationUtil";
import { FONT_FAMILY } from "../utils/FontUtil";
import { GroundLabelUtil } from "../utils/GroundLabelUtil";
import { ReadoutUtil } from "../utils/ReadoutUtil";
import { TerrainTileUtil } from "../utils/TerrainTileUtil";
import { IGrayImage } from "../utils/PngUtil";
import { useElevationRaster } from "../utils/useElevationRaster";
import { IViewApi } from "./types/IControlsProps";

export interface IReadoutProps {
    /**
     * false hides the readout: switched off in the view tab, while a place is picked (the pick hint shows then) or during a render
     */
    active: boolean;
    getViewApi: () => IViewApi | undefined;
    instant: number;
    degS: number;
    reliefHeight: number;
}

/**
 * gap between the pointer and the readout, and the room it takes (about) before it flips to the other side of the pointer
 */
const OFFSET = 16;
const FLIP_MARGIN_X = 240;
const FLIP_MARGIN_Y = 100;

/**
 * the pointer rests this long on a place before its terrain tile is fetched, so sweeping over the globe does not fetch every tile passed
 */
const TILE_DWELL_MS = 150;

interface IShownReadout {
    x: number;
    y: number;
    lines: string[];
}

/**
 * values of the place under the pointer, next to it: its coordinates, elevation, the local solar time and the sun's altitude with the phase of the day (see ReadoutUtil)
 * for a mouse or pen over the globe only, not while dragging the view, not on touch screens (there is no pointer resting over a place)
 * dom over the canvas, it never shows in captured frames
 *
 * @author deprojected
 * @since 23.12.2026
 */
function ReadoutComponent(props: IReadoutProps) {

    const { active, getViewApi, instant, degS, reliefHeight } = props;

    // the 8 bit raster finds the place on the surface as it is drawn, the 16 bit image gives its elevation in meters
    const rasterData = useElevationRaster();
    const [elevation, setElevation] = useState<IGrayImage>();
    useEffect(() => {
        if (!active || elevation) {
            return;
        }
        let cancelled = false;
        ElevationUtil.loadSource().then(source => {
            if (!cancelled) {
                setElevation(source.image);
            }
        }).catch(e => console.warn('elevation for the readout not loaded', e));
        return () => {
            cancelled = true;
        };
    }, [active, elevation]);
    const [shown, setShown] = useState<IShownReadout>();

    // the listener is added once per activation, it reaches the current values through a ref
    const valuesRef = useRef({ getViewApi, instant, degS, reliefHeight, rasterData, elevation });
    valuesRef.current = { getViewApi, instant, degS, reliefHeight, rasterData, elevation };
    // the last pointer position over the canvas, so a change of the instant (time running, a key previewed) updates the values in place
    const pointerRef = useRef<{ x: number, y: number }>(undefined);

    const update = () => {
        const pointer = pointerRef.current;
        const { getViewApi, instant, degS, reliefHeight, rasterData, elevation } = valuesRef.current;
        const viewApi = getViewApi();
        if (!pointer || !viewApi) {
            setShown(undefined);
            return;
        }
        const { origin, direction } = viewApi.getRay(pointer.x, pointer.y);
        const ground = GroundLabelUtil.intersectSurface(new Vector3(...origin), new Vector3(...direction), degS, rasterData, reliefHeight);
        if (!ground) {
            setShown(undefined);
            return;
        }
        const readout = ReadoutUtil.toReadout(ground.lon, ground.lat, instant, elevation);
        setShown({ ...pointer, lines: ReadoutUtil.toLines(readout) });
        // the detailed elevation once the pointer rests here, the readout is updated when the tile is there
        window.clearTimeout(tileTimerRef.current);
        if (readout.elevationApprox && TerrainTileUtil.toPosition(ground.lon, ground.lat)) {
            tileTimerRef.current = window.setTimeout(() => {
                TerrainTileUtil.loadElevation(ground.lon, ground.lat).then(detailed => {
                    if (detailed !== undefined && pointerRef.current) {
                        updateRef.current();
                    }
                });
            }, TILE_DWELL_MS);
        }
    };
    const tileTimerRef = useRef<number>(undefined);
    useEffect(() => () => window.clearTimeout(tileTimerRef.current), []);
    const updateRef = useRef(update);
    updateRef.current = update;

    useEffect(() => {
        if (!active) {
            pointerRef.current = undefined;
            window.clearTimeout(tileTimerRef.current);
            setShown(undefined);
            return;
        }
        // the search along the ray runs once per frame at most while the pointer moves
        let frame: number | undefined;
        const handleMove = (e: PointerEvent) => {
            const canvas = valuesRef.current.getViewApi()?.getCanvas();
            pointerRef.current = e.target === canvas && e.pointerType !== 'touch' && e.buttons === 0 ? { x: e.clientX, y: e.clientY } : undefined;
            frame ??= requestAnimationFrame(() => {
                frame = undefined;
                updateRef.current();
            });
        };
        const handleLeave = () => {
            pointerRef.current = undefined;
            window.clearTimeout(tileTimerRef.current);
            setShown(undefined);
        };
        window.addEventListener('pointermove', handleMove);
        document.documentElement.addEventListener('pointerleave', handleLeave);
        return () => {
            window.removeEventListener('pointermove', handleMove);
            document.documentElement.removeEventListener('pointerleave', handleLeave);
            if (frame !== undefined) {
                cancelAnimationFrame(frame);
            }
        };
    }, [active]);

    // the same place at another instant, or once the elevation is loaded
    useEffect(() => {
        if (active && pointerRef.current) {
            updateRef.current();
        }
    }, [active, instant, degS, reliefHeight, rasterData, elevation]);

    if (!shown) {
        return null;
    }
    // to the other side of the pointer near the right and the bottom edge, so it stays on screen
    const flipX = shown.x > window.innerWidth - FLIP_MARGIN_X;
    const flipY = shown.y > window.innerHeight - FLIP_MARGIN_Y;
    return (
        <div style={{
            position: 'fixed',
            left: shown.x + (flipX ? -OFFSET : OFFSET),
            top: shown.y + (flipY ? -OFFSET : OFFSET),
            transform: `translate(${flipX ? '-100%' : '0'}, ${flipY ? '-100%' : '0'})`,
            padding: '4px 8px',
            backgroundColor: 'rgba(30, 30, 28, 0.85)',
            border: '1px solid rgba(255, 255, 255, 0.15)',
            borderRadius: '2px',
            color: 'rgba(230, 230, 230, 0.85)',
            fontFamily: FONT_FAMILY,
            fontSize: '11px',
            lineHeight: 1.5,
            whiteSpace: 'nowrap',
            pointerEvents: 'none',
            zIndex: 12,
        }}>
            {shown.lines.map(line => <div key={line}>{line}</div>)}
        </div>
    );

}

export default ReadoutComponent;

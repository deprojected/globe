import { Line } from "@react-three/drei";
import { useEffect, useMemo, useState } from "react";
import { CompassRoseUtil } from "../utils/CompassRoseUtil";
import { GreatCircleUtil } from "../utils/GreatCircleUtil";
import { LandUtil } from "../utils/LandUtil";
import { LineStencilUtil } from "../utils/LineStencilUtil";
import { SceneWorkUtil } from "../utils/SceneWorkUtil";
import { useElevationRaster } from "../utils/useElevationRaster";
import GroundPrintComponent from "./GroundPrintComponent";
import { IGroundPlace } from "./types/IGroundPrint";
import { ICompassRoseLook } from "./types/ISymbology";

export interface ICompassRoseProps {
    place: IGroundPlace;
    look: ICompassRoseLook;
    degS: number;
    /**
     * share of the terrain's relief, see GeoUtil.toTerrainHeight
     */
    reliefHeight: number;
}

/**
 * below everything placed on the ground, the rose itself included
 * the lines write their depth, a little in front of where they are, so a line of the graticule at the same place is not drawn over them: from a crossing of the graticule, where the rose snaps to, the four main ones run exactly along them
 */
const RENDER_ORDER = GreatCircleUtil.LINE_RENDER_ORDER - 0.02;
/**
 * output pixels, of the lines of the eight main winds and of the others
 */
const WIDTH_MAIN = 1.2;
const WIDTH_OTHER = 0.7;

/**
 * a compass rose printed on the ground and the rhumb lines from it across the sea, as on old charts and globes
 *
 * @author deprojected
 * @since 30.12.2026
 */
function CompassRoseComponent(props: ICompassRoseProps) {

    const { place, look, degS, reliefHeight } = props;
    const { km, reachKm } = look;
    const linesShown = look.lineOpacity > 0;

    const rasterData = useElevationRaster();
    const [isLand, setIsLand] = useState<(lon: number, lat: number) => boolean>();
    useEffect(() => {
        if (!linesShown || isLand) {
            return;
        }
        let cancelled = false;
        // a rendered frame waits for the lines
        const done = SceneWorkUtil.begin();
        LandUtil.load().then(areas => {
            if (!cancelled) {
                setIsLand(() => (lon: number, lat: number) => LandUtil.isLand(areas, lon, lat));
            }
        }).catch(e => console.error('failed to load the land the rhumb lines end at', e)).finally(done);
        return () => {
            cancelled = true;
            done();
        };
    }, [linesShown, isLand]);

    const lines = useMemo(() => linesShown && isLand ? CompassRoseUtil.toRhumbLines({ ...place, km, reachKm }, isLand) : [], [place, km, reachKm, linesShown, isLand]);
    // one geometry per width, pairs of places
    const segments = useMemo(() => [true, false].map(main => {
        const places = lines.filter(line => line.main === main).flatMap(({ runs }) => runs.flatMap(run => run.slice(1).flatMap((place, index) => [run[index], place])));
        return { main, points: GreatCircleUtil.toScenePoints(places, degS, rasterData, reliefHeight) };
    }).filter(({ points }) => points.length > 0), [lines, degS, rasterData, reliefHeight]);

    return (
        <group frustumCulled={false}>
            {segments.map(({ main, points }) => (
                <Line key={`${main}`} segments points={points} color={look.color} opacity={look.lineOpacity} transparent={true} lineWidth={main ? WIDTH_MAIN : WIDTH_OTHER} polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-20} renderOrder={RENDER_ORDER} {...LineStencilUtil.toProps(LineStencilUtil.RHUMB_REF)} />
            ))}
            <GroundPrintComponent kind={CompassRoseUtil} place={place} look={look} degS={degS} reliefHeight={reliefHeight} />
        </group>
    );

}

export default CompassRoseComponent;

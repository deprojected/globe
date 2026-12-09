import { Line } from "@react-three/drei";
import { useMemo } from "react";
import { Vector3 } from "three";
import { EclipsePathUtil } from "../utils/EclipsePathUtil";
import { EclipseUtil } from "../utils/EclipseUtil";
import { FlightUtil } from "../utils/FlightUtil";
import { GeoUtil } from "../utils/GeoUtil";
import { GreatCircleUtil, TLonLat } from "../utils/GreatCircleUtil";
import { GroundLabelUtil } from "../utils/GroundLabelUtil";
import { PathUtil } from "../utils/PathUtil";
import { useElevationRaster } from "../utils/useElevationRaster";
import LeaderLabelComponent from "./LeaderLabelComponent";
import { IEclipseItem } from "./types/IEclipseItem";

export interface IEclipsePathProps {
    eclipse: IEclipseItem;
    instant: number;
    degS: number;
}

const CENTER_WIDTH = 2;
const CENTER_OPACITY = 0.6;
const LIMIT_WIDTH = 1;
const LIMIT_OPACITY = 0.45;
const SHADOW_WIDTH = 2;
const SHADOW_OPACITY = 0.9;
/**
 * the track of a lunar eclipse, like the moon's track
 */
const LUNAR_WIDTH = 1.5;
const LUNAR_OPACITY = 0.5;

/**
 * an eclipse added in the layers panel
 * solar: the center line and the limits of totality (or annularity), the outline of the moon's full shadow at the instant while it lies on the earth, and a label on the center line like a flight's
 * lunar: the track of the place where the moon stands overhead from the start to the end of the eclipse
 * the lines follow the terrain like great circles (see GreatCircleComponent)
 *
 * @author deprojected
 * @since 09.12.2026
 */
function EclipsePathComponent(props: IEclipsePathProps) {

    const { eclipse, instant, degS } = props;
    const { label } = eclipse;
    const color = EclipseUtil.colorOf(eclipse);
    const solar = eclipse.body === 'solar';

    const rasterData = useElevationRaster();

    const toPoints = useMemo(() => {
        const baseGeo = GeoUtil.toSphereCapGeo(degS, 0);
        const sphereCapGeo = { ...baseGeo };
        return (run: TLonLat[]): Vector3[] => run.map(([lon, lat]) => {
            sphereCapGeo.scale = (baseGeo.radius + GroundLabelUtil.toOffH(lon, lat, rasterData)) / baseGeo.radius;
            return GeoUtil.degToSphereCapPos(lon - 180, lat, sphereCapGeo);
        });
    }, [degS, rasterData]);

    // the center line of a solar eclipse (the path is cached by its peak), the place below the moon of a lunar eclipse
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const track = useMemo(() => PathUtil.toEclipseTrack(eclipse), [eclipse.id, eclipse.body, eclipse.kind, eclipse.peak]);
    const lines = useMemo(() => {
        if (solar) {
            const path = EclipsePathUtil.toPath(eclipse.peak);
            return { center: path.center.map(toPoints), limits: path.limits.map(toPoints) };
        }
        const run: TLonLat[] = track.coordinates.map(([lon, lat]) => [lon, lat]);
        return { center: GreatCircleUtil.splitAtAntimeridian(run).map(toPoints), limits: [] };
    }, [solar, eclipse.peak, track, toPoints]);

    // the shadow only while it lies on the earth, so away from the eclipse nothing is computed
    const shadow = useMemo(() => {
        if (!solar || instant < track.start || instant > track.end) {
            return [];
        }
        return EclipsePathUtil.toFootprint(instant)?.edges.map(toPoints) ?? [];
    }, [solar, instant, track, toPoints]);

    // the label's anchor on the center line, at the given percentage of its length
    const anchor = useMemo(() => {
        if (!solar || track.coordinates.length < 2) {
            return undefined;
        }
        const { lon, lat } = FlightUtil.sample(track, FlightUtil.instantAtDistance(track, label.position / 100));
        const sphereCapGeo = GeoUtil.toSphereCapGeo(degS, GroundLabelUtil.toOffH(lon, lat, rasterData));
        return {
            position: GeoUtil.degToSphereCapPos(lon - 180, lat, sphereCapGeo),
            up: GeoUtil.degToSphereCapNrm(lon - 180, lat, sphereCapGeo).normalize(),
        };
    }, [solar, track, label.position, degS, rasterData]);

    return (
        <group frustumCulled={false} visible={eclipse.visible}>
            {lines.center.map((points, index) => (
                <Line key={`center-${index}`} points={points} color={color} opacity={solar ? CENTER_OPACITY : LUNAR_OPACITY} transparent={true} lineWidth={solar ? CENTER_WIDTH : LUNAR_WIDTH} />
            ))}
            {lines.limits.map((points, index) => (
                <Line key={`limit-${index}`} points={points} color={color} opacity={LIMIT_OPACITY} transparent={true} lineWidth={LIMIT_WIDTH} />
            ))}
            {shadow.map((points, index) => (
                <Line key={`shadow-${index}`} points={points} color={color} opacity={SHADOW_OPACITY} transparent={true} lineWidth={SHADOW_WIDTH} />
            ))}
            {anchor ? (
                <LeaderLabelComponent
                    anchor={anchor.position}
                    up={anchor.up}
                    text={EclipseUtil.toTitle(eclipse)}
                    color={color}
                    visible={eclipse.visible && label.visible}
                    length={label.length}
                />
            ) : null}
        </group>
    );

}

export default EclipsePathComponent;

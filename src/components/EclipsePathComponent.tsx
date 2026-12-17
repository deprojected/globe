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
import { LineStencilUtil } from "../utils/LineStencilUtil";
import { RouteSymbolUtil } from "../utils/RouteSymbolUtil";
import LeaderLabelComponent from "./LeaderLabelComponent";
import { IEclipseItem } from "./types/IEclipseItem";
import { ILabelSymbols } from "./types/ILabelSymbol";
import { IRouteSymbol } from "./types/IRouteSymbol";

export interface IEclipsePathProps {
    eclipse: IEclipseItem;
    /**
     * the symbols of the label, resolved (see LabelSymbolUtil.resolve)
     */
    labelSymbols: ILabelSymbols;
    /**
     * the label shown (while the item is)
     */
    labelShown: boolean;
    /**
     * length of the leader line in output pixels, seen from the side (it points away from the surface)
     */
    labelLength: number;
    /**
     * where the leader line attaches, in percent of the center line's length (solar eclipses only)
     */
    labelPosition: number;
    /**
     * stencil value of the lines, so they are blended once per pixel (see LineStencilUtil)
     */
    stencilRef: number;
    /**
     * the symbol of the center line (of a lunar eclipse its track), resolved (see RouteSymbolUtil.resolve), the other lines scale with it
     */
    routeSymbol: IRouteSymbol;
    instant: number;
    degS: number;
    /**
     * share of the terrain's relief, see GeoUtil.toTerrainHeight
     */
    reliefHeight: number;
    /**
     * called on a click on it, which chooses it in the style's items (see SceneSelectUtil), none while nothing can be selected
     */
    onSelect?: () => void;
}

/**
 * after the water's sun glint (2), like flight routes: lines write depth, the additive glint drawn after them would be missing under them and they would show dark on it
 */
const LINE_RENDER_ORDER = 3;
/**
 * the center line at the default route symbol (see RouteSymbolUtil.DEFAULT), the other lines scale with the symbol relative to it
 */
const CENTER_WIDTH = RouteSymbolUtil.DEFAULT.width;
const CENTER_OPACITY = RouteSymbolUtil.DEFAULT.opacity;
const LIMIT_WIDTH = 1;
const LIMIT_OPACITY = 0.45;
const SHADOW_WIDTH = 2;
const SHADOW_OPACITY = 0.9;
/**
 * the outline of the half shadow, where the eclipse is seen partial, and the lines of equal magnitude inside it (the part of the sun's diameter covered, as on NASA's maps)
 * solid, fainter towards the outer edge
 */
const PARTIAL_MAGNITUDES = [0, 0.2, 0.4, 0.6, 0.8];
const PENUMBRA_WIDTH = 1.5;
/**
 * opacity of the outer edge (magnitude 0), growing by this much per magnitude towards the full shadow
 */
const PENUMBRA_OPACITY = 0.12;
const PENUMBRA_OPACITY_PER_MAGNITUDE = 0.4;
/**
 * the track of a lunar eclipse, like the moon's track
 * the widths and opacities above are those of the default route symbol (a center line of CENTER_WIDTH and CENTER_OPACITY), the route symbol scales them all
 */
const LUNAR_WIDTH = CENTER_WIDTH;
const LUNAR_OPACITY = CENTER_OPACITY;

/**
 * an eclipse shown by the style
 * solar: the center line and the limits of totality (or annularity), the outline of the moon's full shadow at the instant while it lies on the earth, and a label on the center line like a flight's
 * and the outline of the half shadow at the instant, where the eclipse is seen partial, with lines of equal magnitude 0.2, 0.4, 0.6 and 0.8
 * lunar: the track of the place where the moon stands overhead from the start to the end of the eclipse
 * the lines follow the terrain like great circles (see GreatCircleComponent)
 *
 * @author deprojected
 * @since 09.12.2026
 */
function EclipsePathComponent(props: IEclipsePathProps) {

    const { eclipse, labelSymbols, labelShown, labelLength, labelPosition, stencilRef, routeSymbol, instant, degS, reliefHeight, onSelect } = props;
    const stencil = LineStencilUtil.toProps(stencilRef);
    const { color } = routeSymbol;
    const solar = eclipse.body === 'solar';
    // every line scales with the route symbol, its center line (or track) takes it as it is (relative to the defaults)
    const widthScale = routeSymbol.width / CENTER_WIDTH;
    const opacityScale = routeSymbol.opacity / CENTER_OPACITY;
    const toWidth = (width: number) => Math.max(0.5, width * widthScale);
    const toOpacity = (opacity: number) => Math.min(1, opacity * opacityScale);
    // the center line and the limits dashed, the outlines of the shadows stay solid
    const dash = routeSymbol.dashed ? { dashed: true, dashScale: 100, dashSize: 1 } : {};

    const rasterData = useElevationRaster();

    const toPoints = useMemo(() => {
        const baseGeo = GeoUtil.toSphereCapGeo(degS, 0);
        const sphereCapGeo = { ...baseGeo };
        // densified, so no straight segment between far apart points cuts through the ground (and is hidden by it)
        return (run: TLonLat[]): Vector3[] => EclipsePathUtil.densify(run).map(([lon, lat]) => {
            sphereCapGeo.scale = (baseGeo.radius + GroundLabelUtil.toOffH(lon, lat, rasterData, reliefHeight)) / baseGeo.radius;
            return GeoUtil.degToSphereCapPos(lon - 180, lat, sphereCapGeo);
        });
    }, [degS, rasterData, reliefHeight]);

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

    // the half shadow and its magnitude lines only while it lies on the earth
    const penumbra = useMemo(() => {
        if (!solar) {
            return [];
        }
        const { penumbraStart, penumbraEnd } = EclipsePathUtil.toPath(eclipse.peak);
        if (penumbraStart === undefined || penumbraEnd === undefined || instant < penumbraStart || instant > penumbraEnd) {
            return [];
        }
        return PARTIAL_MAGNITUDES.flatMap(magnitude => (EclipsePathUtil.toFootprint(instant, magnitude)?.edges ?? []).map(edge => ({
            points: toPoints(edge),
            opacity: PENUMBRA_OPACITY + magnitude * PENUMBRA_OPACITY_PER_MAGNITUDE,
        })));
    }, [solar, eclipse.peak, instant, toPoints]);

    // the label's anchor on the center line as drawn (the track keys follow reaches beyond it), at the given percentage of its length
    const centerTrack = useMemo(() => solar ? EclipsePathUtil.toCenterTrack(eclipse.id, '', eclipse.peak) : undefined, [solar, eclipse.id, eclipse.peak]);
    const anchor = useMemo(() => {
        if (!centerTrack || centerTrack.coordinates.length < 2) {
            return undefined;
        }
        const { lon, lat } = FlightUtil.sample(centerTrack, FlightUtil.instantAtDistance(centerTrack, labelPosition / 100));
        const sphereCapGeo = GeoUtil.toSphereCapGeo(degS, GroundLabelUtil.toOffH(lon, lat, rasterData, reliefHeight));
        return {
            position: GeoUtil.degToSphereCapPos(lon - 180, lat, sphereCapGeo),
            up: GeoUtil.degToSphereCapNrm(lon - 180, lat, sphereCapGeo).normalize(),
        };
    }, [centerTrack, labelPosition, degS, rasterData, reliefHeight]);

    return (
        <group frustumCulled={false} visible={eclipse.visible}>
            {lines.center.map((points, index) => (
                <Line key={`center-${index}`} points={points} color={color} opacity={toOpacity(solar ? CENTER_OPACITY : LUNAR_OPACITY)} transparent={true} lineWidth={toWidth(solar ? CENTER_WIDTH : LUNAR_WIDTH)} {...dash} renderOrder={LINE_RENDER_ORDER} {...stencil} />
            ))}
            {lines.limits.map((points, index) => (
                <Line key={`limit-${index}`} points={points} color={color} opacity={toOpacity(LIMIT_OPACITY)} transparent={true} lineWidth={toWidth(LIMIT_WIDTH)} {...dash} renderOrder={LINE_RENDER_ORDER} {...stencil} />
            ))}
            {shadow.map((points, index) => (
                <Line key={`shadow-${index}`} points={points} color={color} opacity={toOpacity(SHADOW_OPACITY)} transparent={true} lineWidth={toWidth(SHADOW_WIDTH)} renderOrder={LINE_RENDER_ORDER} {...stencil} />
            ))}
            {penumbra.map(({ points, opacity }, index) => (
                <Line key={`penumbra-${index}`} points={points} color={color} opacity={toOpacity(opacity)} transparent={true} lineWidth={toWidth(PENUMBRA_WIDTH)} renderOrder={LINE_RENDER_ORDER} {...stencil} />
            ))}
            {anchor ? (
                <LeaderLabelComponent
                    anchor={anchor.position}
                    up={anchor.up}
                    text={EclipseUtil.toTitle(eclipse)}
                    textSymbol={labelSymbols.text}
                    leaderSymbol={labelSymbols.leader}
                    visible={eclipse.visible && labelShown}
                    length={labelLength}
                    onSelect={onSelect}
                />
            ) : null}
        </group>
    );

}

export default EclipsePathComponent;

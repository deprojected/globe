import { TTextFont } from "../../utils/FontUtil";
import { IWindStyle } from "../../utils/WindUtil";
import { IAreaLabelSymbol } from "./IGeoJsonLayer";
import { ILabelSymbols } from "./ILabelSymbol";
import { IRouteSymbol } from "./IRouteSymbol";

/**
 * how the labels of a kind look and where they sit: their symbols and the length of their leader lines
 */
export interface ILabelLook {
    symbols: ILabelSymbols;
    /**
     * length of the leader lines in output pixels, seen from the side (they point away from the surface)
     */
    length: number;
}

/**
 * how all flights, all great circles, all triangles or all eclipses look: the line (in one color for all), and their labels
 */
export interface IRouteLook {
    route: IRouteSymbol;
    label: ILabelLook;
    /**
     * the labels shown (with their items, a hidden item hides its labels)
     */
    labelShown: boolean;
}

export interface IEclipseLook extends IRouteLook {
    /**
     * where the leader line of a solar eclipse's label attaches, in percent of the center line's length (lunar eclipses have no label)
     */
    position: number;
}

export interface ITriangleLook extends IRouteLook {
    /**
     * the rest of the great circles the sides lie on shown too, as thin lines
     */
    restShown: boolean;
    /**
     * the angles at the corners, each with an arc, and the excess in the middle shown
     */
    angleShown: boolean;
    /**
     * font size of these numbers in output pixels, otherwise they look like the labels
     */
    angleSize: number;
    /**
     * 0..1, 0 for no fill (see TriangleFillUtil)
     */
    fillOpacity: number;
    /**
     * undefined for the color of the sides
     */
    fillColor?: number;
}

/**
 * how all geodetic buffers look: the line of the rings, the label with the name at the feature, the radii along the rings and the fill
 */
export interface IBufferLook extends IRouteLook {
    /**
     * the radii on the ground, each in a gap of its ring (see BufferLabelUtil), the letters no larger than size, smaller on small rings
     */
    radiusText: IAreaLabelSymbol;
    /**
     * the feature the buffer was made from drawn too, without a text: a point as a dot, a line, the outline of a polygon
     */
    featureShown: boolean;
    /**
     * its line, a dot in the same color, six times as wide
     */
    featureLine: IRouteSymbol;
    /**
     * 0..1, 0 for no fill (see BufferFillUtil)
     */
    fillOpacity: number;
    /**
     * undefined for the color of the rings
     */
    fillColor?: number;
    /**
     * the fill of a buffer with several rings fainter from ring to ring outwards, a polygon it was made from is a step between the rings inside and outside of it, where the feature is shown
     */
    fillFade: boolean;
}

/**
 * how all sun paths look: the line of the arc, of sunrise and sunset and towards the sun, the label with the name at the place, the numbers and the fill
 */
export interface ISunPathLook extends IRouteLook {
    /**
     * the distance of the arc from the place, one of SunPathUtil.RADII_KM
     */
    km: number;
    /**
     * the azimuths of sunrise, sunset and the sun, the altitudes of the sun and of its highest place shown
     */
    angleShown: boolean;
    /**
     * the times of these (utc) and the length of the day shown
     */
    timeShown: boolean;
    /**
     * font size of these numbers in output pixels, otherwise they look like the labels
     */
    numberSize: number;
    /**
     * 0..1, of the plane of the horizon between sunrise and sunset, 0 for no fill
     */
    fillOpacity: number;
    /**
     * undefined for the color of the lines
     */
    fillColor?: number;
}

/**
 * how a level of the wind looks, and whether it is shown (wherever the wind was fetched for the instant)
 */
export interface IWindLevelLook extends IWindStyle {
    shown: boolean;
}

/**
 * the layers of the cloud cover GFS gives (see CloudUtil)
 */
export type TCloudLayer = 'low' | 'middle' | 'high';

/**
 * whether a layer of the clouds is shown, how opaque its full cover is (0..1) and its color by day (the night side stays a faint dark grey)
 */
export interface ICloudLayerLook {
    shown: boolean;
    opacity: number;
    color: number;
}

/**
 * how something printed on the ground looks, the scale bar, the key of the tints, the compass rose or the hour dial (see GroundPrintUtil), and whether it is shown
 */
export interface IGroundPrintLook {
    shown: boolean;
    /**
     * its size on the ground, a length or a diameter, one of the kind's LENGTHS_KM
     */
    km: number;
    color: number;
    /**
     * 0..1
     */
    opacity: number;
    /**
     * the font of its texts, the serif if not set, the mountains and creatures have none
     */
    font?: TTextFont;
}

export interface ICompassRoseLook extends IGroundPrintLook {
    /**
     * 0..1, of the rhumb lines, 0 for none
     */
    lineOpacity: number;
    /**
     * how far the rhumb lines go from its middle, one of CompassRoseUtil.REACHES_KM, 0 (TO_LAND) for up to the next land
     */
    reachKm: number;
}

export interface IMountainLook extends IGroundPrintLook {
    /**
     * 0..1, how fast the smoke of the volcanoes moves from frame to frame of a key sequence, 0 for still smoke (see SmokeUtil)
     */
    motion: number;
}

export interface ICreatureLook extends IGroundPrintLook {
    /**
     * 0..1, how fast the waves around them move from frame to frame of a key sequence, 0 for still ones (see WaveUtil.toSeconds)
     */
    motion: number;
}

/**
 * how the items of the layers panel look, all items of a kind alike, part of a style (see StyleUtil)
 * the layers panel only decides which items are shown, the geojson layers keep their look with them (see IGeoJsonLayer), also part of a style
 *
 * @author deprojected
 * @since 17.12.2026
 */
export interface ISymbology {
    flight: IRouteLook;
    /**
     * the labels placed on the ground
     */
    label: ILabelLook;
    circle: IRouteLook;
    triangle: ITriangleLook;
    buffer: IBufferLook;
    sunPath: ISunPathLook;
    eclipse: IEclipseLook;
    /**
     * by level (hPa), what a level sets, the level's defaults for the rest (see WindUtil.toLevelLook)
     */
    wind: Record<string, Partial<IWindLevelLook>>;
    /**
     * the clouds, where they were fetched (see CloudUtil), shown whenever there is data for the instant
     */
    cloud: Record<TCloudLayer, ICloudLayerLook>;
    scaleBar: IGroundPrintLook;
    /**
     * the key of the tints, only drawn while there are any (ILayerSettings.tintsShown)
     */
    tintKey: IGroundPrintLook;
    compassRose: ICompassRoseLook;
    /**
     * the ring of 24 hours around the north pole
     */
    hourDial: IGroundPrintLook;
    /**
     * the mountains as small drawings, its km is about the width of one (see MountainUtil)
     */
    mountains: IMountainLook;
    /**
     * ships and sea creatures on the oceans (see CreatureUtil)
     */
    creatures: ICreatureLook;
}

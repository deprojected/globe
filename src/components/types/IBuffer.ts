import { Position } from "geojson";
import { TGeoJsonLayerGeometry } from "./IGeoJsonLayer";

/**
 * a geodetic buffer: everything within a distance of a feature picked on the globe, measured on the ground (on a sphere, like the great circles), one ring per distance
 * the rings follow from the source and the radii, they are not stored (see BufferUtil.toRing)
 * how buffers look is part of the style (see ISymbology)
 *
 * @author deprojected
 * @since 27.12.2026
 */
export interface IBuffer {
    id: string;
    /**
     * the name of the feature it was made from, can be changed
     */
    name: string;
    /**
     * a copy of the feature's geometry, so the buffer stays when its layer is removed or changes (the mgrs grid is rebuilt for every view)
     */
    source: TGeoJsonLayerGeometry;
    /**
     * the distances in km, ascending, each once, at least one, negative for rings inside of a polygon, this far from its border
     */
    radiiKm: number[];
    /**
     * where the first radius was clicked, the rings are labelled at their places next to it, so the labels line up; missing in buffers stored before the rings were labelled
     */
    labelAt?: Position;
    visible: boolean;
}

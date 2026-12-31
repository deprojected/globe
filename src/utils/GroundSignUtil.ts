import { GeoUtil } from "./GeoUtil";
import { GreatCircleUtil } from "./GreatCircleUtil";

export type TLonLatUv = [number, number, number, number];

/**
 * a drawing lying on the ground: its middle, its size in kilometers and its part of the texture, left, bottom, right and top, 0..1
 */
export interface IGroundSign {
    lon: number;
    lat: number;
    width: number;
    height: number;
    uv: [number, number, number, number];
}

/**
 * the mesh of signs (see GroundSignsComponent), its vertices with their place in the texture
 */
export interface IGroundSignMesh {
    places: TLonLatUv[];
    indices: number[];
}

/**
 * signs that move, each vertex with a number 0..1, the same all over a sign, so they do not all move alike (see WaveUtil.VERTEX_MAIN)
 */
export interface IMovingSignMesh extends IGroundSignMesh {
    phases: number[];
    /**
     * how far they go to the north and south, in degrees
     */
    bobDeg: number;
}

/**
 * signs of which some smoke (see SmokeUtil): where each vertex is in its drawing, from the middle of the crater to the east and down in pixels, x and y one after the other, and a number 0..1, the same all over a sign, so they do not all smoke alike, -1 for one without smoke
 */
export interface ISmokingSignMesh extends IGroundSignMesh {
    plumes: number[];
    plumePhases: number[];
}

/**
 * the place x kilometers to the east and y to the north of a sign's middle
 */
export type TToSignPlace = (sign: Pick<IGroundSign, 'lon' | 'lat'>, x: number, y: number) => [number, number];

/**
 * the vertices of a sign's mesh are at most this far apart
 */
const GRID_STEP_KM = 75;

const toDeg = (km: number) => km / GreatCircleUtil.EARTH_RADIUS_KM * GeoUtil.RAD_TO_GRAD;
const toNormalLon = (lon: number) => ((lon + 180) % 360 + 360) % 360 - 180;

/**
 * drawings lying on the ground in one mesh, all upright towards the north: the mountains (MountainUtil), the ships and creatures (CreatureUtil)
 *
 * @author deprojected
 * @since 30.12.2026
 */
export class GroundSignUtil {

    /**
     * along the parallel and the meridian, for small signs
     */
    static readonly toGridPlace: TToSignPlace = ({ lon, lat }, x, y) =>
        [toNormalLon(lon + toDeg(x) / Math.cos(lat * GeoUtil.GRAD_TO_RAD)), Math.max(-90, Math.min(90, lat + toDeg(y)))];

    /**
     * at its distance and direction from the middle, for large signs, which would get narrower towards the pole on the grid
     */
    static readonly toTruePlace: TToSignPlace = ({ lon, lat }, x, y) => {
        const distance = Math.hypot(x, y) / GreatCircleUtil.EARTH_RADIUS_KM;
        const bearing = Math.atan2(x, y);
        const phi = lat * GeoUtil.GRAD_TO_RAD;
        const sin = Math.sin(phi) * Math.cos(distance) + Math.cos(phi) * Math.sin(distance) * Math.cos(bearing);
        const dLon = Math.atan2(Math.sin(bearing) * Math.sin(distance) * Math.cos(phi), Math.cos(distance) - Math.sin(phi) * sin);
        return [toNormalLon(lon + dLon * GeoUtil.RAD_TO_GRAD), Math.asin(Math.max(-1, Math.min(1, sin))) * GeoUtil.RAD_TO_GRAD];
    };

    /**
     * how far a place is to the east and north of a sign's middle, in kilometers, the other way around
     */
    static toTrueOffset({ lon, lat }: Pick<IGroundSign, 'lon' | 'lat'>, place: { lon: number, lat: number }): [number, number] {
        const [phi, placePhi, dLon] = [lat, place.lat, place.lon - lon].map(deg => deg * GeoUtil.GRAD_TO_RAD);
        const east = Math.sin(dLon) * Math.cos(placePhi);
        const north = Math.cos(phi) * Math.sin(placePhi) - Math.sin(phi) * Math.cos(placePhi) * Math.cos(dLon);
        const up = Math.sin(phi) * Math.sin(placePhi) + Math.cos(phi) * Math.cos(placePhi) * Math.cos(dLon);
        const length = Math.hypot(east, north);
        const km = Math.atan2(length, up) * GreatCircleUtil.EARTH_RADIUS_KM;
        return length > 0 ? [east / length * km, north / length * km] : [0, 0];
    }

    /**
     * a grid per sign, in the order given: where two overlap, the one drawn first stays (see GroundSignsComponent)
     * owners: the index of the sign each vertex belongs to
     */
    static toMesh(signs: IGroundSign[], toPlace: TToSignPlace): IGroundSignMesh & { owners: number[] } {
        const places: TLonLatUv[] = [];
        const owners: number[] = [];
        const indices: number[] = [];
        signs.forEach((sign, owner) => {
            const { width, height, uv: [left, bottom, right, top] } = sign;
            const nx = Math.ceil(width / GRID_STEP_KM);
            const ny = Math.ceil(height / GRID_STEP_KM);
            const first = places.length;
            for (let j = 0; j <= ny; j++) {
                for (let i = 0; i <= nx; i++) {
                    const [lon, lat] = toPlace(sign, (i / nx - 0.5) * width, (j / ny - 0.5) * height);
                    places.push([lon, lat, left + (right - left) * i / nx, bottom + (top - bottom) * j / ny]);
                    owners.push(owner);
                    if (i < nx && j < ny) {
                        const index = first + j * (nx + 1) + i;
                        const above = index + nx + 1;
                        indices.push(index, index + 1, above + 1, index, above + 1, above);
                    }
                }
            }
        });
        return { places, indices, owners };
    }

}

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
     * at its distance and direction from the middle, for signs at a pole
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
     * along the parallel at each height, true in width there, for large signs: their lines from west to east follow the parallels
     */
    static readonly toParallelPlace: TToSignPlace = ({ lon, lat }, x, y) => {
        const rowLat = lat + toDeg(y);
        return [toNormalLon(lon + toDeg(x) / Math.cos(rowLat * GeoUtil.GRAD_TO_RAD)), rowLat];
    };

    /**
     * a grid per sign, in the order given: where two overlap, the one drawn first stays (see GroundSignsComponent)
     */
    static toMesh(signs: IGroundSign[], toPlace: TToSignPlace): IGroundSignMesh {
        const places: TLonLatUv[] = [];
        const indices: number[] = [];
        signs.forEach(sign => {
            const { width, height, uv: [left, bottom, right, top] } = sign;
            const nx = Math.ceil(width / GRID_STEP_KM);
            const ny = Math.ceil(height / GRID_STEP_KM);
            const first = places.length;
            for (let j = 0; j <= ny; j++) {
                for (let i = 0; i <= nx; i++) {
                    const [lon, lat] = toPlace(sign, (i / nx - 0.5) * width, (j / ny - 0.5) * height);
                    places.push([lon, lat, left + (right - left) * i / nx, bottom + (top - bottom) * j / ny]);
                    if (i < nx && j < ny) {
                        const index = first + j * (nx + 1) + i;
                        const above = index + nx + 1;
                        indices.push(index, index + 1, above + 1, index, above + 1, above);
                    }
                }
            }
        });
        return { places, indices };
    }

}

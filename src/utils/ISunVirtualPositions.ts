import { Vector3 } from "three";

export interface ISunVirtualPositions {
    surface: Vector3;
    virtual: Vector3;
    altiDeg: number;
    azimDeg: number;
    normalLat: Vector3;
    normalLon: Vector3;
}
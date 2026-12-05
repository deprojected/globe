import { Vector3 } from "three";

export interface ITerminatorPoints {
    orientation: 'north' | 'south';
    points: Vector3[];
}
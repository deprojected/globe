export interface ISunProps {
  instant: number;
  degS: number;
  /**
   * any value that changes when shadow casting objects are added or removed (i.e. the list of flights with their markers)
   * the shadow maps are otherwise only rendered when the sun moves
   */
  shadowCasters?: unknown;
}

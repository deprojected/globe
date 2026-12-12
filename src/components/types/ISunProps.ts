export interface ISunProps {
  instant: number;
  degS: number;
  /**
   * any value that changes when shadow casting objects are added or removed (i.e. the list of flights with their markers)
   * the shadow maps are otherwise only rendered when the sun moves
   */
  shadowCasters?: unknown;
  /**
   * whether the earth is shown rotating (see EclipticTiltUtil.toQuaternion), switching it turns the lights with the globe, so the shadow maps are rendered again
   */
  rotating?: boolean;
  /**
   * false to switch the sun's light (and its shadows) off, for day and night switched off (see ILayerSettings.dayNight), the sun is still shown
   */
  lit?: boolean;
}

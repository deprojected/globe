export interface IRasterData {
    width: number;
    height: number;
    /**
     * the samples as the browser decodes them (0..255), row by row, top row first
     * kept as bytes, 15 MB for the elevation, as numbers they took 8 times that; read through RasterUtil.getRasterValue, which scales them to 0..1
     */
    samples: Uint8Array;
}
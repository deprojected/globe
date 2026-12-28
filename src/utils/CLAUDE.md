# src/utils (and src/raster)

Logic without React, mostly `XxxUtil` classes of static methods, each with a `XxxUtil.test.ts` next to it where it computes something. Hooks are `useXxx.ts`. Put new logic here, not in components, so it can be tested in node.

## By topic

| Topic | Files |
| --- | --- |
| Geometry of the globe / flat disc | `GeoUtil` (sphere cap from `degS`, sun/moon via astronomy-engine; **places go through `toCapPosition` / `toCapNormal`** with the real longitude, `degToSphereCapPos` takes the mesh longitude = real + 180; unit vectors for angles and great circles through `toUnitVector` / `toLonLat`, z north), `SphereCapUtil`, `TerrainUtil`, `ReliefUtil`, `CameraHeightUtil`, `CenterViewUtil`, `EclipticTiltUtil` |
| Elevation | two images of the same data, 5400×2700:<br>• `elev_merge.jpg` (8-bit): [../raster/](../raster/) `RasterUtil`, `RasterLoader`, `IRasterData`, `useElevationRaster`. For anything placed on the displaced mesh, which is drawn from 8-bit values.<br>• `elev_merge.png` (16-bit): `ElevationUtil` loads and decodes it once for the globe (displacement, relief) and the readout, and converts samples to meters, and the relief (`reliefHeight`, stored 0..1) to the exaggeration the slider shows (15.5× at 1). The scale is linear, fitted on flat lakes, ice plateaus and abyssal plains (RMS 30 m). Peaks can't calibrate it: 7 km pixels average summits down. `PngUtil` does the 16-bit decode. |
| Shaders (uniform factories) | `TwilightShaderUtil`, `AtmosphereShaderUtil`, `BaseStyleShaderUtil` (wash), `GlossUtil`, `TriangleFillUtil`, `BufferFillUtil` (sharp fills of the buffers: the shader cuts distance maps of `BufferUtil.toFillMap` off at the radius, patched in after `TriangleFillUtil`, whose `toTrianglePlace` it calls), `GroundFillUtil` (polygon fills drawn to a canvas) |
| Sun, moon, eclipses | `GeoUtil`, `MoonPhaseUtil`, `EclipseUtil`, `EclipsePathUtil` (WGS84) |
| Weather | `WindUtil` (wind index, levels, looks, `useWindLevels`), `CloudUtil` (`useCloudIndex`), `useWindPair` (images around the instant), `useMoveWind` (moves clouds/storms with a level's wind) |
| GeoJSON layers | `GeoJsonLayerUtil` (load/save, the built-in layers and their files, 2 MB upload limit `MAX_FILE_BYTES`), `GeoJsonLayerGeometryUtil` (a border two polygons share is drawn once, by the first polygon), `GraticuleUtil`, `LatitudeCircleUtil` (tropics and polar circles of the date, the built-in "circles"), `LineGapUtil` (gaps in lines under names on them), `GroundNameUtil` / `GroundNameTextUtil` / `useGroundNames` / `AreaLabelUtil` (names on the ground) |
| Flights | `KmlUtil` (FlightAware gx:Track), `FlightUtil` (position at instant, keyframes along a route), `FlightStorageUtil` |
| User content | `GroundLabelUtil`, `GreatCircleUtil`, `TriangleUtil` + `TriangleStripUtil` (spherical triangles, strips, the radius of the earth), `BufferUtil` (geodetic buffers: the exact outline at a distance from any feature, on the sphere; edges are measured as drawn, straight in lon/lat; joins the pieces of a river; negative radii are rings inside of a polygon, measured to its real border without the edges where a dataset cut it), `BufferLabelUtil` (the radii along the rings, placed by `useGroundNames` before the names of the layers, the place of the name), `DrawingUtil` + `useDrawnLayers` (points, lines and polygons drawn on the globe: the elements hold shapes and group names; each group (name + kind) is a GeoJSON layer with `drawn: true`, which holds only the look, its features are written from the elements. Great circle edges are split into short steps there, so everything downstream sees straight lon/lat edges) |
| Grids | `MgrsUtil`, `MgrsViewUtil` (the built-in "mgrs" layer, rebuilt for the view) |
| Look / style | `StyleUtil` (styles: look + what's shown, built-ins, saved styles), `SymbologyUtil` / `ISymbology`, `SymbolUtil`, `RouteSymbolUtil`, `LabelSymbolUtil`, `LineShapeUtil`, `LineStencilUtil`, `PointTextureUtil` (the dot of points), `DayNightColorUtil`, `HudStyle`, `ThemeUtil`, `FontUtil` |
| Capture | `CaptureFrameUtil` (the sizes to choose from, `SIZES`, and the frame: full height of a wide view, a band across a narrow one; everything is measured by the frame's **shorter side**: the field of view set spans it, the camera's is widened for that, labels and frame info are laid out in units of 1/800 of it, `toFrameShare` / `toLayout`), `useCaptureSize` (the size chosen, a context, also inside the canvas; `ScreenshotUtil.setSize` for the captures; where the screen has fewer pixels than the output, the canvas holds the frame's part of the view alone at the output's pixels, `ScreenshotUtil.enterCapture`, for a sequence until `endSequence`, as a new canvas size per frame is slow), `KeyframeUtil` (interpolation), `IKeyframe`, `KeyframeStorageUtil`, `PathUtil`, `ScreenshotUtil` (MP4 via mediabunny, software encoder first: hardware H.264 had damaged blocks; PNG sequence), `FrameInfoUtil`, `SceneWorkUtil` (wait for scene work before a frame) |
| Interaction | `ReadoutUtil` (values by the pointer: elevation from a terrain tile, otherwise "≈" from `ElevationUtil`; solar time from the sun's hour angle; twilight phase), `TerrainTileUtil` (AWS terrain tiles in terrarium format at zoom 12, fetched one at a time after the pointer rests on a place, cache of 64 tiles that drops the oldest. **The sea is exactly 0 m from zoom 11 on**; depths are only in the zoom ≤ 10 tiles (ETOPO1), so a sea sample at zoom 12 falls back to zoom 10), `LabelPickUtil` (geo to screen), `SceneSelectUtil`, `GroupEyeUtil`, `usePanelState`, `usePicking` (placing labels, great circles, triangle corners, buffers by clicks, with the hover text and the rubberband), `RubberbandUtil` (the lines from the places picked so far to the mouse, the outline of a buffer through it), `useMgrsView` (the mgrs grid for the view, once the camera rests) |
| Import | `FileImportUtil` (what a dropped file is: by extension, a `.json` by its content; reads `.kmz`; `importAll` sorts a set of files by where they go), `ZipUtil` (zip reader on `DecompressionStream`, no library), `ZipTestUtil` (zips built for tests, not a test file so importing it doesn't run tests twice) |
| Infrastructure | `AssetUtil.url` (always for `public/` files), `DeviceUtil` (touch devices take smaller wind trails and shadow maps, to save memory), `StorageUtil`, `ViewStorageUtil`, `UiStorageUtil` (layer settings, title/subtitle, the state after a reload), `useStoredList` (a content list with its `stored` flag), `useStoredText`, `NotificationUtil`, `LoadProgressUtil`, `JsonLoader`, `ObjectUtil`, `SatelliteUtil` |

## Storage

- Keys are `globe.<name>.v1`:
  - settings: `layers`, `symbology`, `windRanges`, `view`, `styles`, `style`
  - content: `flights`, `geojsonLayers`, `groundLabels`, `greatCircles`, `triangles`, `buffers`, `drawings`, `eclipses`, `keyframes`
  - texts and flags: `title`, `subtitle`, `welcome`, `renderNotice`, `renderOutput`, `captureSize`
  - Add new keys to this list.
- Every loader validates and sanitizes what it reads, and returns `undefined` or defaults for unusable entries.
- When a stored shape changes, keep old data loading. Fill new fields with defaults or treat them as unset, as styles do with `storms`. Don't bump the version unless old data truly can't be read.
- Add a test for the migration when it's not trivial.

## Tests

- Vitest in node, globals (`describe`, `it`, `expect`) without importing them from `vitest`.
- Code that draws to a canvas takes a minimal context interface, so it's testable without a browser (see `GroundFillUtil`).
- Run `npm test`. `npm run test:watch` while working.

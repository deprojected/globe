# src/components

React components: the 3D scene (inside `<Canvas>`) and the panel UI (MUI, outside it). Interfaces live in [types/](types/), one `IXxx.ts` per thing.

## Scene: SceneComponent's tree

[SceneComponent.tsx](SceneComponent.tsx) owns the `<Canvas>`. Most children wait for `globeComplete` (the globe's images are loaded).

| Component | Draws |
| --- | --- |
| `GlobeComponent` | land mesh with relief displacement, water, day/night + twilight + eclipse shading in shaders, atmosphere, gloss, wash, tints, waterlines, ground fills of GeoJSON polygons, triangles and buffers (all as uniforms on one material) |
| `SunCompoment` (sic) / `MoonComponent` | sun light + sprite, moon + its track |
| `TerminatorComponent` | day/night line with the twilight ends |
| `WindComponent` | GPU particle trails per wind level (one instance per level, keyed by level) |
| `StormComponent` / `CloudComponent` | radar reflectivity as a stack of shells (12, 3 on touch devices; height derived from the dBZ, starting above the ground) / three cloud layers, low and middle as stacks (4 / 3 / 1 shells, single ones on touch devices; `CloudUtil.toSublayers`), both read the terrain through `useGroundTexture`, moved by the wind between steps |
| `GeoJsonLayerComponent` + `GroundNameComponent` | built-in layers (`TBuiltInLayer`: countries, cities, oceans, rivers, contours + depths (downloaded once shown, `onDemand`), dateline, graticule, circles = tropics and polar circles, mgrs = grid rebuilt for the view) and uploaded layers; names on the ground |
| `KmlComponent`, `FlightMarkerComponent`, `FlightLabelComponent` | flight route, the moving dart, its label (number + ground speed) |
| `GroundLabelComponent`, `GreatCircleComponent`, `TriangleComponent` (+ `TriangleArcComponent`), `BufferComponent` (the feature itself, outlines, with gaps for the radii, which a `GroundNameComponent` of its own draws; on the water like great circles, not a GeoJSON layer, whose lines go to the seafloor), `EclipsePathComponent` | user content placed on the ground |
| `SunPathComponent` | the sun's course over a place on the solar day there: an arc on a dome around it, straight lines along the horizon to rise and set with a fill between, lifted only where the ground is higher, a straight line to the sun, all of it fainter at night (`SunPathUtil`; the day is only worked out again when it changes) |
| `GroundPrintComponent` | what is printed on the ground, the scale bar and the key of the tints (`kind`): one texture on a grid with rows along parallels (the place is content, `scaleBar` / `tintKey`; size, look and visibility `symbology.scaleBar` / `.tintKey`; the key only while the tints are shown, `toTintStrength(layers)` > 0; the tints and their key are set on the page "tints") |
| `CompassRoseComponent` | the compass rose, a `GroundPrintComponent` too, with its rhumb lines over the sea (`compassRose`, `symbology.compassRose`; stencil `RHUMB_REF`) |
| `HourDialComponent` | the ring of 24 hours around the north pole, a `GroundPrintComponent` whose texture is turned with the sun (`rotation`), the mesh stays (`symbology.hourDial`, nothing in content) |
| `MountainComponent`, `CreatureComponent` | the mountains and volcanoes as small drawings, the southern signs first (`symbology.mountains`, `MOUNTAIN_REF`), the smoke moved with `frame`; ships and sea creatures on the oceans, not where a print lies (where each is and its size is content, `creatures`, the look `symbology.creatures`; `RHUMB_REF`, so the rhumb lines pass behind them), with a second mesh for the waves, drawn after them, so the stencil leaves the waves out where a drawing is, and moved with `frame`. Both through `GroundSignsComponent`: one mesh without the depth test, a drawing keeps its pixels in the stencil |
| `RubberbandComponent` | the dashed lines to the mouse while a great circle, a triangle or a buffer is placed, and a line or polygon while it is drawn |
| `AxisComponent`, `ViewLightComponent`, `ControlsComponent` | axis + ecliptic, the light when day/night is off, orbit controls (no DOM) |
| `SphereCapComponent`, `SphereWallComponent` | shared geometry pieces: the cap grid (globe, wind, storms, clouds), the wall at the flat disc's rim (globe) |
| `Object3DComponent` | not imported anywhere at the moment |
| `SunVirtualComponent` | debug aid, not rendered. Keep it |
| `StarlinkComponent` | not rendered at the moment (commented out in the scene) |

Shared look of labels and leaders: `LeaderLabelComponent`, `LabelSymbolComponent`, `SymbolComponent`, `RouteSymbolComponent`.

### Rules in the scene

- **Uniforms are `useState(() => …createUniforms())`, never `useMemo`.** Update their `.value` in place; don't replace the object. Hot module replacement breaks memos (see the root [CLAUDE.md](../../CLAUDE.md)).
- **Render order of transparent things matters:**
  - The land is drawn first (1) and the water glint second (2).
  - Lines and labels come after them. Look up the `renderOrder` comments in the component you're next to before picking a number.
  - Sun and moon sprites come after the gloss coat, without depth write.
- **Wide transparent lines (`Line2`) need a stencil ref** from `LineStencilUtil`, or overlapping segment ends darken.
- **Altitudes in meters** (flights from the KML, wind, storms and clouds) go through `FlightUtil.toAltitudeH` / `WindUtil.toOffHAt`. That's the terrain's scale (`ElevationUtil.METERS_PER_VALUE`), with a flatter route scale as the lower limit while the relief is low. Anything that takes `reliefHeight` for this must also get it in keys generated along flights (`IFlightKeyframeOptions.reliefHeight`).
- **Heights:** put things on the terrain via `offH` plus `reliefHeight` (helpers in `GeoUtil`, `TerrainUtil`, `GeoJsonLayerGeometryUtil`). Each component documents its offset relative to the others. Keep that ordering (storms under the wind under routes, names under layer lines).
- **Async scene work** goes inside `SceneWorkUtil.begin()`, so a rendered frame waits for it (`UserInterfaceComponent` calls `whenIdle` before each capture). At the moment only `GeoJsonLayerComponent` uses it, for building lines on the terrain. New async work that changes what a frame shows should use it too.
- **Clickable elements** get `onSelect={selectOf(kind, id)}`. The kinds are in `SceneSelectUtil`, and a click opens the Content tab. Drawn elements, ships and creatures have no handlers, a click that hits nothing else looks for them (`onClickMissed`, `useDrawingSelect`).
- **Buffers written in place** (as in `SphereCapComponent`) belong in a `useLayoutEffect` with an `invalidate()`. The canvas draws on demand, and a `useEffect` can run after the frame: a mesh just mounted is then drawn empty and stays invisible until something else asks for a frame.
- **`camera.fov` isn't the field of view set** (`layers.fov`): that one spans the capture frame's shorter side, so on a view narrower than the frame (a band) and around an upright frame the camera's is wider (`CaptureFrameUtil.toCameraFov`). Sizes given in layout units (labels, axis letters, the moon) are of the frame's shorter side: multiply the view's height by `CaptureFrameUtil.toFrameShare(camera.aspect, useCaptureSize())`.
- **Expensive rebuilds:** a `degS` change rebuilds geometry, and so does a `reliefHeight` change. Per-frame work belongs in `useFrame` with refs, not state.

## Panel UI

- [UserInterfaceComponent.tsx](UserInterfaceComponent.tsx):
  - Root of the app's state: layers, content lists, symbology, style state, picking (labels, great circles, triangle corners, buffers, sun paths), keyframe rendering.
  - Each list comes from `useStoredList` with a `xxxStored` flag (whether it's written to storage).
  - Picking (`usePicking`), drawing (`useDrawing`), moving the places of a drawn element (`useDrawingEdit`; only one of these and the picking of `useTools` is active), the mgrs grid for the view (`useMgrsView`) and what the component stores itself (`UiStorageUtil`) live in src/utils/; the keyframe render loop stays in the component.
  - Requests to the panel are `{ id, count }` objects (`selectRequest`, `followRequest`, `layerRequest`), so the same request can fire twice.
- [PanelComponent.tsx](PanelComponent.tsx): the rail and the tab header. Tabs are in `usePanelState`. Below 640px (`ThemeUtil.PHONE_QUERY`) it's a bottom sheet (peek / half / full by tapping).
- Tabs:
  - **View:** `ViewPanelComponent` (instant, curvature, azimuth/elevation, field of view (`layers.fov`, applied to the camera in `ControlsComponent`, which moves the camera so the globe keeps its size, `CenterViewUtil.toViewAtFov`; not in styles; in keys, which set it with `setView({ fov })` so the camera isn't moved for it), motion, readout, title/subtitle).
  - **Style:** `StylePanelComponent`, `StyleItemsComponent` (the list with eyes in sections that fold: content, cartography, weather, geodata), `GeoJsonLayerStyleComponent` (page of one layer), `StyleSectionComponent` (style row pinned at the bottom).
  - **Content:** `FeaturePanelComponent` (drop area for `.kml`/`.geojson`, flights, labels, circles, triangles, buffers, sun paths, eclipses, scale bar, key of the tints, compass rose), `CreaturesComponent` (its section to move, resize and hide the ships and creatures), `DrawingsComponent` (its section for drawn points, lines and polygons by group), `SnapSettingsComponent` (the "snap to" chips, for everything placed).
  - **Tools:** `ToolsComponent` (intersect, union, difference of two polygons picked on the globe, `useTools`; the result is a drawing).
  - **Capture:** `KeyframePanelComponent` (keys from the view or along a path, frames between keys, MP4/PNG render).
  - **Help:** `HelpComponent`. Shown on first start. Update it when usage changes.
- Building blocks: [PaneUi.tsx](PaneUi.tsx) (fields 44px, rows 48px), [panelStyles.ts](panelStyles.ts), [PanelIcons.tsx](PanelIcons.tsx). Use these rather than raw MUI for new controls. A text with names to choose from is `DraftField` with `options` (in `DrawingsComponent`), not a native `<datalist>`: that one only offers what matches the text already in the field.
- **Files dropped on the window:** `DropOverlayComponent` (the "drop to add" card; it swallows every drop so the browser never opens a file) → `UserInterfaceComponent.importFiles`. That function sorts the files with `FileImportUtil.importAll` and adds flights and geodata itself. Keyframes and styles go to `KeyframePanelComponent` / `StyleSectionComponent` as counted `importRequest`s. "browse" in Content takes the same path (`onFiles`).
- **Readout:** `ReadoutComponent` is a tooltip by the pointer that shows `ReadoutUtil` values for the ground under it. After the pointer rests 150 ms on a place, it fetches that place's AWS terrain tile and updates the elevation to the meter. Until then the value comes from the 16-bit image, marked "≈". Its switch is `layers.readout`, in View, not part of a style. It's off during picking and rendering and isn't shown on phones.
- Overlays: `HudComponent` (frame info, also drawn into captured frames through `FrameInfoUtil`), `CaptureFrameComponent`, `SnapMarkerComponent` (what a click snaps to), `LoadingComponent`, `NotificationComponent` (messages through `NotificationUtil`), `SceneErrorBoundary`.

## Adding something new

- **New content kind** (like triangles were):
  1. an `IXxx` type in `types/`
  2. an `XxxUtil` with load/save/sanitize plus tests
  3. state plus a `Stored` flag in `UserInterfaceComponent` (`useStoredList`)
  4. a scene component with a stencil ref and `onSelect`
  5. a section in `FeaturePanelComponent`
  6. a look in `ISymbology`/`SymbologyUtil`
  7. a row in `StyleItemsComponent`
  8. visibility in `StyleUtil`
  9. help text
- Then update the tables above.

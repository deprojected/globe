# globe-r3f

Interactive 3D globe (React 19, React Three Fiber 9, three.js, MUI 7, Vite, Vitest). Live at https://deprojected.github.io/globe/, deployed from `main` by [.github/workflows/deploy.yml](.github/workflows/deploy.yml) (runs `npm test`, fetches the weather, `npm run build`), on every push and 4 times a day for the weather.
The [README](README.md) has the user-facing feature list.

More detail per folder, loaded when working there:
- [src/components/CLAUDE.md](src/components/CLAUDE.md): scene tree, panel UI, r3f rules
- [src/utils/CLAUDE.md](src/utils/CLAUDE.md): the util classes by topic, storage, tests
- [scripts/CLAUDE.md](scripts/CLAUDE.md): fetching wind, storms, clouds, starlink

## Commands

| Command | What |
| --- | --- |
| `npm start` | dev server on http://localhost:3000 (base `/`) |
| `npm run build` | `tsc --noEmit` + `eslint . --quiet` + vite build into `build/` (base `/globe/`) |
| `npm test` | vitest once (tests in `src/**/*.test.ts`, node environment) |
| `npm run typecheck` / `npm run lint` | separately |
| `npm run fetch:weather -- <from> <to>` | wind (all levels) + storms + clouds from NOAA GFS, see [scripts/CLAUDE.md](scripts/CLAUDE.md) |

Before you call a change done, run `npm test` and `npm run build`. CI runs both.

## Architecture in one screen

```
index.tsx → App.tsx → UserInterfaceComponent   (owns nearly all app state, ~800 lines; picking, the mgrs grid and the stored lists are hooks in src/utils/)
                       ├─ SceneComponent        (<Canvas>, everything 3D, see src/components/CLAUDE.md)
                       ├─ PanelComponent        (one panel: icon rail View / Style / Content / Tools / Capture / Help; bottom sheet on phones < 640px)
                       ├─ HudComponent, CaptureFrameComponent, LoadingComponent, NotificationComponent
```

- **State flows down:** `UserInterfaceComponent` holds the layers (`ILayerSettings`), the content (flights, GeoJSON layers, ground labels, great circles, triangles, buffers, sun paths, drawings, eclipses) and the symbology (`ISymbology`), and passes them as props to `SceneComponent` and the panels. There's no global store.
- **Time and curvature are the two scene inputs** that almost every 3D component takes:
  - `instant`: ms since epoch, drives sun, moon, terminator, wind and flight positions.
  - `degS`: curvature, the angular extent of the sphere cap. 180 is the full globe and values towards 0 give the flat disc. Geometry goes through `GeoUtil.toSphereCapGeo(degS, offH)`. A change of `degS` rebuilds geometry, so it's committed on change, not per keystroke.
- **Height above ground:** objects use `offH` plus the relief (`reliefHeight`) so they stay above the displaced terrain. Use the helpers in `GeoUtil`/`TerrainUtil`; don't add your own.
- **Styles:** a style (`StyleUtil`) holds both the look of all content and what's shown. Five are built in (satellite, atlas, physical, vintage, slate). Stored styles from older versions must keep loading; see the sanitize functions.
- **Persistence:** everything lives in `localStorage` under keys `globe.<name>.v1` (`StorageUtil.clearAll` removes all of them). Loaders sanitize what they read. Never assume stored data has the current shape.
- **Assets:** always reference files in `public/` through `AssetUtil.url(path)`. It adds the `/globe/` base path on Pages.
- **Outside requests:** the readout's AWS terrain tiles (`TerrainTileUtil`) are the only data fetched from a third party at runtime. Everything else is served from `public/`. Keep it that way unless asked, and credit any new source in the help and the README.
- **Data not in the repo:** `public/wind/`, `public/clouds/` (fetched locally, gitignored; on the live site the last 14 days, fetched by the deploy workflow 4 times a day into the Actions cache), `public/kml/` flight tracks, any `bak/` folder. The app must work when they're missing.

## Traps that cost time before

- **Shader uniforms are `useState(() => create())`, never `useMemo`.** The compiled material keeps the first uniform objects. During hot module replacement (when the dev server swaps code into an open page) a memo is created anew and the globe stops following changes (day/night, atmosphere, wash, fills froze). See [GlobeComponent.tsx](src/components/GlobeComponent.tsx).
- **Load the elevation raster once and share it** through `useElevationRaster`. `RasterUtil` keeps the load as a promise per URL, so everyone who asks while it loads shares it. Loading it per label froze the page for most of a minute.
- **Frame capture waits for scene work:** async work in the scene that changes what a frame shows (for example building lines on the terrain) must be wrapped in `SceneWorkUtil.begin()` / its done callback. Otherwise rendered video frames are taken before the scene is ready.
- **Line stencils:** each line kind gets its stencil ref from `LineStencilUtil` (`flightRef`, `circleRef`, …). Reuse that scheme for new line kinds.
- **The React Compiler lint rules are warnings on purpose.** r3f code reads and writes refs and three.js objects during render. Don't "fix" those warnings by restructuring working code.
- **Memory on tablets:** the page takes about 1 GB, mostly textures, and the browser ends it ("Aw, Snap") when the device runs out. Give large textures and render targets a smaller size on touch devices (`DeviceUtil.toTextureSize`), and keep rasters in typed arrays, never `number[]`.
- **Vitest globals:** tests use the global `describe/it/expect` and do not import them from `vitest`. A second copy of the runner made tests fail at random.
- **Elevation in meters** comes from the 16-bit PNG through `ElevationUtil.toMeters`: sea level is sample 36340 and there are 4.549 samples per meter, linear from −7990 m to +6420 m. Value 1.0 is *not* Mount Everest: 7 km pixels average the peaks down. `WindUtil.TERRAIN_TOP_M` (about 6380 m) is computed from this scale, so the wind, storm and cloud shells sit at their real altitude relative to the drawn terrain.
- `tsconfig` has `strict: false`. `any` is allowed where three.js or GeoJSON types get in the way (lint warns).
- Keep `SunVirtualComponent` and its commented-out use in `SceneComponent` (a deliberate debug aid).

## Conventions

- **Files:** `XxxComponent.tsx` (default export React component), `XxxUtil.ts` (a class of static methods, test next to it as `XxxUtil.test.ts`), `useXxx.ts` hooks in `src/utils/`, interfaces `IXxx.ts` in `src/components/types/` (types prefixed `T`).
- **Comments:** lowercase prose that explains the why. JSDoc headers on classes carry `@author deprojected` and `@since dd.mm.yyyy`.
- **Indentation:** 4 spaces in most files (`UserInterfaceComponent` uses 2). Follow the file you're in.
- **Commits:**
  - Work directly on `main`; there are no feature branches. Use the GitHub account `deprojected` only.
  - Messages are one long descriptive sentence, or a few, about what changed for the user and why, with no `feat:` prefixes. See `git log`.
- **UI:** MUI, shared pieces in [PaneUi.tsx](src/components/PaneUi.tsx) and [panelStyles.ts](src/components/panelStyles.ts), theme in `ThemeUtil` (including `PHONE_QUERY`). Rows are 44–48px.
- **Help:** when a feature changes how the app is used, update [HelpComponent.tsx](src/components/HelpComponent.tsx) too.

## Keeping these CLAUDE.md files current

These files are the map for new sessions, so treat them as part of the code:
- When you add, move, rename or remove a component, util, script, storage key, npm script or data folder, update the matching CLAUDE.md in the same commit.
- When a bug's cause was non-obvious and could happen again, add it to "Traps" (root, or the folder file if local to it).
- Keep each file short: list where things are and why, not what the code already says line by line. Delete entries that are no longer true.
- At the end of a task that changed structure, check the CLAUDE.md files against the change before committing.

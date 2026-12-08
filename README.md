# globe-r3f

An interactive 3D globe built with [React Three Fiber](https://r3f.docs.pmnd.rs/) and [three.js](https://threejs.org/).
It renders the Earth with elevation, day/night shading and a sun terminator, and can overlay country borders, a graticule, flight tracks (KML) and Starlink satellites.
Keyframe animations of the view can be exported as MP4 videos, encoded in the browser, or as PNG sequences.

**Live:** https://deprojected.github.io/globe/

## Features

- Textured globe with elevation, specular water and night-side city lights
- Sun position and day/night terminator for any point in time (via `suncalc`)
- Toggleable layers: terminator, atmosphere (visibility is kept in local storage)
- KML overlays, e.g. flight tracks exported from FlightAware (via `@tmcw/togeojson`)
- GeoJSON layers: the built-in countries, cities and graticule (15° / 5° lines as a styleable attribute), and uploads (up to 2 MB) of points, lines and polygons, each with a single color or a color per distinct value of a field
- Starlink satellite positions and trails from CelesTrak orbital elements (via `satellite.js`)
- Keyframe panel to animate camera and time
- Export: single screenshots, MP4 videos encoded in the browser (WebCodecs, via `mediabunny`) and numbered PNG sequences

## Getting started

Requires [Node.js](https://nodejs.org/) 20 or newer.

```bash
npm install
npm start          # dev server on http://localhost:3000
```

## Deployment

Every push to `main` builds the app and publishes it to GitHub Pages through [.github/workflows/deploy.yml](.github/workflows/deploy.yml).
The build uses the base path `/globe/` (see [vite.config.mts](vite.config.mts)); files in `public/` are referenced through `AssetUtil.url`, so they resolve both locally and on Pages.

## Scripts

| Command                  | Description                                                        |
| ------------------------ | ------------------------------------------------------------------ |
| `npm start`              | Start the Vite dev server                                          |
| `npm run build`          | Type-check and build into `build/`                                 |
| `npm run preview`        | Serve the production build locally                                 |
| `npm run typecheck`      | Run the TypeScript compiler without emitting                       |
| `npm test`               | Run the unit tests once (Vitest)                                   |
| `npm run test:watch`     | Run the unit tests in watch mode                                   |
| `npm run fetch:starlink` | Download current Starlink orbital elements to `public/data/`       |

`fetch:starlink` skips the download if the local file is younger than 2 hours, as CelesTrak requests. Add `-- --force` to download anyway.

## Turning a PNG sequence into a video

MP4 export needs no extra software. For PNG sequences, the keyframes panel shows the matching ffmpeg command after a render, for example:

```bash
ffmpeg -framerate 30 -i globe_20261205-153000_%04d.png -c:v libx264 -pix_fmt yuv420p globe_20261205-153000.mp4
```

## Project structure

```
public/
  data/       Starlink orbital elements
  images/     Globe textures, country polygons (GeoJSON), background
  kml/        KML overlays, e.g. flight tracks (not included in the repo)
scripts/      Data download scripts
src/
  components/ Scene, globe, layers and UI components
  raster/     Raster (texture) loading and sampling
  utils/      Geo, sun, satellite, keyframe and screenshot helpers
```

## Data sources

- Earth imagery: [NASA Blue Marble](https://visibleearth.nasa.gov/collection/1484/blue-marble)
- Satellite orbital elements: [CelesTrak](https://celestrak.org/)
- Flight tracks (not included): [FlightAware](https://www.flightaware.com/)

Please check the terms of each source before redistributing its data.

## License

The source code is released under the [MIT License](LICENSE). Third-party data in `public/` is subject to the terms of its respective source.

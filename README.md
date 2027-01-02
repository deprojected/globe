# globe-r3f

An interactive 3D globe built with [React Three Fiber](https://r3f.docs.pmnd.rs/) and [three.js](https://threejs.org/).
It renders the Earth with elevation, day/night shading and a sun terminator, and can overlay country borders, a graticule, flight tracks (KML), labels, great circles, geodetic buffers, sun paths, eclipses, and points, lines and polygons drawn on the globe.
Keyframe animations of the view can be exported as MP4 videos, encoded in the browser, or as PNG sequences.

**Live:** https://deprojected.github.io/globe/

## Features

- Textured globe with elevation, specular water and night-side city lights
- Sun and moon positions for any point in time, day/night terminator with the ends of civil, nautical and astronomical twilight (via `astronomy-engine`)
- Sun paths: the course of the sun over any place on the day shown, with the directions and times of sunrise and sunset, and the direction the sun is seen in
- Moon phase graphic, with the earth's shadow during lunar eclipses
- Title, time and moon in screenshots and videos with the instruments of the view, or in a cartouche, the framed title of an old map, as in the style "vintage"
- Solar eclipses with their path, the moon's shadow and lines of equal magnitude, lunar eclipses with the track of the place below the moon
- Toggleable layers: terminator, atmosphere (visibility is kept in local storage)
- KML overlays (.kml or .kmz), e.g. flight tracks exported from FlightAware (via `@tmcw/togeojson`)
- Files dropped anywhere on the window go where they belong: flights and GeoJSON to the content, keyframes to the capture tab, styles to the style row
- GeoJSON layers: the built-in countries, cities, contours and depth lines with their numbers, date line, and graticule (15° / 5° lines as a styleable attribute), and uploads (up to 2 MB) of points, lines and polygons, each with a single color or a color per distinct value of a field
- Labels, great circles, triangles, sun paths and drawings snap to points, vertices, lines and their crossings
- Intersect, union and difference of two polygons, i.e. a buffer cut with a country
- Points, lines and polygons drawn on the globe, with edges along great circles or along the grid, whose places can be moved later, in named groups that are styled like GeoJSON layers and can be downloaded as GeoJSON files
- Scale bar lying on the ground like printed on a globe, placed anywhere, 1000 to 3000 km long
- Weather from NOAA GFS: wind at 250, 500 and 850 hPa as moving particles, storms (simulated radar reflectivity) and clouds in three layers; the live version has the last 14 days and the hours ahead, locally any range from 2021 on can be fetched with `npm run fetch:weather -- <from> <to>`
- Compass rose lying on the globe, placed anywhere, with rhumb lines (constant bearing) across the sea
- Mountains drawn as small peaks, volcanoes among them as cones with a crater, smoking if they erupted since 1900, the smoke moving in videos, ships and sea creatures out of prints of the 16th century, movable and resizable, with waves around them that move in videos, and a style "vintage" in brown ink on parchment with the seas named in Latin, set in IM Fell English, a typeface of the 17th century (Igino Marini, SIL Open Font License)
- Hour dial around the north pole: every meridian points to its solar time
- Hypsometric tints: the ground colored by its elevation as in a physical atlas, the ice sheets white, with a key lying on the globe, placed anywhere
- Waterlines or hatching along the coasts, as on engraved maps, and a paper grain
- Readout next to the pointer (switched in the view tab): coordinates, elevation (detailed from terrain tiles where they can be fetched), local solar time and the sun's altitude with the phase of the day
- Capture panel with screenshots and keyframes to animate camera and time, also along flights, great circles and eclipses
- Export: single screenshots, MP4 videos encoded in the browser (WebCodecs, via `mediabunny`) and numbered PNG sequences

## Getting started

Requires [Node.js](https://nodejs.org/) 20 or newer.

```bash
npm install
npm start          # dev server on http://localhost:3000
```

## Deployment

Every push to `main` builds the app and publishes it to GitHub Pages through [.github/workflows/deploy.yml](.github/workflows/deploy.yml).
The same workflow runs 4 times a day to fetch the weather of the last 14 days (`node scripts/fetch-wind.js --all --window 14`). The images aren't in the repo; they're kept in the Actions cache between runs, and the steps older than 14 days are removed. GitHub turns a schedule off after 60 days without a commit; it's turned on again in the Actions tab.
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

## Turning a PNG sequence into a video

MP4 export needs no extra software. For PNG sequences, the capture panel shows the matching ffmpeg command after a render, for example:

```bash
ffmpeg -framerate 30 -i globe_20261205-153000_%04d.png -c:v libx264 -pix_fmt yuv420p globe_20261205-153000.mp4
```

## Project structure

```
public/
  images/     Globe textures, country polygons (GeoJSON), background
  kml/        KML overlays, e.g. flight tracks (not included in the repo)
  wind/, clouds/  Weather images from NOAA GFS (fetched, not included in the repo)
src/
  components/ Scene, globe, layers and UI components
  raster/     Raster (texture) loading and sampling
  utils/      Geo, sun, moon, eclipse, keyframe and screenshot helpers
```

## Data sources

- Earth imagery: [NASA Blue Marble](https://visibleearth.nasa.gov/collection/1484/blue-marble)
- International date line, oceans, large lakes: [Natural Earth](https://www.naturalearthdata.com/) (public domain)
- Ships and sea creatures: cut out of the Carta Marina of Olaus Magnus (1539), the sea wonders of Sebastian Münster and Islandia by Abraham Ortelius, scans on [Wikimedia Commons](https://commons.wikimedia.org/) (public domain)
- Volcanoes: [Global Volcano Locations Database](https://doi.org/10.7289/V5JW8BSH), NOAA National Centers for Environmental Information, compiled from the Global Volcanism Program of the Smithsonian Institution
- Wind, storms and clouds: [NOAA GFS on AWS Open Data](https://registry.opendata.aws/noaa-gfs-bdp-pds/)
- Detailed elevation of the readout, fetched while hovering: [Terrain Tiles on AWS Open Data](https://registry.opendata.aws/terrain-tiles/) (Mapzen / Tilezen; sources include SRTM, GMTED2010, ETOPO1 and national elevation models)
- Flight tracks (not included): [FlightAware](https://www.flightaware.com/)

Please check the terms of each source before redistributing its data.

## License

The source code is released under the [MIT License](LICENSE). Third-party data in `public/` is subject to the terms of its respective source.

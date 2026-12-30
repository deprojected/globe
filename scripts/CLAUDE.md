# scripts

Node scripts that prepare data in `public/`. They aren't part of the build.

| Script | Command | Writes |
| --- | --- | --- |
| [fetch-wind.js](fetch-wind.js) | `npm run fetch:weather -- <from> <to>` (also `fetch:wind`, `fetch:clouds`, `--level <hPa>`, `--force`, `--window <days>` for the live site) | `public/wind/` (main level 250 hPa with storms in blue, `index.json`), `public/wind/<level>/` + `levels.json`, `public/clouds/` (low / middle / high cover in RGB, `index.json`) |
| [fetch-starlink.js](fetch-starlink.js) | `npm run fetch:starlink` | `public/data/starlink.json` (CelesTrak, at most every 2 h) |
| [add-map-colors.mjs](add-map-colors.mjs) | `node scripts/add-map-colors.mjs` | `mapcolor` 1..6 on the countries in `public/images/custom.geo6.json`; run again after the countries change |
| [cut-lakes.mjs](cut-lakes.mjs) | `node scripts/cut-lakes.mjs` | adds the lakes from 5000 km² on (Natural Earth, downloaded) to `public/images/oceans.json` and cuts them and the Caspian Sea out of the countries in `custom.geo6.json`; run again after either changes |
| [name-seas-latin.mjs](name-seas-latin.mjs) | `node scripts/name-seas-latin.mjs` | `latin` on the oceans and lakes in `public/images/oceans.json`, the names of the style "vintage"; the list is in the script; and on Antarctica alone in `custom.geo6.json` |
| [cut-creatures.mjs](cut-creatures.mjs) | `npm install --no-save sharp`, `node scripts/cut-creatures.mjs` (40 s, downloads 220 MB of scans once) | `public/images/creatures.webp`: the ships and creatures (`CreatureUtil`, same order) cut out of public domain scans of old maps, by outlines traced by hand; it also prints the measures `CreatureUtil.DRAWINGS` holds (the waves are drawn by the app, `WaveUtil`) |
| [build-contours.mjs](build-contours.mjs) | `node scripts/build-contours.mjs` (10 s, node 22.18+) | `public/images/contours.json`, `depths.json`: the lines at the bounds of the tints with the places of their numbers, from `elev_merge.png`; run again after the bounds in `HypsometricUtil.CLASSES` or the image change |
| [build-mountains.mjs](build-mountains.mjs) | `node scripts/build-mountains.mjs` (2 s, node 22.18+) | `public/images/mountains.json`: the places of the mountain signs (`MountainUtil`), where the ground of `elev_merge.png` rises steeply |
| [build-volcanoes.mjs](build-volcanoes.mjs) | `node scripts/build-volcanoes.mjs` (needs the network) | `public/images/volcanoes.json`: the places of the volcanoes (`MountainUtil`), from the volcano locations of NOAA NCEI, with a list of corrections to their last eruptions |
| [build-coast-distance.mjs](build-coast-distance.mjs) | `node scripts/build-coast-distance.mjs` (13 s) | `public/images/coast_distance.png`: the distance to the coast for the waterlines (`WaterlineUtil`, whose scale it shares), from the water mask in `map_specular.png` |

## Weather

- Always fetch wind, storms and clouds together with `fetch:weather`. The clouds move with the 850/500/250 hPa wind and the storms with 500 hPa, so a partial fetch leaves layers missing or only crossfading.
- Times are UTC, every 3 h (GFS analysis f000 or 3 h forecast f003). Data comes from the NOAA GFS bucket on AWS Open Data and needs no account.
- Long ranges take minutes; run them in the background.
- `public/wind/` and `public/clouds/` are gitignored. The app shows the layers only where it finds the index.
- **Live site:** [deploy.yml](../.github/workflows/deploy.yml) runs 4 times a day (and on every push). It restores both folders from the Actions cache, runs `--all --window 14` and saves the cache again. A failed fetch still deploys.
  - `--window` fetches the last days up to the step after now. A step whose run isn't published yet comes from the run before (f006/f009, marked `ahead: 6` in the index) and is fetched again later.
  - `--window` **deletes** steps before the window and any image no index lists. Never run it on a local folder you want to keep.
  - Local and live data stay separate: the local folders are never uploaded, the cache never comes down.
- The image encodings (offsets, scales, grid 720 × 361, lon −180..179.5, lat 90..−90) are documented in the script header and must match `WindUtil` / `CloudUtil`. Change both sides together.

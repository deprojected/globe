# scripts

Node scripts that prepare data in `public/`. They aren't part of the build.

| Script | Command | Writes |
| --- | --- | --- |
| [fetch-wind.js](fetch-wind.js) | `npm run fetch:weather -- <from> <to>` (also `fetch:wind`, `fetch:clouds`, `--level <hPa>`, `--force`) | `public/wind/` (main level 250 hPa with storms in blue, `index.json`), `public/wind/<level>/` + `levels.json`, `public/clouds/` (low / middle / high cover in RGB, `index.json`) |
| [fetch-starlink.js](fetch-starlink.js) | `npm run fetch:starlink` | `public/data/starlink.json` (CelesTrak, at most every 2 h) |
| [add-map-colors.mjs](add-map-colors.mjs) | `node scripts/add-map-colors.mjs` | `mapcolor` 1..6 on the countries in `public/images/custom.geo6.json`; run again after the countries change |

## Weather

- Always fetch wind, storms and clouds together with `fetch:weather`. The clouds move with the 850/500/250 hPa wind and the storms with 500 hPa, so a partial fetch leaves layers missing or only crossfading.
- Times are UTC, every 3 h (GFS analysis f000 or 3 h forecast f003). Data comes from the NOAA GFS bucket on AWS Open Data and needs no account.
- Long ranges take minutes; run them in the background.
- `public/wind/` and `public/clouds/` are gitignored, so the live site has no weather. The app shows the layers only where it finds the index.
- The image encodings (offsets, scales, grid 720 × 361, lon −180..179.5, lat 90..−90) are documented in the script header and must match `WindUtil` / `CloudUtil`. Change both sides together.

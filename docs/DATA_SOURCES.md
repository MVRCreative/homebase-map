# Geographic data sources, licensing and attribution

Every dataset used by Homebase, where it comes from, what it may be used for, and the attribution
it requires. Anything not listed here must not be added to the map.

## In use

| Data | Source | Used for | License / terms | Attribution |
|---|---|---|---|---|
| Streets, places, POIs, water, land use, buildings, admin (intl/state) | **Mapbox Streets v8** (`mapbox.mapbox-streets-v8`), derived largely from OpenStreetMap | Basemap | Mapbox Terms of Service; OSM data under ODbL | © Mapbox © OpenStreetMap contributors |
| Contours, vector hillshade, landcover | **Mapbox Terrain v2** (`mapbox.mapbox-terrain-v2`) | Contours, elevation labels | Mapbox ToS | © Mapbox |
| Elevation model | **Mapbox Terrain-DEM v1** (`mapbox.mapbox-terrain-dem-v1`) | Raster hillshade | Mapbox ToS | © Mapbox |
| Bathymetry | **Mapbox Bathymetry v2** | Subtle depth tint, z ≤ 8 | Mapbox ToS | © Mapbox |
| Fonts (DIN Pro), sprite | Mapbox-hosted glyphs; Outdoors v12 sprite | Labels, icons | Mapbox ToS (DIN Pro is a licensed font served by Mapbox) | — |
| Counties, county subdivisions (townships), incorporated places | **US Census Bureau Cartographic Boundary Files 2024, 1:500,000** (`cb_2024_us_{county,cousub,place}_500k`) | County lines & labels, municipal/township lines | Public domain (US Government work) | "Boundaries: US Census Bureau" (courtesy) |
| Coordinate grids | **Generated** by `scripts/grid/generate.mjs` (proj4 + NAD83 UTM, `mgrs`) | Imperial, USNG/MGRS, lat/long grids | Own work | — |

Required on every printed or published map: **© Mapbox © OpenStreetMap contributors**, plus
"Improve this map" where Mapbox's attribution rules apply. Keep the attribution control on in apps.

## Census boundaries: notes

- 1:500k files are generalized for display. They're accurate at county and regional scales. At
  z15+ they can sit a few metres off the street network. For street-scale work, swap in **TIGER/Line**
  (same schema, full resolution) by changing the file prefix in `scripts/boundaries/prepare.mjs`.
- "Municipal" means incorporated places (LSAD ≠ 57 CDP) plus functioning minor civil divisions
  (townships, charter townships, New England towns, boroughs, villages: LSAD 21, 25, 32, 37, 39,
  43, 44, 47, 49). Statistical units (census county divisions, precincts, election districts,
  unorganized territories) are excluded because they aren't local governments.
- Annual refresh: bump `--year` and rerun `npm run boundaries && npm run tilesets:boundaries`.

## Needed later (not yet imported)

| Need | Recommended authoritative source | Notes |
|---|---|---|
| Public lands (state forests, state/federal parks, BLM, USFS) | **USGS PAD-US 4.x** | Public domain. Replaces Streets' inconsistent `national_park` coverage. |
| Contours in native feet / finer intervals | **USGS 3DEP** DEMs → contours generated locally | Public domain. Terrain v2 only provides metric intervals. |
| Essential services | **HIFLD Open** (hospitals, fire, police, EMS), state EM shelter lists, state DEQ water | Use only openly licensed layers; record source + verified date per feature. |
| Civilian radio repeaters | Publicly published repeater directories | Check each directory's terms before import. Many forbid redistribution. |
| Advisories | **NWS CAP/ATOM alerts** (`api.weather.gov`), state DOT closure feeds | Public domain (NWS). Show issuer and expiry; drop expired items. |

## Offline / MapLibre licensing

- Mapbox tiles, glyphs and sprites may be cached offline **only** through Mapbox SDK offline
  regions, within Mapbox's limits. Rendering Mapbox-hosted tiles in MapLibre, or bulk-downloading
  them for redistribution, isn't permitted.
- A fully offline build therefore needs self-hosted data: OpenStreetMap-derived vector tiles
  (OpenMapTiles schema / Protomaps, ODbL with attribution), USGS 3DEP terrain, the Census and grid
  tilesets from this repo (already host-neutral), and an open font (e.g. Noto Sans / Roboto
  Condensed) because DIN Pro is licensed only through Mapbox.

## Private information

Never committed, tiled or published: household registrations, rendezvous points, user waypoints,
or precise mesh-node locations without explicit operator consent. See `.gitignore` and
`overlays/overlays.mjs` (mesh nodes render only when `authorized` and `public` are both true).

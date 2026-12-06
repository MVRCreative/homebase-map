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

## Imported for the local preview

These files live in `data/public/` and are described, with record counts, in `data/registry.json`.
`npm run data:public` repeats the download. It does not call RepeaterBook, myGMRS, or MARC.

| Dataset | Source | License | What is included |
|---|---|---|---|
| NOAA Weather Radio, Michigan | NWS web map "National NOAA Weather Radio Sites" (owner `NWS.HUN_noaa`) | US government work, public domain | Transmitter call sign, name, city, and frequency. No coverage radius. |
| Hospitals, fire stations, police stations, campgrounds | USGS National Structures Dataset, The National Map, `state = MI` | US government work, public domain | Points from those structure layers. The USGS shelter layer returned no Michigan points. |
| Pharmacies, grocery stores, fuel stations, emergency shelters | OpenStreetMap | ODbL 1.0 | Not in this refresh. The Overpass servers returned an error, and the Geofabrik shapefile is a 673 MB archive. Those symbols stay on the basemap. `npm run data:public` tries again. Picnic shelters are not part of the query. |
| Airports | OurAirports, region `US-MI` | Public domain | Open airports, seaplane bases, and heliports. Closed facilities are omitted. |
| Weather alerts | NWS API, requested live | US government work, public domain | Not stored in Git. Cached under `data/raw/` on this machine. |

The basemap still has its own points of interest. While an imported category is on, the matching basemap symbols are hidden so the same place is not drawn twice. Parks and trailheads stay on the basemap.

## Needed later (not yet imported)

| Need | Recommended authoritative source | Notes |
|---|---|---|
| Public lands (state forests, state/federal parks, BLM, USFS) | **USGS PAD-US 4.x** | Public domain. Replaces Streets' inconsistent `national_park` coverage. |
| Contours in native feet / finer intervals | **USGS 3DEP** DEMs → contours generated locally | Public domain. Terrain v2 only provides metric intervals. |
| Pharmacies, grocery, fuel, emergency shelters | OpenStreetMap extract, or a state health/shelter list | Overpass was down for this refresh. Do not geocode a city into a point. |
| Civilian radio repeaters | RepeaterBook, myGMRS, Michigan Area Repeater Council | Not bundled. See `coverage/README.md`. |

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

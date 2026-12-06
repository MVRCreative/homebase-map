# homebase-map

The cartographic system for **Homebase**, an offline-first civilian emergency-preparedness,
navigation and communications platform. This repository is the **source of truth**. Mapbox
Studio styles and uploaded tilesets are generated deployment artifacts: change them here, never
by hand in Studio.

The look is USGS topographic map meets professional road atlas: flat, restrained, north-up, 2D,
and legible in print.

## Architecture

```
design/tokens.json          Colors, fonts, reference sizes. Host-agnostic design system.
design/homebase.mjs         Turns the pinned base style + tokens into Homebase Topographic.
config/zoom.json            Per-layer min/max zoom, independent of layer code.
config/extents.json         Named bounding boxes for generated data (michigan, great-lakes, conus).
providers/mapbox.json       Every Mapbox URL/tileset id lives here, not in the design.
providers/maplibre-local…   Placeholder for the future offline MapLibre provider.
vendor/                     Pinned, unmodified Mapbox Outdoors v12 (build input).
backups/                    Read-only snapshots of the original Studio style.
scripts/grid/               Coordinate-grid generator (imperial, USNG/MGRS, lat/long).
scripts/boundaries/         Census county / municipal boundary pipeline.
scripts/tilesets/           Mapbox Tiling Service upload + publish.
recipes/                    MTS recipes for the generated tilesets.
overlays/overlays.mjs       Runtime overlay kit (repeaters, coverage, mesh, waypoints, advisories…).
legacy/                     The first Studio-only implementation, kept for history.
docs/                       Data sources & licensing, validation reports.
preview/                    Vite + TypeScript local preview (Mapbox GL JS). Not the product app.
scripts/preview.mjs         Style and local-data API for that preview. Public token only.
```

**Build flow**

```
vendor/outdoors-v12 ─┐
design/tokens        ├─► design/homebase.mjs ─► build/homebase-topographic.mapbox.json ─► validate ─► push (dev style)
config/zoom          │                     └─► …mapbox.static.json (no style config; MapLibre-friendly)
providers/mapbox    ─┘
scripts/grid ───────► build/grid/*.ldgeojson ───────► MTS ─► <user>.homebase-grid
scripts/boundaries ─► build/boundaries/*.ldgeojson ─► MTS ─► <user>.homebase-boundaries
```

### Layer stack (bottom → top)

land & landcover → water → **hb-hillshade** (raster DEM) → contours + **hb-contour-index** →
`hb-slot-areas` → roads (tunnels, surface, **hb-road-unpaved**, bridges) → **hb-municipal-line**,
**hb-county-line** → state / international lines → **coordinate grids** → `hb-slot-lines` →
labels (contours, roads, water, **grid labels**, POIs, **county labels**, places) → `hb-slot-symbols`.

`hb-*` layers are Homebase additions. All original Outdoors layers stay in the style with their
ids, sources and source-layers unchanged (the validator enforces this). A few are hidden on purpose:
water shadows, vector hillshade (superseded by the DEM), golf, building entrances.

### Runtime configuration (Mapbox GL JS v3 style `config`)

| Option | Default | Meaning |
|---|---|---|
| `showHillshade`, `showContours`, `showElevationPoints` | on | Topography |
| `showCountyLines`, `showCountyLabels`, `showMunicipalLines` | on | Boundaries |
| `showTownshipLabels` | off | Census township labels (basemap already labels many) |
| `showEssentialServices` | on | Basemap essential-service POIs |
| `showGridImperial` / `gridImperialSpacing` | off / 0 | Mile grid; 0 = automatic, or 0.25, 0.5, 1, 5, 10, 25, 50 |
| `showGridUSNG` / `gridUSNGSpacing` / `gridUSNGLabelFormat` | off / 0 / usng | 1 000, 10 000, 100 000 m; `usng` or `mgrs` labels |
| `showGridLatLon` / `gridLatLonSpacing` | off / 0 | Arc-minutes: 1, 2.5, 7.5, 15, 30, 60, 300, 600 |

```js
map.setConfigProperty('', 'showGridUSNG', true);
map.setConfigProperty('', 'gridUSNGSpacing', 1000);
```

The `.static.json` build replaces each option with its default, for renderers without style config.

### Coordinate grids

- **Imperial**: lines at exact multiples of 1 international mile (1 609.344 m) of UTM easting and
  northing (NAD83), computed per UTM zone and clipped at zone boundaries. Distances are UTM grid
  distances: within ±0.04 % of ground distance at the central meridian and up to about +0.1 % at
  zone edges. Mileage is never approximated with fixed degree steps.
- **USNG / MGRS**: 100 km, 10 km and 1 km UTM lines, grid-zone boundaries, and 100 km square IDs
  (`16T FQ` / `16TFQ`).
- **Latitude / longitude**: 10° to 1′, including USGS 7.5′ quadrangle lines.
- Lines are inverse-projected with a vertex every 5 km, for about 4 cm chord error.
- Spacings are selected with exact modulo filters on each line's coordinate value, because the
  interval sets aren't nested (25 mi isn't a multiple of 10 mi).

### Overlays

Live and user data never goes in the hosted style (the Styles API also rejects GeoJSON sources).
`overlays/overlays.mjs` defines empty, hidden sources and layers for **essential services, repeaters,
coverage, mesh nodes, waypoints and advisories**, plus the data contract for each. The app adds them
at runtime below the matching `hb-slot-*` anchor. Nothing is pre-loaded or fabricated.

## Setup

Requirements: Node 20+, a Mapbox account, and network access to `api.mapbox.com` and `www2.census.gov`.

```bash
git clone git@github.com:MVRCreative/homebase-map.git && cd homebase-map
npm install
cp .env.example .env     # MAPBOX_SECRET_TOKEN, MAPBOX_PUBLIC_TOKEN, MAPBOX_USERNAME
npm run fetch            # pin vendor/mapbox-outdoors-v12.json, back up the source style
```

The secret token needs scopes `styles:read styles:write styles:list uploads:read uploads:write
tilesets:read tilesets:write`. Keep it in `.env` only. The preview and any app use a separate
URL-restricted public token (`styles:read`, `fonts:read`, `styles:tiles`). Vite is pointed at
`preview/` for env files, so it does not load the repo `.env` into client code. The dev server
reads `MAPBOX_PUBLIC_TOKEN` itself and returns it only from `/session.json`. A value that does
not start with `pk.` is ignored. `MAPBOX_SECRET_TOKEN` is never sent to the browser.

## Development workflow

```bash
npm run data                 # generate grid + boundary data into build/
npm run tilesets:grid        # upload + publish <user>.homebase-grid
npm run tilesets:boundaries  # upload + publish <user>.homebase-boundaries
npm run check                # build both variants + validate
npm run dev                  # Vite preview at http://127.0.0.1:4173
npm run push                 # validate, then deploy to the DEVELOPMENT style (HB_DEV_STYLE_ID)
```

1. Edit tokens, `design/homebase.mjs`, `config/*`, or generators. Never edit the style in Studio.
2. `npm run check` must pass: Mapbox spec, overlay kit, base-layer integrity, layer order, root
   2D settings, zoom ranges, no secrets.
3. `npm run push` updates the development style only. `push.mjs` refuses to write to
   `HB_SOURCE_STYLE_ID`. Publishing to production is a separate, deliberate step.
4. `npm run dev` opens the local preview at http://127.0.0.1:4173. The map uses the built
   Homebase Topographic style (flat Mercator, north-up), centered on the Michigan extent.
   Pan, zoom, a mile scale bar, a north mark, and a live cursor readout are on. A collapsed
   legend sits on the map. The layer control toggles topography, contours, elevation labels,
   county and municipal boundaries, township labels, the three coordinate grids, and
   essential-service POIs through style configuration. The Design workspace edits
   `design/tokens.json` and previews the same style locally. The Coverage workspace keeps
   station records out of that style. Essential services, waypoints, and weather alerts are
   runtime layers, not style changes. Data provenance and record counts are in the Data sources
   panel. Neither workspace publishes to Mapbox, and the preview does not modify Mapbox Studio.
   Saving `design/tokens.json`, `design/homebase.mjs`, `config/zoom.json`, or
   `providers/mapbox.json` rebuilds that local style and hot-reloads the map. `npm run dev`
   never runs `npm run push`. Until the grid and boundary tilesets are published, those layers
   are served from `build/`. `npm run data:public` refreshes the public Michigan datasets.
   Design decisions are in [docs/CARTOGRAPHY.md](docs/CARTOGRAPHY.md).
5. Review the preview at national, Michigan, regional, local, and street zooms, and in
   mountainous terrain outside Michigan. Commit generator changes together with their recipe changes.

Generated data (`build/`, `*.ldgeojson`, tilesets) and raw downloads (`data/raw/`) aren't committed.
They're reproducible from the scripts.

## Data, licensing and attribution

See [docs/DATA_SOURCES.md](docs/DATA_SOURCES.md). Short version: Mapbox and OpenStreetMap data
require **© Mapbox © OpenStreetMap contributors** on every map. Census boundaries are public domain.
Grids are generated. An offline MapLibre build needs self-hosted, openly licensed data.

## Status

v0.2: foundational topographic style. Communications overlays come after the foundation is validated.

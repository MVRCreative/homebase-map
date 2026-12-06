# Homebase Topographic: implementation notes

Style: `mapbox://styles/jfifelski/cmxb0gz0l013k01s5e9ll6009` (Studio draft, 148 layers, based on Mapbox Outdoors)
Source: `composite` = mapbox-streets-v8 + mapbox-terrain-v2 + mapbox-bathymetry-v2. Fonts: DIN Pro (Regular/Medium/Bold/Italic) from Mapbox glyphs.
Edit record: `homebase-topographic-edits.js`. Run it in the Studio editor page to reapply every change to a fresh Outdoors copy. Tokens live in its `T` (color) and `F` (font) objects.

## What was implemented

| Area | Result |
|---|---|
| Color system | Every token in the brief (land, water, forest, grassland, urban, buildings, wetlands, contours, admin, text, halo) is applied. Saturated Outdoors hues, water shadows and the blue/pink accents are removed. |
| Hillshade | Vector terrain bands retinted to warm neutral shadow and highlight. Per-band alpha is set so the stacked shade sits about 20–30%. It fades out at z14–16. |
| Contours | Index contours (index 5/10) are heavier and darker than intermediate contours. Labels are DIN Pro Regular at 9–11 px with cream halos. |
| Roads | Colors follow the route network where tiles carry shields (z12+): Interstate #C18A42, US #D5AD65, state #E4CA91. Business loops fall back to the primary color. Below z12 color comes from road class (motorway→Interstate, trunk→US, primary→#BDB6A5). Secondary and residential roads are white, tinted slightly darker at low zoom so they stay visible on cream land. Casings are class-tuned and fade in from z5. Trunk widths are thinned for national and state views. Shields and names are kept. |
| Unpaved | z13+: tan #A69B85 dashed layer (tracks plus unpaved public roads). Below z13: solid tan. |
| Rail, trails, ferries | Rail is #646963 with a cross-tie hatch. Trails are dashed brown and paths dashed taupe. Ferries are muted blue. Bridges and tunnels are kept, with tunnels at 55% opacity. |
| Boundaries | International: dash-dot, heaviest. State: dashed, strong. County (admin_level 2): fine dashed from z7. |
| Typography | State: Bold uppercase, 10→24 px, letter-spacing 0.12. Major city: Bold. City: Medium. Town: Medium. Village: Regular, in secondary color. Water: Italic in deep blue-gray. Highway names: Medium. Local roads: Regular. All halos #F3F0E5. |
| POIs | Filtered to emergency and essential services, parks, campgrounds, trailheads, water and airports. Restaurants, bars, retail, hotels, entertainment and landmarks are suppressed. Hospital, police, fire and shelter labels are bold #A33A2E. |
| 2D / print | No fill-extrusion layers exist. Fog is neutralized to paper tones (no stars, no colored horizon). Golf, building entrances and water shadows are hidden. |

Tested at z4.5 (national), z6–7.5 (Michigan statewide), z10 (Ann Arbor regional), z13.5–15 (Grayling rural, downtown Ann Arbor) and z12.5 (Rocky Mountain NP) with no render errors.

## Not done or limited (and why)

- **Projection** is still `globe`. The WebMCP tools can't change it. Set it to Mercator in Studio (Style settings → Projection) for a true flat, print-style default.
- **Layer order and minzoom** can't be changed through the tools. So contours and rail still start at z11/z13 (not z8–9), and no new layers were added because new layers land on top of labels. To avoid that, two existing layers were repurposed:
  - `admin-1-boundary-bg` → county boundaries
  - `road-construction` → service roads. Construction roads are no longer drawn.
- **Municipal boundaries and county labels** aren't in streets-v8. They need a custom tileset (e.g. Census TIGER places and counties).
- **Public lands** beyond national parks (state forests, state parks, BLM/USFS) are inconsistent in streets-v8. Use PAD-US as a custom tileset.
- **Contour units** are meters (terrain-v2 `ele`). Converting labels to feet would give odd values (e.g. 984 ft). Native-foot USGS contours require a custom contour tileset.
- **Elevation points**: peaks come from `natural_label`. Spot heights are limited to what Mapbox provides.
- **POI icons** in the Outdoors sprite are pre-colored Maki, not SDF, so they can't be recolored to one monochrome family. Uploading a monochrome SDF icon set (Studio → Images) would allow `icon-color` control. Emergency shelters and public water facilities are sparse in OSM-derived data, so they belong in the **Resources** overlay.
- **Overlay groups** (Communications, Coverage, Community, Resources, Emergency, Rendezvous, Grid, Navigation) aren't created yet. They should be separate sources/tilesets, added on top as independent toggleable layers. Don't bake them into this basemap.
- **Variants**: Communications = this style plus overlay layers. Print = a copy of this style with larger text-size multipliers, plus legend, scale, north arrow and grid composed in the print/layout tool. The script's tokens are the shared base for both.

## Offline / licensing considerations

- Mapbox vector tiles and glyphs are governed by Mapbox's terms. Offline use is allowed through Mapbox SDK offline packs, within tile-count and expiry limits. Rendering Mapbox tiles in MapLibre or bulk-caching them for redistribution is generally not permitted.
- For a fully offline, MapLibre-compatible build, plan to swap the `composite` source for self-hosted OpenMapTiles/Protomaps vector tiles plus your own DEM-derived contours and hillshade. The layer logic transfers, but the source-layer and field names differ, and the fonts need a self-hosted glyph set (DIN Pro is licensed; Roboto Condensed or Noto Sans are open).
- Print: Mapbox's static/print terms require attribution (© Mapbox © OpenStreetMap) on every printed map.

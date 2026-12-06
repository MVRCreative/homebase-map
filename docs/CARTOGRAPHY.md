# Cartographic decisions

The map is a flat, north-up atlas. Colors, type sizes, and fonts stay in `design/tokens.json`.
Zoom ranges that should be editable without reading layer code stay in `config/zoom.json`.
This note records why the style behaves the way it does. It does not change the Mapbox Studio backup.

## Typography

Labels failed to draw because `providers/mapbox.json` set the glyph template to
`mapbox://fonts/mapbox/{fontstack}/{range}` and dropped the `.pbf` suffix that Mapbox GL JS
requests. Fills and lines still loaded. Every text layer uses DIN Pro (Regular, Medium, Bold,
Italic) with Arial Unicode as the fallback, from `mapbox://fonts/mapbox/{fontstack}/{range}.pbf`.
The Outdoors v12 sprite is unchanged, so highway shields and Maki icons come from the same images
as the base style.

Hierarchy, using the token sizes:

| Role | Face | Treatment |
|---|---|---|
| State | Bold | Uppercase, tracked, fades out by zoom 8.6 |
| Major city (`symbolrank` under 8) | Bold | Stays through street scale |
| City | Medium | Stays through street scale |
| Town | Medium | Through zoom 18 |
| Village and neighborhood | Regular, secondary color | Through zoom 17–18 |
| Highway and arterial name | Medium | From zoom 10 |
| Residential name | Regular | From zoom 14 |
| Water | Italic, water color | Cream-blue halo |
| Contour elevation | Regular | Feet, index contours only |
| County | Medium, uppercase, tracked | Zoom 7–11.5 |

Halos are the land color, at least 1.5 px, with no blur, so type stays readable on hillshade and in print.
Outdoors hid settlement labels at zoom 13–15. Those max zooms are raised so a street-scale map still names the place.

## Roads

Color follows the shield when the tile has one: interstate, US highway, then state highway.
Otherwise motorway, trunk, and primary stand in for those three networks. Business routes use the
arterial color. Secondary and residential roads are white, slightly warm at low zoom, with a tan casing.

Widths are linear in zoom. The Outdoors exponential ran from 0 px at low zoom to a street width at
zoom 18, which left arterials invisible at regional scale. Interstates are the heaviest line from
national scale. US and state routes are lighter. Arterials start at zoom 9. Residential streets and
`street-low` stay off until zoom 14, so a state or national view is not a street mesh. Unpaved
roads are a dashed tan overlay from zoom 12. Trails keep the Outdoors dash and use the trail color;
paths are lighter and thinner.

Shields are the Outdoors `road-number-shield` icons, with DIN Pro Bold numerals at 10 px, from zoom 5.
Their text color is left to the shield, because interstate shields need light type on a dark icon.

## Topography

Hillshade is the raster DEM, lit from the northwest. Exaggeration is 0.48 at national scale, where
Michigan's low relief has to read, and 0.22 by zoom 15 so it does not cover roads and labels.

Index contours (`index` 10, then 5 and 10 from zoom 11.5) are darker and heavier and start at zoom 10.
Intermediate contours start at zoom 13. Labels convert the source elevation from metres to feet and
round to the nearest foot. The interval is still the terrain-v2 interval, so a labelled contour is a
contour that exists in the tiles. Named peaks keep their names when elevation labels are off. The
toggle only appends the height.

## Boundaries

International lines are a heavy dash-dot. State lines are a long dash in the strong admin color.
County lines are a shorter dash, lighter and thinner than the state line, from zoom 6, with an
uppercase tracked label from zoom 7. Municipal lines (incorporated places and functioning
townships) are a fine dot from zoom 10.

Township limits and city limits share that one municipal line. The Census mesh is emitted once per
shared edge, without a township-versus-city property, so a second dash pattern would draw the same
geometry twice. Township names are the separate Census label layer and stay off by default, because
the basemap already names many of them. The generated boundaries in this working copy are Michigan
only (Census 2024, 1:500,000).

## Coordinate grids

All three grids default to off so they can be checked one at a time. Minor lines are 32% opaque and
major lines 62%, with a 1.75 px halo on labels, so the base map remains visible. Spacing is still
chosen by exact modulo. Imperial lines are UTM NAD83 multiples of the international mile
(1,609.344 m). USNG/MGRS lines are exact kilometre multiples of the same projection. The graticule
is true latitude and longitude, including 7.5′. `scripts/grid/accuracy.test.mjs` checks a mile at
the zone 16 central meridian, the Ann Arbor grid zone, and the generated Michigan lines against
those values.

## Essential services

`poi-label` is limited to hospitals, police, fire, shelter, clinics, fuel, water, campgrounds,
groceries, civic buildings, parks, and trailheads. Airports stay on `airport-label`, which already
draws the airport icon and name. Both follow the essential-services toggle. Icons are the Outdoors
Maki images at a consistent size. Those images are pre-colored, so they are not recolored.
Hospital, police, fire, and shelter names are bold in the emergency color. The Outdoors
`icon-opacity` hid the most important size ranks until zoom 17. That opacity is now 1, and the icon
can remain when the name collides.

## Preview

The preview opens on the map. Tools sit in a floating bar: pan, waypoints, layers, grids,
communications, saved routes, design, and export. Layer groups, the design tokens, and station
records stay in panels that open on demand. The map keeps its center and zoom when those panels
open. Review scales remain national, Michigan, regional, local, street, and the Rocky Mountain front.

Imported facilities and stations use shape symbols and appear by zoom: weather radio from a
statewide view, hospitals and airports as the view becomes regional, and police, fire, fuel, and
pharmacies at local scale. Overlapping symbols yield to the higher-priority mark. Count bubbles
are not used. A coverage circle is drawn only when the station record includes a radius. NOAA
Weather Radio does not publish one. A cursor crosshair, when enabled, is separate from the
coordinate grids. Waypoint distances are straight-line geodesic distances.

Mapbox GL JS 3.36 loads this classic style as an import named `basemap`. Layer toggles and the
local GeoJSON (grids and Census boundaries) are applied to that import. The root style has no
schema and no sources, so a toggle aimed at the root leaves the grids off even when the checkbox
is checked.

## Design editor

The Design workspace edits `design/tokens.json`. `design/homebase.mjs` is still the only code that
turns those tokens into a style. A live preview builds that style in memory. **Save to repository**
writes the token file and does not publish anything. `design/baselines/working.json` is the
recoverable approved baseline from before a session of edits. Presets live in `design/presets/`.

Width controls are scales on the approved zoom curves. `1` leaves the curve alone. County roads are
the secondary and tertiary classes, because the basemap has no county-road attribute. Interstate and
US highways share layers, and the class still chooses width, color, and zoom. Labels use DIN Pro,
the glyph family served with the basemap. Shops and restaurants are not in the point-of-interest
filter. Coverage stations, imported essential services, waypoints, and weather alerts are runtime
layers. They are not part of this style.

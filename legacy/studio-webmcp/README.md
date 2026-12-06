# Legacy: Studio WebMCP edit pass (v0.1)

First implementation, applied on 2026-12-05 directly to Studio style `cmxb0gz0l013k01s5e9ll6009`
through the Studio editor's WebMCP tools (no access to projection, layer order, zoom ranges or sources).

Kept for history only. It is superseded by `design/homebase.mjs`, which reproduces the same color
system and typography from source **without** the v0.1 workarounds:

| v0.1 workaround | v0.2 resolution |
|---|---|
| `admin-1-boundary-bg` repurposed as county lines | restored; dedicated `hb-county-line` on Census data |
| `road-construction` repurposed for service roads | restored; untouched from Outdoors |
| `road-minor` / `road-minor-case` filters rewritten for unpaved roads | restored; dedicated `hb-road-unpaved` layer |
| globe projection, fog | Mercator, pitch/bearing 0, no fog |
| fixed Outdoors minzooms (contours z11, rail z13) | `config/zoom.json` |
| contour labels in metres | feet via expression |

Do not run `homebase-topographic-edits.js` against the development style.

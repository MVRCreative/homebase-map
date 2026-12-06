# Coverage data

Coverage is a communications dataset. It is not part of the cartographic style and it is not
published to Mapbox.

## Station record

A station is a GeoJSON point. Fields that do not apply are omitted.

| Field | Required | Meaning |
|---|---|---|
| id | yes | Stable id |
| name | no | Display name |
| category | yes | `amateur_repeater`, `gmrs_repeater`, `noaa_weather`, `meshtastic`, `home`, `personal_field` |
| service | no | Radio service |
| callsign | no | Call sign |
| latitude, longitude | yes | WGS84 |
| frequency | no | Operating frequency, MHz |
| input_mhz, output_mhz | no | Repeater pair, MHz |
| channel | no | Channel name or number |
| tone | no | Access tone |
| mode | no | Operating mode |
| access | no | Access requirements |
| published_coverage | no | Reference to an operator-published coverage source |
| radius_m | no | Estimated radius in meters |
| status | no | `operational`, `unconfirmed`, or `offline`. Missing values stay `unconfirmed` |
| source | no | Directory or operator the record came from |
| verified_at | no | Date the record was last checked |
| notes | no | Private notes. Removed from public exports |
| visibility | no | `private` (default), `shared`, or `public` |
| owner | no | Who may see a private or shared station |
| deployment | no | `portable`, `mobile`, or `base` for personal field stations |
| authorized | for Meshtastic | Must be true before a node is stored |

## Three coverage drawings

1. **Known range.** A transparent circle from `radius_m`. It appears when the record includes a radius. Every feature says `Estimated radius. Not verified radio reception.`
2. **Added range.** A second transparent circle from a radius you enter. It is drawn in addition to a known range. It says `Hypothetical planning radius. Not published coverage and not verified reception.`
3. **Published coverage.** Polygons you import, with `coverage_kind: published`. These are the operator's published area, not a calculation this app made.
4. **Observations.** Points where you recorded a successful or failed connectivity test, with the date, station, equipment, and conditions. Observations are private.

## Privacy

Personal home stations, portable and mobile stations, and Meshtastic nodes are private. The public
GeoJSON export keeps only `visibility: public` records and drops those private categories, notes,
and observations. Your own records stay in browser storage and, on this machine, in
`data/private/`, which is gitignored.

## Import adapters

`npm run data:public` downloads datasets whose license allows this preview to keep them.
It writes `data/public/` and `data/registry.json`. It does not call RepeaterBook, myGMRS, or the
Michigan Area Repeater Council.

NOAA Weather Radio comes from the National Weather Service transmitter map. The record keeps the
published call sign, city, and frequency. It does not receive a coverage radius. Status stays
`unconfirmed` because that map does not say the transmitter is on the air.

The other providers are an authorized-file import in the Coverage workspace. A row without
coordinates is skipped. A city name is not turned into a point. Nothing in the adapter invents a
frequency. A radius is kept only when the file has `radius_m` or `coverage_radius_m`. Imported
directory records are private, marked not redistributable, and omitted from the public export.

| Source | Access | Constraint |
|---|---|---|
| NOAA Weather Radio | Public download | US government work. See `data/registry.json`. |
| Michigan Area Repeater Council | File you supply | The public directory has no transmitter coordinates. Exact coordinates are held by MARC and the trustee. Do not scrape the HTML. |
| RepeaterBook | File you supply | Terms forbid bulk extraction, mirroring, and building another directory. API access requires approval at https://www.repeaterbook.com/api/token_request.php and is not used here. |
| myGMRS | File you supply | Terms forbid scraping and redistribution. A premium CSV may be kept on this computer. No API key is stored. |
| Operator coverage | Polygon file | Drawn as published coverage. It is not replaced with a circle. |
| Meshtastic | Your nodes, or nodes an operator authorized | No public node map is downloaded. Each node must be marked authorized. |

Michigan is the first review region. The map opens there. Stations outside Michigan are allowed
when you enter them, and they are not generated for you.

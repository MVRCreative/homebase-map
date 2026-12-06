# Public Michigan datasets

These files are geographic data, not application code. Each one keeps the license of its source.
`data/registry.json` records the count, fetch date, and restrictions.

| File | Records | License |
|---|---|---|
| `noaa-nwr-mi.geojson` | NOAA Weather Radio transmitters with `SITE_STATE` MI | US government work, public domain. NOAA / National Weather Service. |
| `services-mi.geojson` | USGS structures and OurAirports | USGS National Structures Dataset is public domain. OurAirports is public domain. |

No coverage radius is stored. RepeaterBook, myGMRS, and Michigan Area Repeater Council records are not in this folder.

OpenStreetMap pharmacies, grocery stores, fuel stations, and emergency shelters are not in this copy. The Overpass request failed. A later `npm run data:public` can add them. If it does, those features are © OpenStreetMap contributors, ODbL 1.0, and this note must say so.

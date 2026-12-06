#!/usr/bin/env node
// Homebase boundaries: county and municipal boundaries + county labels from the
// US Census Bureau cartographic boundary files (public domain, 1:500,000).
//
//   county_lines     – county boundaries inside each state (state and national lines come
//                      from the basemap, so arcs on a state line are left out to avoid doubling).
//   county_labels    – one pole-of-inaccessibility point per county (largest part).
//   municipal_lines  – boundaries of incorporated places (cities, villages, boroughs, towns)
//                      plus functioning minor civil divisions (townships, charter townships,
//                      New England towns, etc.). Arcs on county lines are left out.
//   township_labels  – label points for MCD townships/towns (hidden by default in the style;
//                      the basemap already labels many townships).
//
// Every shared boundary is emitted exactly once (TopoJSON mesh), so dashes never double up.
// Usage: node scripts/boundaries/prepare.mjs [--year 2024] [--states 26,39] [--out build/boundaries]

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import * as shapefile from 'shapefile';
import { topology } from 'topojson-server';
import { mesh } from 'topojson-client';
import polylabel from 'polylabel';
import * as turf from '@turf/turf';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, arr) => {
  if (a.startsWith('--')) acc.push([a.slice(2), arr[i + 1]]); return acc; }, []));
const YEAR = args.year || '2024';
const STATES = args.states ? new Set(args.states.split(',')) : null;     // null = all states
const RAW = 'data/raw';
const OUT = args.out || 'build/boundaries';
fs.mkdirSync(RAW, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });

// Functioning municipal / MCD types (Census LSAD codes). Statistical units such as census
// county divisions (22), precincts (29), election districts (27/28), barrios (20) and
// unorganized territories (46) are excluded — they are not local governments.
const MCD_LSAD = new Set(['21', '25', '32', '37', '39', '43', '44', '47', '49']);
const MCD_TOWNSHIP_LSAD = new Set(['43', '44', '49', '39']);
const PLACE_EXCLUDE_LSAD = new Set(['57']);          // census-designated places are not incorporated

async function load(name) {
  const base = `cb_${YEAR}_us_${name}_500k`;
  const dir = path.join(RAW, base);
  if (!fs.existsSync(path.join(dir, `${base}.shp`))) {
    const zip = path.join(RAW, `${base}.zip`);
    if (!fs.existsSync(zip)) {
      const url = `https://www2.census.gov/geo/tiger/GENZ${YEAR}/shp/${base}.zip`;
      console.error(`downloading ${url}`);
      execFileSync('curl', ['-sfL', '--max-time', '600', '-o', zip, url]);
    }
    fs.mkdirSync(dir, { recursive: true });
    execFileSync('unzip', ['-oq', zip, '-d', dir]);
  }
  const src = await shapefile.open(path.join(dir, `${base}.shp`), path.join(dir, `${base}.dbf`));
  const features = [];
  for (let r = await src.read(); !r.done; r = await src.read()) {
    if (!STATES || STATES.has(r.value.properties.STATEFP)) features.push(r.value);
  }
  return features;
}

const out = {};
const counts = {};
function emit(layer, geometry, properties) {
  if (!out[layer]) out[layer] = fs.createWriteStream(path.join(OUT, `${layer}.ldgeojson`));
  counts[layer] = (counts[layer] || 0) + 1;
  out[layer].write(JSON.stringify({ type: 'Feature', geometry, properties, tippecanoe: { minzoom: properties.minzoom } }) + '\n');
}
const round = (g) => JSON.parse(JSON.stringify(g, (k, v) => (typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v)));

function labelPoint(feature) {
  const g = feature.geometry;
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
  let best = polys[0], bestArea = -1;
  for (const p of polys) { const a = turf.area(turf.polygon(p)); if (a > bestArea) { bestArea = a; best = p; } }
  const pt = polylabel(best, 0.0005);
  return { point: { type: 'Point', coordinates: [pt[0], pt[1]] }, areaKm2: bestArea / 1e6 };
}

// Split a MultiLineString mesh into LineStrings so tiles stay small and dashes restart cleanly.
function emitMesh(layer, ml, properties) {
  for (const line of ml.coordinates) if (line.length > 1) emit(layer, round({ type: 'LineString', coordinates: line }), properties);
}

// ---------- Counties ----------
const counties = await load('county');
for (const f of counties) f.properties = { kind: 'county', STATEFP: f.properties.STATEFP, COUNTYFP: f.properties.COUNTYFP,
  GEOID: f.properties.GEOID, NAME: f.properties.NAME, NAMELSAD: f.properties.NAMELSAD, STUSPS: f.properties.STUSPS };
const ctopo = topology({ c: { type: 'FeatureCollection', features: counties } });
emitMesh('county_lines', mesh(ctopo, ctopo.objects.c, (a, b) => a !== b && a.properties.STATEFP === b.properties.STATEFP),
  { kind: 'county', minzoom: 6 });
for (const f of counties) {
  const { point, areaKm2 } = labelPoint(f);
  emit('county_labels', round(point), { name: f.properties.NAME, namelsad: f.properties.NAMELSAD, state: f.properties.STUSPS,
    geoid: f.properties.GEOID, area_km2: Math.round(areaKm2), minzoom: areaKm2 > 1500 ? 7 : 8 });
}

// ---------- Municipal (incorporated places + functioning MCDs) ----------
const cousubs = (await load('cousub')).filter((f) => MCD_LSAD.has(f.properties.LSAD));
const places = (await load('place')).filter((f) => !PLACE_EXCLUDE_LSAD.has(f.properties.LSAD));
// A city that is both a place and an MCD would be drawn twice; keep only the MCD copy.
const mcdCityKeys = new Set(cousubs.filter((f) => f.properties.LSAD === '25').map((f) => `${f.properties.STATEFP}|${f.properties.NAME}`));
const placesKept = places.filter((f) => !(f.properties.LSAD === '25' && mcdCityKeys.has(`${f.properties.STATEFP}|${f.properties.NAME}`)));
const muni = [
  ...cousubs.map((f) => ({ ...f, properties: { kind: 'mcd', STATEFP: f.properties.STATEFP, COUNTYFP: f.properties.COUNTYFP,
    LSAD: f.properties.LSAD, NAME: f.properties.NAME, NAMELSAD: f.properties.NAMELSAD, GEOID: f.properties.GEOID } })),
  ...placesKept.map((f) => ({ ...f, properties: { kind: 'place', STATEFP: f.properties.STATEFP, LSAD: f.properties.LSAD,
    NAME: f.properties.NAME, NAMELSAD: f.properties.NAMELSAD, GEOID: f.properties.GEOID } })),
];
const mtopo = topology({ m: { type: 'FeatureCollection', features: muni } });
const keepArc = (a, b) => {
  const pa = a.properties, pb = b.properties;
  if (a === b) return pa.kind === 'place';                       // MCD outer edges are county/state/coast lines
  if (pa.kind === 'mcd' && pb.kind === 'mcd') return pa.STATEFP === pb.STATEFP && pa.COUNTYFP === pb.COUNTYFP;
  return true;
};
emitMesh('municipal_lines', mesh(mtopo, mtopo.objects.m, keepArc), { kind: 'municipal', minzoom: 10 });
for (const f of cousubs) {
  if (!MCD_TOWNSHIP_LSAD.has(f.properties.LSAD)) continue;
  const { point } = labelPoint(f);
  emit('township_labels', round(point), { name: f.properties.NAME, namelsad: f.properties.NAMELSAD, lsad: f.properties.LSAD,
    geoid: f.properties.GEOID, minzoom: 11 });
}

await Promise.all(Object.values(out).map((w) => new Promise((r) => w.end(r))));
const manifest = { generated: new Date().toISOString(), source: `US Census Bureau cartographic boundary files ${YEAR}, 1:500,000`,
  license: 'Public domain (US Government work)', states: STATES ? [...STATES] : 'all', counts };
fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2));
console.log(JSON.stringify(manifest, null, 2));

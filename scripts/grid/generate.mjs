#!/usr/bin/env node
// Homebase coordinate-grid generator.
//
// Produces geographically anchored grid lines and labels as line-delimited GeoJSON
// (one file per tileset layer) for Mapbox Tiling Service or tippecanoe/PMTiles.
//
//   imperial_lines  – mile grid in UTM (NAD83), lines at exact multiples of 1 international
//                     mile (1609.344 m) of UTM easting/northing, clipped to each UTM zone.
//                     Each line carries `level_mi`: the coarsest interval it belongs to
//                     (0.25, 0.5, 1, 5, 10, 25, 50, 100), so a style can show any spacing.
//   usng_lines      – USNG/MGRS grid: 100 km, 10 km and 1 km lines in UTM (NAD83), plus
//                     grid-zone-designation (GZD) boundaries.
//   usng_squares    – one point per 100 km square with its USNG ("16T FQ") and MGRS ("16TFQ") ID.
//   graticule_lines – latitude/longitude lines from 10° down to 1′.
//
// No spacing is approximated with fixed degree steps: every metric line is computed in
// its UTM zone and inverse-projected, with vertices every 5 km (chord error ≈ 4 cm).
//
// Usage: node scripts/grid/generate.mjs [--bbox w,s,e,n] [--preset michigan] [--out build/grid]

import fs from 'node:fs';
import path from 'node:path';
import proj4 from 'proj4';
import mgrsPkg from 'mgrs';
const mgrs = mgrsPkg.forward ? mgrsPkg : mgrsPkg.default;
import * as turf from '@turf/turf';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, arr) => {
  if (a.startsWith('--')) acc.push([a.slice(2), arr[i + 1]]);
  return acc;
}, []));

const PRESETS = JSON.parse(fs.readFileSync(new URL('../../config/extents.json', import.meta.url)));
const preset = PRESETS[args.preset || 'michigan'];
const bbox = args.bbox ? args.bbox.split(',').map(Number) : preset.bbox;
const OUT = args.out || 'build/grid';
fs.mkdirSync(OUT, { recursive: true });

const MILE = 1609.344;
const DENSIFY_M = 5000;
const IMPERIAL_LEVELS = [0.25, 0.5, 1, 5, 10, 25, 50, 100];          // miles
const IMPERIAL_MINZOOM = { 100: 5, 50: 5, 25: 6, 10: 7, 5: 8, 1: 10, 0.5: 11, 0.25: 12 };
const USNG_LEVELS = [100000, 10000, 1000];                            // metres
const USNG_MINZOOM = { 100000: 5, 10000: 8, 1000: 11 };
// Graticule intervals in arc-minutes.
const GRAT_LEVELS = [600, 300, 60, 30, 15, 7.5, 2.5, 1];
const GRAT_MINZOOM = { 600: 0, 300: 2, 60: 4, 30: 6, 15: 7, 7.5: 8, 2.5: 10, 1: 12 };

const writers = {};
const counts = {};
function emit(layer, feature) {
  if (!writers[layer]) writers[layer] = fs.createWriteStream(path.join(OUT, `${layer}.ldgeojson`));
  counts[layer] = (counts[layer] || 0) + 1;
  // tippecanoe honours a per-feature minzoom; MTS recipes read it from properties.minzoom.
  feature.tippecanoe = { minzoom: feature.properties.minzoom };
  writers[layer].write(JSON.stringify(feature) + '\n');
}

const utm = (zone) => `+proj=utm +zone=${zone} +datum=NAD83 +units=m +no_defs`;
const round6 = (c) => [Math.round(c[0] * 1e6) / 1e6, Math.round(c[1] * 1e6) / 1e6];

// UTM zones (and their longitude extents) that intersect the bbox.
function zonesFor([w, , e]) {
  const zones = [];
  for (let z = Math.floor((w + 180) / 6) + 1; z <= Math.floor((e + 180) / 6) + 1; z++) {
    const lon0 = -180 + (z - 1) * 6;
    zones.push({ zone: z, west: Math.max(lon0, w), east: Math.min(lon0 + 6, e) });
  }
  return zones;
}

// Envelope of a lon/lat rectangle in UTM coordinates (sampled along its edges).
function utmEnvelope(zone, [w, s, e, n]) {
  const fwd = (p) => proj4('WGS84', utm(zone), p);
  let minE = Infinity, minN = Infinity, maxE = -Infinity, maxN = -Infinity;
  for (let i = 0; i <= 50; i++) {
    const t = i / 50;
    for (const p of [[w + (e - w) * t, s], [w + (e - w) * t, n], [w, s + (n - s) * t], [e, s + (n - s) * t]]) {
      const [x, y] = fwd(p);
      minE = Math.min(minE, x); maxE = Math.max(maxE, x); minN = Math.min(minN, y); maxN = Math.max(maxN, y);
    }
  }
  return { minE, minN, maxE, maxN };
}

// A straight UTM segment, inverse-projected with vertices every DENSIFY_M, clipped to the zone rectangle.
function utmLine(zone, a, b, clipRect) {
  const inv = (p) => round6(proj4(utm(zone), 'WGS84', p));
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const n = Math.max(1, Math.ceil(len / DENSIFY_M));
  const coords = [];
  for (let i = 0; i <= n; i++) coords.push(inv([a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n]));
  const clipped = turf.bboxClip(turf.lineString(coords), clipRect).geometry;
  if (clipped.type === 'MultiLineString') {
    const parts = clipped.coordinates.filter((c) => c.length > 1);
    if (!parts.length) return null;
    return parts.length === 1 ? { type: 'LineString', coordinates: parts[0] } : { type: 'MultiLineString', coordinates: parts };
  }
  return clipped.coordinates.length > 1 ? clipped : null;
}

const levelOf = (k, unitsPerLevel, levels) => {
  for (let i = levels.length - 1; i >= 0; i--) if (k % unitsPerLevel[i] === 0) return levels[i];
  return levels[0];
};

// ---------- Imperial mile grid (UTM-anchored) ----------
function imperial({ zone, west, east }) {
  const rect = [west, bbox[1], east, bbox[3]];
  const env = utmEnvelope(zone, rect);
  const q = MILE / 4;                                           // quarter-mile step
  const units = IMPERIAL_LEVELS.map((l) => Math.round(l * 4)); // in quarter-miles
  for (let k = Math.ceil(env.minE / q); k * q <= env.maxE; k++) {
    const E = k * q, level = levelOf(k, units, IMPERIAL_LEVELS);
    const geom = utmLine(zone, [E, env.minN], [E, env.maxN], rect);
    if (geom) emit('imperial_lines', { type: 'Feature', geometry: geom, properties: {
      axis: 'easting', zone, level_mi: level, value_mi: k / 4, label: `${(k / 4).toFixed(k % 4 ? 2 : 0)} mi E`, minzoom: IMPERIAL_MINZOOM[level] } });
  }
  for (let k = Math.ceil(env.minN / q); k * q <= env.maxN; k++) {
    const N = k * q, level = levelOf(k, units, IMPERIAL_LEVELS);
    const geom = utmLine(zone, [env.minE, N], [env.maxE, N], rect);
    if (geom) emit('imperial_lines', { type: 'Feature', geometry: geom, properties: {
      axis: 'northing', zone, level_mi: level, value_mi: k / 4, label: `${(k / 4).toFixed(k % 4 ? 2 : 0)} mi N`, minzoom: IMPERIAL_MINZOOM[level] } });
  }
}

// ---------- USNG / MGRS ----------
function usng({ zone, west, east }) {
  const rect = [west, bbox[1], east, bbox[3]];
  const env = utmEnvelope(zone, rect);
  const step = 1000;
  const units = [100, 10, 1];
  const levelsAsc = [1000, 10000, 100000];
  for (const axis of ['easting', 'northing']) {
    const [lo, hi] = axis === 'easting' ? [env.minE, env.maxE] : [env.minN, env.maxN];
    for (let k = Math.ceil(lo / step); k * step <= hi; k++) {
      const v = k * step;
      const level = levelOf(k, [1, 10, 100], levelsAsc);
      const geom = axis === 'easting' ? utmLine(zone, [v, env.minN], [v, env.maxN], rect) : utmLine(zone, [env.minE, v], [env.maxE, v], rect);
      if (!geom) continue;
      const within = Math.floor((v % 100000) / 1000);           // km within the 100 km square
      emit('usng_lines', { type: 'Feature', geometry: geom, properties: {
        axis, zone, level_m: level, value_m: v, label: String(within).padStart(2, '0'), minzoom: USNG_MINZOOM[level] } });
    }
  }
  // 100 km square IDs
  for (let e0 = Math.floor(env.minE / 1e5) * 1e5; e0 < env.maxE; e0 += 1e5) {
    for (let n0 = Math.floor(env.minN / 1e5) * 1e5; n0 < env.maxN; n0 += 1e5) {
      const inv = (p) => proj4(utm(zone), 'WGS84', p);
      const ring = [[e0, n0], [e0 + 1e5, n0], [e0 + 1e5, n0 + 1e5], [e0, n0 + 1e5], [e0, n0]].map(inv);
      const clipped = turf.bboxClip(turf.polygon([ring]), rect);
      if (!clipped.geometry.coordinates.length || !clipped.geometry.coordinates[0].length) continue;
      if (turf.area(clipped) < 4e8) continue;                   // skip slivers < 400 km²
      const c = turf.centerOfMass(clipped).geometry.coordinates;
      const id = mgrs.forward(c, 0);                             // e.g. "16TFQ"
      const gzd = id.slice(0, -2), sq = id.slice(-2);
      emit('usng_squares', { type: 'Feature', geometry: { type: 'Point', coordinates: round6(c) }, properties: {
        zone, gzd, square: sq, usng: `${gzd} ${sq}`, mgrs: `${gzd}${sq}`, minzoom: 6 } });
    }
  }
}

// GZD boundaries: UTM zone meridians and 8° latitude bands.
function gzd() {
  const [w, s, e, n] = bbox;
  for (let lon = Math.ceil((w + 180) / 6) * 6 - 180; lon <= e; lon += 6)
    emit('usng_lines', { type: 'Feature', geometry: { type: 'LineString', coordinates: [[lon, s], [lon, n]] },
      properties: { axis: 'gzd', level_m: 1000000, label: '', minzoom: 3 } });
  for (let lat = Math.ceil((s + 80) / 8) * 8 - 80; lat <= n; lat += 8)
    emit('usng_lines', { type: 'Feature', geometry: { type: 'LineString', coordinates: [[w, lat], [e, lat]] },
      properties: { axis: 'gzd', level_m: 1000000, label: '', minzoom: 3 } });
}

// ---------- Graticule ----------
const dms = (deg, pos, neg) => {
  const h = deg < 0 ? neg : pos, a = Math.abs(deg);
  let d = Math.floor(a + 1e-9), m = Math.round((a - d) * 60 * 10) / 10;
  if (m >= 60) { d += 1; m = 0; }
  return m ? `${d}°${String(m).replace(/\.0$/, '')}′${h}` : `${d}°${h}`;
};
// Intervals are not nested (2.5′ is not a multiple of 1′), so lines are generated on a 0.5′
// lattice and kept only where some interval divides them. The style selects a spacing with an
// exact modulo test on `minutes`, never by "level ≥ x".
function graticule(extent, levels, skipEvery = null) {
  const [w, s, e, n] = extent;
  const STEP = 0.5;
  for (const axis of ['lon', 'lat']) {
    const [lo, hi] = axis === 'lon' ? [w, e] : [s, n];
    for (let k = Math.ceil(lo * 60 / STEP); k * STEP / 60 <= hi + 1e-9; k++) {
      const minutes = k * STEP;
      // levels are coarse→fine, so the first divisor found is the coarsest interval this line belongs to.
      const level = levels.find((l) => Math.abs(minutes / l - Math.round(minutes / l)) < 1e-9);
      if (level === undefined) continue;
      if (skipEvery && Math.abs(minutes / skipEvery - Math.round(minutes / skipEvery)) < 1e-9) continue; // drawn by the global pass
      const v = minutes / 60;
      const coords = axis === 'lon' ? [[v, s], [v, n]] : [[w, v], [e, v]];
      // Parallels are straight in Web Mercator; meridians are straight in any cylindrical projection.
      emit('graticule_lines', { type: 'Feature', geometry: { type: 'LineString', coordinates: coords }, properties: {
        axis, level_min: level, minutes: Math.round(minutes * 2) / 2, value_deg: Math.round(v * 1e6) / 1e6,
        label: axis === 'lon' ? dms(v, 'E', 'W') : dms(v, 'N', 'S'), minzoom: GRAT_MINZOOM[level] } });
    }
  }
}

const zones = zonesFor(bbox);
for (const z of zones) { imperial(z); usng(z); }
gzd();
// Global coarse graticule (10°, 5°, 1°) plus fine levels inside the extent.
graticule([-180, -85, 180, 85], [600, 300, 60]);
graticule(bbox, GRAT_LEVELS.filter((l) => l < 60), 60);

await Promise.all(Object.values(writers).map((w) => new Promise((r) => w.end(r))));
const manifest = { generated: new Date().toISOString(), bbox, preset: args.bbox ? null : (args.preset || 'michigan'),
  datum: 'NAD83 (UTM) / WGS84 (graticule)', zones: zones.map((z) => z.zone), counts };
fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2));
console.log(JSON.stringify(manifest, null, 2));

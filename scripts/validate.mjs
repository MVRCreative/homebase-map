#!/usr/bin/env node
// Validate a built style: Mapbox style-spec, MapLibre spec (static build), and Homebase invariants.
//   node scripts/validate.mjs [build/homebase-topographic.mapbox.json]
// Exits non-zero on any error. Writes build/validation-report.json.
import fs from 'node:fs';
import * as mbSpec from '@mapbox/mapbox-gl-style-spec';
import * as mlSpec from '@maplibre/maplibre-gl-style-spec';

const file = process.argv[2] || 'build/homebase-topographic.mapbox.json';
const style = JSON.parse(fs.readFileSync(file, 'utf8'));
const base = JSON.parse(fs.readFileSync('vendor/mapbox-outdoors-v12.json', 'utf8'));
const errors = [], warnings = [], info = [];

// 1. Mapbox style specification (expressions, property types, config references)
for (const e of mbSpec.validate(style)) errors.push(`mapbox-spec: ${e.message}`);

// 2. MapLibre spec on the static build (portability report — warnings only, Mapbox-only
//    properties inherited from Outdoors are expected until the offline adapter exists)
const staticFile = file.replace(/\.json$/, '.static.json');
if (fs.existsSync(staticFile)) {
  const ml = mlSpec.validateStyleMin(JSON.parse(fs.readFileSync(staticFile, 'utf8')));
  const hb = ml.filter((e) => /hb-/.test(e.message));
  hb.forEach((e) => errors.push(`maplibre-spec (Homebase layer): ${e.message}`));
  info.push(`maplibre-spec: ${ml.length} issue(s), ${hb.length} in Homebase-added layers`);
}

// 3. No base feature removed; base layers keep their source/source-layer/type
const ids = new Map(style.layers.map((l, i) => [l.id, i]));
for (const b of base.layers) {
  const l = style.layers[ids.get(b.id)];
  if (!l) { errors.push(`base layer removed: ${b.id}`); continue; }
  for (const k of ['type', 'source', 'source-layer']) if (l[k] !== b[k]) errors.push(`base layer ${b.id}: ${k} changed (${b[k]} → ${l[k]})`);
  if (l.layout?.visibility === 'none' && b.layout?.visibility !== 'none') info.push(`hidden by design: ${b.id}`);
}

// 4. Sources, source-layers and config keys referenced by added layers exist
const manifests = {
  'hb-grid': 'build/grid/manifest.json',
  'hb-boundaries': 'build/boundaries/manifest.json',
};
for (const l of style.layers.filter((x) => x.id.startsWith('hb-'))) {
  if (!style.sources[l.source]) errors.push(`${l.id}: unknown source ${l.source}`);
  const m = manifests[l.source];
  if (m && fs.existsSync(m)) {
    const counts = JSON.parse(fs.readFileSync(m, 'utf8')).counts;
    if (!counts[l['source-layer']]) errors.push(`${l.id}: source-layer ${l['source-layer']} not produced by ${m}`);
  }
}
const configKeys = new Set();
JSON.stringify(style.layers, (k, v) => { if (Array.isArray(v) && v[0] === 'config') configKeys.add(v[1]); return v; });
for (const k of configKeys) if (!style.schema?.[k]) errors.push(`config key used but not in schema: ${k}`);

// 5. Layer order: fills < lines < labels; grids above roads/admin and below every label
const firstSymbol = style.layers.findIndex((l) => l.id === 'contour-label'); // bottom of the label stack
const order = (id) => ids.get(id);
const expectBelow = (a, b) => { if (!(order(a) < order(b))) errors.push(`order: ${a} must be below ${b}`); };
for (const l of style.layers) if (l.id.startsWith('hb-grid') && l.type === 'line' && order(l.id) > firstSymbol) errors.push(`order: ${l.id} above first label`);
expectBelow('water', 'hb-hillshade');
expectBelow('hb-hillshade', 'contour-line');
expectBelow('contour-line', 'hb-contour-index');
expectBelow('hb-county-line', 'admin-1-boundary');
expectBelow('hb-municipal-line', 'hb-county-line');
expectBelow('road-minor', 'hb-road-unpaved');
expectBelow('hb-road-unpaved', 'bridge-minor');
expectBelow('hb-county-label', 'settlement-subdivision-label');
expectBelow('hb-grid-usng-label', 'poi-label');

// 5b. Overlay kit validates against the spec when attached to this style
const { overlayDefinitions, attachOverlays } = await import('../overlays/overlays.mjs');
const tokens = JSON.parse(fs.readFileSync('design/tokens.json', 'utf8'));
const withOverlays = attachOverlays(style, overlayDefinitions(tokens));
for (const e of mbSpec.validate(withOverlays)) errors.push(`overlay kit: ${e.message}`);
info.push(`overlay kit: ${overlayDefinitions(tokens).layers.length} layers in ${Object.keys(overlayDefinitions(tokens).sources).length} sources validated`);

// 6. Root: 2D print defaults
if (style.projection?.name !== 'mercator') errors.push('projection is not mercator');
if (style.pitch !== 0 || style.bearing !== 0) errors.push('pitch/bearing not zero');
if (style.fog || style.terrain) errors.push('fog/terrain present');
if (style.layers.some((l) => l.type === 'fill-extrusion' && l.layout?.visibility !== 'none')) errors.push('visible 3D extrusion layer');
if (!String(style.glyphs || '').endsWith('.pbf')) errors.push('glyphs URL must end in .pbf or labels cannot load');

// 7. Zoom ranges sane
for (const l of style.layers) if (l.minzoom !== undefined && l.maxzoom !== undefined && l.minzoom >= l.maxzoom) errors.push(`${l.id}: minzoom ≥ maxzoom`);

// 8. No secrets in the style
if (/sk\.[A-Za-z0-9]/.test(JSON.stringify(style))) errors.push('secret token found in style');

const report = { file, layers: style.layers.length, added: style.layers.filter((l) => l.id.startsWith('hb-')).map((l) => l.id), errors, warnings, info };
fs.writeFileSync('build/validation-report.json', JSON.stringify(report, null, 2));
console.log(`${file}: ${style.layers.length} layers, ${report.added.length} Homebase layers`);
info.forEach((m) => console.log('  info  ' + m));
warnings.forEach((m) => console.log('  warn  ' + m));
errors.forEach((m) => console.log('  ERROR ' + m));
console.log(errors.length ? `✗ ${errors.length} error(s)` : '✓ valid');
process.exit(errors.length ? 1 : 0);

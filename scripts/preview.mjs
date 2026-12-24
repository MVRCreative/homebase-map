#!/usr/bin/env node
// Local preview API. Serves the built Homebase style and, until tilesets are published,
// viewport-filtered grid and boundary GeoJSON from build/. Only a public token (pk.) is
// ever returned, and only from /session.json. This module does not call the Mapbox API
// and does not publish styles.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { GROUPS } from '../overlays/overlays.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOST = '127.0.0.1';
const PORT = Number(process.env.PORT || 4173);
const FEATURE_LIMIT = 25000;
const LAYERS = {
  grid: ['imperial_lines', 'usng_lines', 'usng_squares', 'graticule_lines'],
  boundaries: ['county_lines', 'county_labels', 'municipal_lines', 'township_labels'],
};

const fromRoot = (...parts) => path.join(repoRoot, ...parts);

function readDotEnv() {
  const file = fromRoot('.env');
  const out = {};
  if (!fs.existsSync(file)) return out;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!match) continue;
    out[match[1]] = match[2].replace(/^['"]|['"]$/g, '');
  }
  return out;
}

// Accept only a real public token. A secret token in the public slot is refused.
export function acceptPublicToken(value) {
  if (typeof value !== 'string') return '';
  const token = value.trim();
  if (!token.startsWith('pk.') || token.includes('your-public-token')) return '';
  return token;
}

function credentials() {
  const env = readDotEnv();
  const secret = process.env.MAPBOX_SECRET_TOKEN || env.MAPBOX_SECRET_TOKEN || '';
  return {
    publicToken: acceptPublicToken(process.env.MAPBOX_PUBLIC_TOKEN || env.MAPBOX_PUBLIC_TOKEN),
    secretReady: secret.startsWith('sk.') && !secret.includes('your-secret-token'),
  };
}

function michiganView() {
  const extent = JSON.parse(fs.readFileSync(fromRoot('config/extents.json'), 'utf8')).michigan;
  const [west, south, east, north] = extent.bbox;
  return { bbox: extent.bbox, center: [(west + east) / 2, (south + north) / 2] };
}

export function previewStatus() {
  const creds = credentials();
  return {
    vendor: fs.existsSync(fromRoot('vendor/mapbox-outdoors-v12.json')),
    style: fs.existsSync(fromRoot('build/homebase-topographic.mapbox.json')),
    publicToken: creds.publicToken.length > 0,
    secretToken: creds.secretReady,
    grid: fs.existsSync(fromRoot('build/grid/manifest.json')),
    boundaries: fs.existsSync(fromRoot('build/boundaries/manifest.json')),
    michigan: michiganView(),
    overlays: Object.entries(GROUPS).map(([id, group]) => ({ id, label: group.label, generated: false })),
  };
}

function localize(style) {
  const sources = [];
  for (const [kind, layers] of Object.entries(LAYERS)) {
    const sourceId = kind === 'grid' ? 'hb-grid' : 'hb-boundaries';
    for (const layer of style.layers) {
      if (layer.source !== sourceId || !layer['source-layer']) continue;
      const id = `${sourceId}__${layer['source-layer']}`;
      if (!style.sources[id]) {
        style.sources[id] = { type: 'geojson', data: { type: 'FeatureCollection', features: [] } };
        sources.push({ id, kind, layer: layer['source-layer'] });
      }
      layer.source = id;
      delete layer['source-layer'];
    }
    delete style.sources[sourceId];
  }
  style.metadata = { ...(style.metadata || {}), 'homebase:preview': { sources } };
  return style;
}

export function localizeStyle(style) {
  return localize(JSON.parse(JSON.stringify(style)));
}

const cache = new Map();
function loadFeatures(file) {
  const stat = fs.statSync(file);
  const hit = cache.get(file);
  if (hit && hit.mtime === stat.mtimeMs) return hit.features;
  const features = [];
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line) continue;
    const feature = JSON.parse(line);
    feature.bbox = bboxOf(feature.geometry);
    delete feature.tippecanoe;
    features.push(feature);
  }
  cache.set(file, { mtime: stat.mtimeMs, features });
  return features;
}

function bboxOf(geometry) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const walk = (coords) => {
    if (typeof coords?.[0] === 'number') {
      minX = Math.min(minX, coords[0]); minY = Math.min(minY, coords[1]);
      maxX = Math.max(maxX, coords[0]); maxY = Math.max(maxY, coords[1]);
      return;
    }
    for (const coord of coords || []) walk(coord);
  };
  walk(geometry?.coordinates);
  return [minX, minY, maxX, maxY];
}

function intersects(a, b) {
  return a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
}

function queryData(kind, layer, search) {
  const params = new URLSearchParams(search);
  const bbox = (params.get('bbox') || '').split(',').map(Number);
  const zoom = Number(params.get('zoom') || 6);
  if (bbox.length !== 4 || bbox.some((n) => !Number.isFinite(n))) {
    return { status: 400, body: { error: 'bbox=w,s,e,n required' } };
  }
  const file = fromRoot('build', kind, `${layer}.ldgeojson`);
  if (!fs.existsSync(file)) {
    return { status: 200, body: { type: 'FeatureCollection', features: [], warning: `${kind}/${layer} has not been generated` } };
  }
  let features = loadFeatures(file).filter((feature) => (feature.properties?.minzoom ?? 0) <= zoom + 0.01 && intersects(feature.bbox, bbox));
  let truncated = false;
  if (features.length > FEATURE_LIMIT) {
    truncated = true;
    features = features.slice(0, FEATURE_LIMIT);
  }
  return {
    status: 200,
    body: {
      type: 'FeatureCollection',
      features: features.map(({ bbox: _bbox, ...feature }) => feature),
      truncated,
    },
  };
}

export function dispatch(url) {
  if (url.pathname === '/session.json') {
    return { status: 200, type: 'application/json', body: { publicToken: credentials().publicToken } };
  }
  if (url.pathname === '/status') {
    return { status: 200, type: 'application/json', body: previewStatus() };
  }
  if (url.pathname === '/style.json') {
    const file = fromRoot('build/homebase-topographic.mapbox.json');
    if (!fs.existsSync(file)) {
      return { status: 404, type: 'application/json', body: { error: 'Style is not built. Run npm run fetch && npm run check.' } };
    }
    const style = JSON.parse(fs.readFileSync(file, 'utf8'));
    const body = url.searchParams.get('data') === 'mapbox' ? style : localize(style);
    return { status: 200, type: 'application/json', body };
  }
  const data = url.pathname.match(/^\/data\/(grid|boundaries)\/([a-z_]+)$/);
  if (data) {
    const kind = data[1];
    const layer = data[2];
    if (!LAYERS[kind].includes(layer)) return { status: 404, type: 'application/json', body: { error: 'unknown layer' } };
    const result = queryData(kind, layer, url.search);
    return { status: result.status, type: 'application/json', body: result.body };
  }
  return null;
}

function redact(value) {
  return String(value).replace(/sk\.[A-Za-z0-9._-]+/g, 'sk.***').replace(/pk\.[A-Za-z0-9._-]+/g, 'pk.***');
}

function send(res, status, body, type = 'application/json') {
  const payload = type === 'application/json' ? JSON.stringify(body) : body;
  res.writeHead(status, {
    'Content-Type': type,
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(payload),
  });
  res.end(payload);
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const server = http.createServer((req, res) => {
    try {
      const url = new URL(req.url || '/', `http://${HOST}`);
      const result = dispatch(url);
      if (result) return send(res, result.status, result.body, result.type);
      send(res, 404, 'The preview UI is served by Vite. Run npm run dev.\n', 'text/plain; charset=utf-8');
    } catch (error) {
      send(res, 500, { error: redact(error.message || error) });
    }
  });
  server.listen(PORT, HOST, () => {
    const status = previewStatus();
    console.log(`Homebase preview API  http://${HOST}:${PORT}`);
    console.log('The map UI is `npm run dev` (Vite). This process serves /style.json, /status, and /data only.');
    console.log(`style ${status.style ? 'built' : 'missing'}  vendor ${status.vendor ? 'pinned' : 'missing'}  public token ${status.publicToken ? 'set' : 'missing'}  secret token ${status.secretToken ? 'set (not served)' : 'missing'}`);
    console.log(`grid ${status.grid ? 'generated' : 'not generated'}  boundaries ${status.boundaries ? 'generated' : 'not generated'}`);
  });
}

export { repoRoot };

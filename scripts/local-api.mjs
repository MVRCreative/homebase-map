// Local design and coverage API. Writes tokens and private station files on this machine.
// It never calls Mapbox and never publishes a style.
import fs from 'node:fs';
import path from 'node:path';
import { applyHomebase } from '../design/homebase.mjs';
import { validateStation, validateObservation, stationFeature, observationFeature } from '../coverage/model.mjs';
import { validateWaypoint, waypointFeature } from '../places/waypoints.mjs';
import { objectiveFeature, recordsFromBody, validateObjective } from '../places/objectives.mjs';
import { alertCollection, isStale, selectAlerts } from '../advisories/nws.mjs';
import { loadEnv } from './lib/mapbox.mjs';
import { localizeStyle, repoRoot } from './preview.mjs';

const fromRoot = (...parts) => path.join(repoRoot, ...parts);
const TOKEN_FILE = fromRoot('design/tokens.json');
const BASELINE_FILE = fromRoot('design/baselines/working.json');
const PRESET_DIR = fromRoot('design/presets');
const PRIVATE_STATIONS = fromRoot('data/private/stations.geojson');
const PRIVATE_OBSERVATIONS = fromRoot('data/private/observations.geojson');
const PRIVATE_WAYPOINTS = fromRoot('data/private/waypoints.geojson');
const OPENOPS_OBJECTIVES = fromRoot('data/openops/objectives.geojson');
const REGISTRY_FILE = fromRoot('data/registry.json');
const PUBLIC_SERVICES = fromRoot('data/public/services-mi.geojson');
const PUBLIC_STATIONS = fromRoot('data/public/noaa-nwr-mi.geojson');
const ALERT_CACHE = fromRoot('data/raw/nws-alerts-mi.json');
const NWS_ALERTS = 'https://api.weather.gov/alerts/active?area=MI';
const NWS_AGENT = 'Homebase/0.2 (local preparedness map; https://github.com/MVRCreative/homebase-map)';

let vendorCache;

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

export function tokenShapeError(tokens) {
  if (!tokens || typeof tokens !== 'object' || Array.isArray(tokens)) return 'Design tokens must be a JSON object.';
  if (!tokens.color?.land || !tokens.font?.regular || !tokens.size) return 'Design tokens are missing color, font, or size.';
  return '';
}

function hostedRuntime(context = {}) {
  return Boolean(context.hosted || process.env.VERCEL);
}

function ensureBaseline() {
  if (process.env.VERCEL) return;
  if (!fs.existsSync(BASELINE_FILE) && fs.existsSync(TOKEN_FILE)) {
    fs.mkdirSync(path.dirname(BASELINE_FILE), { recursive: true });
    fs.copyFileSync(TOKEN_FILE, BASELINE_FILE);
  }
}

function presetSlug(name) {
  return String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
}

function buildStyle(tokens) {
  if (!vendorCache) {
    const vendor = fromRoot('vendor/mapbox-outdoors-v12.json');
    if (!fs.existsSync(vendor)) throw new Error('The Outdoors base style is not pinned. Run npm run fetch.');
    vendorCache = readJson(vendor);
  }
  const env = loadEnv();
  const provider = JSON.parse(fs.readFileSync(fromRoot('providers/mapbox.json'), 'utf8').replaceAll('${MAPBOX_USERNAME}', env.username || 'USERNAME'));
  const zoom = readJson(fromRoot('config/zoom.json'));
  return localizeStyle(applyHomebase(vendorCache, { tokens, provider, zoom, mode: 'config' }));
}

function readCollection(file) {
  if (!fs.existsSync(file)) return { type: 'FeatureCollection', features: [] };
  const parsed = readJson(file);
  if (parsed?.type !== 'FeatureCollection' || !Array.isArray(parsed.features)) return { type: 'FeatureCollection', features: [] };
  return parsed;
}

function collectionFromBody(body, validate, toFeature) {
  const records = Array.isArray(body?.records) ? body.records : [];
  const features = [];
  const errors = [];
  records.forEach((record, index) => {
    const result = validate(record);
    if (!result.ok) errors.push(`Record ${index + 1}: ${result.errors[0]}`);
    else features.push(toFeature(result.station || result.observation || result.waypoint));
  });
  return { errors, collection: { type: 'FeatureCollection', features } };
}

export function isLoopbackAddress(address) {
  const value = String(address || '');
  return value === '127.0.0.1' || value === '::1' || value === '::ffff:127.0.0.1';
}

export function handleLocalApi(method, pathname, body, context = {}) {
  const write = method !== 'GET' && method !== 'HEAD';
  const hosted = hostedRuntime(context);
  if (write && hosted) {
    return { status: 403, body: { error: 'Writes are not available on the public host.' } };
  }
  if (write && context.remoteAddress && !isLoopbackAddress(context.remoteAddress)) {
    return { status: 403, body: { error: 'Writes are allowed only from this computer.' } };
  }
  if (hosted && (pathname.startsWith('/api/coverage/') || pathname.startsWith('/api/waypoints'))) {
    if (pathname === '/api/coverage/stations' && method === 'GET') {
      return { status: 200, body: { stations: { type: 'FeatureCollection', features: [] }, observations: { type: 'FeatureCollection', features: [] } } };
    }
    if (pathname === '/api/waypoints' && method === 'GET') {
      return { status: 200, body: { waypoints: { type: 'FeatureCollection', features: [] } } };
    }
    return { status: 403, body: { error: 'Private Homebase records stay off the public host.' } };
  }
  ensureBaseline();
  if (pathname === '/api/design/tokens' && method === 'GET') {
    return { status: 200, body: { tokens: readJson(TOKEN_FILE), baseline: readJson(BASELINE_FILE) } };
  }
  if (pathname === '/api/design/baseline' && method === 'GET') {
    return { status: 200, body: { tokens: readJson(BASELINE_FILE) } };
  }
  if (pathname === '/api/design/preview' && method === 'POST') {
    const error = tokenShapeError(body?.tokens);
    if (error) return { status: 400, body: { error } };
    return { status: 200, body: { style: buildStyle(body.tokens) } };
  }
  if (pathname === '/api/design/tokens' && method === 'POST') {
    const error = tokenShapeError(body?.tokens);
    if (error) return { status: 400, body: { error } };
    writeJson(TOKEN_FILE, body.tokens);
    return { status: 200, body: { ok: true, file: 'design/tokens.json' } };
  }
  if (pathname === '/api/design/presets' && method === 'GET') {
    const presets = fs.existsSync(PRESET_DIR)
      ? fs.readdirSync(PRESET_DIR).filter((name) => name.endsWith('.json')).map((name) => name.replace(/\.json$/, ''))
      : [];
    return { status: 200, body: { presets } };
  }
  if (pathname === '/api/design/presets' && method === 'POST') {
    const slug = presetSlug(body?.name);
    const error = tokenShapeError(body?.tokens);
    if (!slug) return { status: 400, body: { error: 'Name the preset with letters or numbers.' } };
    if (error) return { status: 400, body: { error } };
    const file = path.join(PRESET_DIR, `${slug}.json`);
    if (path.dirname(file) !== PRESET_DIR) return { status: 400, body: { error: 'Preset name is not valid.' } };
    writeJson(file, { name: String(body.name).slice(0, 80), tokens: body.tokens });
    return { status: 200, body: { ok: true, id: slug } };
  }
  const preset = pathname.match(/^\/api\/design\/presets\/([a-z0-9-]{1,40})$/);
  if (preset && method === 'GET') {
    const file = path.join(PRESET_DIR, `${preset[1]}.json`);
    if (!file.startsWith(PRESET_DIR) || !fs.existsSync(file)) return { status: 404, body: { error: 'Preset not found.' } };
    return { status: 200, body: readJson(file) };
  }
  if (pathname === '/api/coverage/stations' && method === 'GET') {
    return { status: 200, body: { stations: readCollection(PRIVATE_STATIONS), observations: readCollection(PRIVATE_OBSERVATIONS) } };
  }
  if (pathname === '/api/coverage/stations' && method === 'PUT') {
    const stations = collectionFromBody(body?.stations, validateStation, stationFeature);
    const observations = collectionFromBody(body?.observations, validateObservation, observationFeature);
    const errors = [...stations.errors, ...observations.errors];
    if (errors.length) return { status: 400, body: { error: errors[0], errors } };
    writeJson(PRIVATE_STATIONS, stations.collection);
    writeJson(PRIVATE_OBSERVATIONS, observations.collection);
    return { status: 200, body: { ok: true } };
  }
  if (pathname === '/api/data/registry' && method === 'GET') {
    return { status: 200, body: fs.existsSync(REGISTRY_FILE) ? readJson(REGISTRY_FILE) : { updated_at: null, datasets: [] } };
  }
  if (pathname === '/api/data/services' && method === 'GET') {
    return { status: 200, body: readCollection(PUBLIC_SERVICES) };
  }
  if (pathname === '/api/data/stations' && method === 'GET') {
    return { status: 200, body: readCollection(PUBLIC_STATIONS) };
  }
  if (pathname === '/api/waypoints' && method === 'GET') {
    return { status: 200, body: { waypoints: readCollection(PRIVATE_WAYPOINTS) } };
  }
  if (pathname === '/api/waypoints' && method === 'PUT') {
    const waypoints = collectionFromBody(body?.waypoints, validateWaypoint, waypointFeature);
    if (waypoints.errors.length) return { status: 400, body: { error: waypoints.errors[0], errors: waypoints.errors } };
    writeJson(PRIVATE_WAYPOINTS, waypoints.collection);
    return { status: 200, body: { ok: true } };
  }
  if (pathname === '/api/objectives' && method === 'GET') {
    return { status: 200, body: { objectives: readCollection(OPENOPS_OBJECTIVES) } };
  }
  if (pathname === '/api/objectives' && method === 'PUT') {
    const records = recordsFromBody(body);
    const features = [];
    const errors = [];
    records.forEach((record, index) => {
      const result = validateObjective(record);
      if (!result.ok) errors.push(`Record ${index + 1}: ${result.errors[0]}`);
      else features.push(objectiveFeature(result.objective));
    });
    if (errors.length) return { status: 400, body: { error: errors[0], errors } };
    writeJson(OPENOPS_OBJECTIVES, { type: 'FeatureCollection', features });
    return { status: 200, body: { ok: true } };
  }
  return null;
}

export async function handleAdvisories(force) {
  const cached = fs.existsSync(ALERT_CACHE) ? readJson(ALERT_CACHE) : null;
  if (cached && !force && !isStale(cached.fetched_at)) {
    return { status: 200, body: { ...cached, stale: false, unavailable: false } };
  }
  try {
    const response = await fetch(NWS_ALERTS, { headers: { 'User-Agent': NWS_AGENT, Accept: 'application/geo+json' } });
    if (!response.ok) throw new Error(`National Weather Service returned ${response.status}`);
    const payload = await response.json();
    const alerts = selectAlerts(payload);
    const body = {
      fetched_at: new Date().toISOString(),
      alerts,
      collection: alertCollection(alerts),
      stale: false,
      unavailable: false,
    };
    try { writeJson(ALERT_CACHE, body); } catch { /* Hosted runtimes may not keep a local cache. */ }
    return { status: 200, body };
  } catch (error) {
    if (cached) {
      return { status: 200, body: { ...cached, stale: true, unavailable: false, warning: 'Saved copy. This does not represent current emergency conditions.' } };
    }
    return { status: 200, body: { fetched_at: null, alerts: [], collection: { type: 'FeatureCollection', features: [] }, stale: true, unavailable: true, warning: `Weather alerts are unavailable. ${error.message}` } };
  }
}

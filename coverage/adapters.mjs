// Authorized-file imports. These functions do not download directories and do not geocode a city.
import { providerById } from '../data/providers.mjs';
import { fromDirectoryRecord, validateStation } from './model.mjs';

const HEADER = {
  callsign: ['callsign', 'call', 'call sign', 'station call'],
  name: ['name', 'station', 'repeater'],
  latitude: ['latitude', 'lat'],
  longitude: ['longitude', 'lon', 'lng', 'long'],
  frequency: ['frequency', 'freq', 'output', 'output mhz', 'output_mhz'],
  input_mhz: ['input', 'input mhz', 'input_mhz'],
  tone: ['tone', 'pl', 'ctcss', 'access tone'],
  city: ['city', 'location', 'nearest city'],
  mode: ['mode', 'emission'],
  channel: ['channel'],
  status: ['status'],
  notes: ['notes', 'features'],
  radius_m: ['radius_m', 'coverage_radius_m'],
};

export function importAuthorizedFile(providerId, text, options = {}) {
  const provider = providerById(providerId);
  if (!provider || (provider.access !== 'authorized-file' && provider.access !== 'user')) {
    return { ok: false, errors: ['Choose a file source. Public datasets are loaded by npm run data:public.'], stations: [], polygons: [] };
  }
  if (provider.access === 'authorized-file' && options.permitted !== true) {
    return { ok: false, errors: ['Confirm that you have permission to keep this file on this computer.'], stations: [], polygons: [] };
  }
  if (provider.category === 'meshtastic' && options.authorized !== true) {
    return { ok: false, errors: ['Meshtastic nodes are imported only when you confirm each one is authorized.'], stations: [], polygons: [] };
  }
  if (provider.id === 'operator-coverage') {
    return importPolygons(text, provider);
  }
  return importStations(text, provider);
}

function importPolygons(text, provider) {
  let geo;
  try {
    geo = JSON.parse(String(text || ''));
  } catch {
    return { ok: false, errors: ['Operator coverage must be GeoJSON.'], stations: [], polygons: [] };
  }
  const features = geo?.type === 'FeatureCollection' ? geo.features : geo?.type === 'Feature' ? [geo] : [];
  const polygons = [];
  const errors = [];
  for (const feature of features) {
    const kind = feature?.geometry?.type;
    if (kind !== 'Polygon' && kind !== 'MultiPolygon') {
      errors.push('Skipped a feature that is not a polygon.');
      continue;
    }
    polygons.push({
      type: 'Feature',
      geometry: feature.geometry,
      properties: {
        feature_kind: 'coverage',
        coverage_kind: 'published',
        provider: provider.id,
        source: textOf(feature.properties?.source) || provider.source,
        name: textOf(feature.properties?.name),
        category: feature.properties?.category,
        disclaimer: 'Operator-published coverage. Homebase did not calculate this area.',
        redistributable: false,
        visibility: 'private',
      },
    });
  }
  if (!polygons.length) return { ok: false, errors: errors.length ? errors : ['No coverage polygons were found.'], stations: [], polygons: [] };
  return { ok: true, errors, stations: [], polygons };
}

function importStations(text, provider) {
  const rows = rowsFrom(text);
  if (!rows.length) return { ok: false, errors: ['The file has no records.'], stations: [], polygons: [] };
  const stations = [];
  const errors = [];
  const seen = new Set();
  rows.forEach((row, index) => {
    const record = mapRow(row);
    if (record.latitude == null || record.longitude == null) {
      errors.push(`Row ${index + 1} has no coordinates. A city is not turned into a point.`);
      return;
    }
    const directory = fromDirectoryRecord({
      ...record,
      category: provider.category,
      id: stableId(provider.id, record),
    }, provider.source);
    if (!directory.ok) {
      errors.push(`Row ${index + 1}: ${directory.error}`);
      return;
    }
    const station = directory.station;
    station.provider = provider.id;
    station.redistributable = false;
    station.visibility = 'private';
    station.fetched_at = new Date().toISOString().slice(0, 10);
    if (provider.category === 'meshtastic') station.authorized = true;
    delete station.planning_radius_m;
    const checked = validateStation(station);
    if (!checked.ok) {
      errors.push(`Row ${index + 1}: ${checked.errors[0]}`);
      return;
    }
    if (seen.has(checked.station.id)) return;
    seen.add(checked.station.id);
    stations.push(checked.station);
  });
  if (!stations.length) return { ok: false, errors: errors.length ? errors : ['No stations with coordinates were found.'], stations: [], polygons: [] };
  return { ok: errors.length === 0, errors, stations, polygons: [] };
}

function rowsFrom(text) {
  const source = String(text || '').trim();
  if (!source) return [];
  if (source.startsWith('{') || source.startsWith('[')) {
    const geo = JSON.parse(source);
    const features = geo?.type === 'FeatureCollection' ? geo.features : Array.isArray(geo) ? geo : geo?.type === 'Feature' ? [geo] : [];
    return features.map((feature) => {
      const coordinates = feature?.geometry?.type === 'Point' ? feature.geometry.coordinates : [];
      return { ...(feature.properties || feature), longitude: coordinates[0], latitude: coordinates[1] };
    });
  }
  const table = parseCsv(source);
  if (table.length < 2) return [];
  const header = table[0].map((cell) => cell.trim().toLowerCase());
  return table.slice(1).map((cells) => {
    const row = {};
    header.forEach((key, index) => { if (key) row[key] = cells[index]; });
    return row;
  });
}

function mapRow(row) {
  const record = {};
  for (const [field, names] of Object.entries(HEADER)) {
    const value = names.map((name) => row[name]).find((item) => item != null && String(item).trim() !== '');
    if (value != null) record[field] = value;
  }
  return record;
}

function stableId(providerId, record) {
  const call = textOf(record.callsign || record.name) || 'station';
  const lat = Number(record.latitude).toFixed(4);
  const lon = Number(record.longitude).toFixed(4);
  return `${providerId}:${call}:${lat}:${lon}`.toLowerCase().replace(/[^a-z0-9:._-]+/g, '');
}

function textOf(value) {
  if (value == null) return undefined;
  const trimmed = String(value).trim();
  return trimmed || undefined;
}

function parseCsv(textValue) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const source = String(textValue || '').replace(/^\uFEFF/, '');
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (quoted) {
      if (char === '"') {
        if (source[index + 1] === '"') { cell += '"'; index += 1; }
        else quoted = false;
      } else cell += char;
      continue;
    }
    if (char === '"') quoted = true;
    else if (char === ',') { row.push(cell); cell = ''; }
    else if (char === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (char !== '\r') cell += char;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((item) => item.some((value) => value !== ''));
}

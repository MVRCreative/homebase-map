// Station and coverage records. This is not part of the cartographic style.
// No coordinates, frequencies, or status values are invented here.

export const STATION_CATEGORIES = [
  { id: 'amateur_repeater', label: 'Public amateur radio repeaters', color: '#2F5D78', glyph: 'A' },
  { id: 'gmrs_repeater', label: 'Public GMRS repeaters', color: '#3E6B4F', glyph: 'G' },
  { id: 'noaa_weather', label: 'NOAA Weather Radio stations', color: '#1F4A63', glyph: 'W' },
  { id: 'meshtastic', label: 'Authorized Meshtastic nodes', color: '#5A4A8A', glyph: 'M' },
  { id: 'home', label: 'Personal home radio stations', color: '#8A5A2A', glyph: 'H' },
  { id: 'personal_field', label: 'Personal portable and mobile stations', color: '#A33A2E', glyph: 'P' },
];

const CATEGORY_IDS = new Set(STATION_CATEGORIES.map((item) => item.id));
const PRIVATE_CATEGORIES = new Set(['meshtastic', 'home', 'personal_field']);
const STATUSES = new Set(['operational', 'unconfirmed', 'offline']);
const VISIBILITY = new Set(['private', 'shared', 'public']);

export const ESTIMATE_DISCLAIMER = 'Estimated radius. Not verified radio reception.';
export const HYPOTHETICAL_DISCLAIMER = 'Hypothetical planning radius. Not published coverage and not verified reception.';
export const PUBLISHED_DISCLAIMER = 'Operator-published coverage. Homebase did not calculate this area.';
export const COVERAGE_UNKNOWN = 'Coverage was not published with this record.';

export function coverageStatement(station) {
  const radius = Number(station?.radius_m);
  if (Number.isFinite(radius) && radius > 0) return ESTIMATE_DISCLAIMER;
  return COVERAGE_UNKNOWN;
}

const OPTIONAL_STRINGS = [
  'name', 'service', 'callsign', 'channel', 'tone', 'mode', 'access',
  'published_coverage', 'source', 'verified_at', 'notes', 'owner', 'deployment',
  'city', 'provider', 'fetched_at',
];
const OPTIONAL_NUMBERS = ['frequency', 'input_mhz', 'output_mhz', 'radius_m', 'planning_radius_m'];
const RESTRICTED_PROVIDERS = new Set(['repeaterbook', 'mygmrs', 'marc', 'meshtastic-owned', 'meshtastic-community', 'operator-coverage']);

function text(value) {
  if (value == null) return undefined;
  const trimmed = String(value).trim();
  return trimmed || undefined;
}

function finite(value) {
  if (value == null || value === '') return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

export function categoryById(id) {
  return STATION_CATEGORIES.find((item) => item.id === id);
}

export function validateStation(input) {
  const errors = [];
  const category = text(input?.category);
  if (!CATEGORY_IDS.has(category)) errors.push('Choose a station category.');
  const latitude = finite(input?.latitude ?? input?.lat);
  const longitude = finite(input?.longitude ?? input?.lon);
  if (latitude == null || latitude < -90 || latitude > 90) errors.push('Latitude must be between -90 and 90.');
  if (longitude == null || longitude < -180 || longitude > 180) errors.push('Longitude must be between -180 and 180.');
  const visibility = text(input?.visibility) || 'private';
  if (!VISIBILITY.has(visibility)) errors.push('Visibility must be private, shared, or public.');
  const status = text(input?.status) || 'unconfirmed';
  if (!STATUSES.has(status)) errors.push('Status must be operational, unconfirmed, or offline.');
  if (category === 'meshtastic' && input?.authorized !== true) errors.push('A Meshtastic node is shown only when you mark it authorized.');
  if (errors.length) return { ok: false, errors };

  const station = {
    id: text(input.id) || `hb_${crypto.randomUUID()}`,
    category,
    latitude,
    longitude,
    visibility,
    status,
  };
  if (input.authorized === true || input.authorized === 'true') station.authorized = true;
  if (input.redistributable === false || input.redistributable === 'false' || RESTRICTED_PROVIDERS.has(text(input.provider))) {
    station.redistributable = false;
    if (RESTRICTED_PROVIDERS.has(text(input.provider))) station.visibility = 'private';
  }
  for (const key of OPTIONAL_STRINGS) {
    const value = text(input[key]);
    if (value) station[key] = value;
  }
  if (!station.name && station.callsign) station.name = station.callsign;
  for (const key of OPTIONAL_NUMBERS) {
    const value = finite(input[key]);
    if (value != null) station[key] = value;
  }
  return { ok: true, station };
}

export function stationFeature(station) {
  return {
    type: 'Feature',
    id: station.id,
    geometry: { type: 'Point', coordinates: [station.longitude, station.latitude] },
    properties: { ...station, feature_kind: 'station' },
  };
}

export function circlePolygon(longitude, latitude, radiusM, steps = 64) {
  const radius = Number(radiusM);
  if (!Number.isFinite(radius) || radius <= 0) return null;
  const earth = 6378137;
  const lat1 = latitude * Math.PI / 180;
  const lon1 = longitude * Math.PI / 180;
  const angular = radius / earth;
  const ring = [];
  for (let index = 0; index <= steps; index += 1) {
    const bearing = (index / steps) * Math.PI * 2;
    const lat2 = Math.asin(Math.sin(lat1) * Math.cos(angular) + Math.cos(lat1) * Math.sin(angular) * Math.cos(bearing));
    const lon2 = lon1 + Math.atan2(Math.sin(bearing) * Math.sin(angular) * Math.cos(lat1), Math.cos(angular) - Math.sin(lat1) * Math.sin(lat2));
    ring.push([lon2 * 180 / Math.PI, lat2 * 180 / Math.PI]);
  }
  return { type: 'Polygon', coordinates: [ring] };
}

export function estimatedCoverageFeature(station) {
  const polygon = circlePolygon(station.longitude, station.latitude, station.radius_m);
  if (!polygon) return null;
  return {
    type: 'Feature',
    id: `${station.id}:estimate`,
    geometry: polygon,
    properties: {
      feature_kind: 'coverage',
      coverage_kind: 'estimated',
      station_id: station.id,
      category: station.category,
      disclaimer: ESTIMATE_DISCLAIMER,
    },
  };
}

export function validateObservation(input) {
  const errors = [];
  const stationId = text(input?.station_id);
  if (!stationId) errors.push('An observation needs a station.');
  const result = text(input?.result);
  if (result !== 'success' && result !== 'fail') errors.push('Result must be success or fail.');
  const latitude = finite(input?.latitude ?? input?.lat);
  const longitude = finite(input?.longitude ?? input?.lon);
  if (latitude == null || longitude == null) errors.push('An observation needs the place where you listened.');
  if (errors.length) return { ok: false, errors };
  const observation = {
    id: text(input.id) || `obs_${crypto.randomUUID()}`,
    station_id: stationId,
    result,
    latitude,
    longitude,
    observed_at: text(input.observed_at) || new Date().toISOString().slice(0, 10),
    visibility: 'private',
  };
  for (const key of ['equipment', 'conditions', 'notes']) {
    const value = text(input[key]);
    if (value) observation[key] = value;
  }
  return { ok: true, observation };
}

export function observationFeature(observation) {
  return {
    type: 'Feature',
    id: observation.id,
    geometry: { type: 'Point', coordinates: [observation.longitude, observation.latitude] },
    properties: { ...observation, feature_kind: 'observation' },
  };
}

function propertiesOf(feature) {
  return feature?.properties && typeof feature.properties === 'object' ? feature.properties : {};
}

export function publicExport(collection) {
  const features = [];
  for (const feature of collection?.features || []) {
    const properties = propertiesOf(feature);
    if (properties.visibility !== 'public') continue;
    if (properties.feature_kind === 'observation' || properties.feature_kind === 'waypoint') continue;
    if (PRIVATE_CATEGORIES.has(properties.category)) continue;
    if (properties.redistributable === false || RESTRICTED_PROVIDERS.has(properties.provider)) continue;
    const copy = { ...properties };
    delete copy.notes;
    delete copy.owner;
    features.push({ type: 'Feature', geometry: feature.geometry, properties: copy });
  }
  return { type: 'FeatureCollection', features };
}

const CSV_COLUMNS = [
  'id', 'name', 'category', 'service', 'callsign', 'latitude', 'longitude', 'frequency',
  'input_mhz', 'output_mhz', 'channel', 'tone', 'mode', 'access', 'published_coverage',
  'radius_m', 'planning_radius_m', 'status', 'source', 'verified_at', 'notes', 'visibility',
  'deployment', 'authorized', 'city', 'provider', 'redistributable', 'fetched_at',
];

function csvCell(value) {
  const textValue = value == null ? '' : String(value);
  if (/[",\n]/.test(textValue)) return `"${textValue.replaceAll('"', '""')}"`;
  return textValue;
}

export function featuresToCsv(collection) {
  const lines = [CSV_COLUMNS.join(',')];
  for (const feature of collection?.features || []) {
    const properties = propertiesOf(feature);
    if (properties.feature_kind && properties.feature_kind !== 'station') continue;
    const [longitude, latitude] = feature.geometry?.coordinates || [];
    const row = { ...properties, latitude: properties.latitude ?? latitude, longitude: properties.longitude ?? longitude };
    lines.push(CSV_COLUMNS.map((column) => csvCell(row[column])).join(','));
  }
  return `${lines.join('\n')}\n`;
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

export function csvToFeatures(textValue) {
  const rows = parseCsv(textValue);
  if (!rows.length) return { ok: false, errors: ['The CSV file is empty.'], features: [] };
  const header = rows[0].map((value) => value.trim());
  const features = [];
  const errors = [];
  for (let index = 1; index < rows.length; index += 1) {
    const record = {};
    header.forEach((key, column) => { if (key) record[key] = rows[index][column]; });
    const result = validateStation(record);
    if (!result.ok) errors.push(`Row ${index + 1}: ${result.errors[0]}`);
    else features.push(stationFeature(result.station));
  }
  return { ok: errors.length === 0, errors, features };
}

export function fromDirectoryRecord(record, source) {
  const latitude = finite(record?.latitude ?? record?.lat);
  const longitude = finite(record?.longitude ?? record?.lon ?? record?.lng);
  if (latitude == null || longitude == null) return { ok: false, error: 'Skipped a directory record with no coordinates.' };
  const name = text(record?.name || record?.callsign || record?.call);
  if (!name) return { ok: false, error: 'Skipped a directory record with no name or call sign.' };
  const station = {
    id: text(record.id) || `dir_${crypto.randomUUID()}`,
    name,
    category: CATEGORY_IDS.has(record?.category) ? record.category : 'amateur_repeater',
    latitude,
    longitude,
    visibility: 'public',
    status: 'unconfirmed',
    source: text(source || record?.source),
  };
  for (const key of ['service', 'callsign', 'channel', 'tone', 'mode', 'access', 'published_coverage', 'verified_at', 'city', 'provider', 'fetched_at']) {
    const value = text(record?.[key]);
    if (value) station[key] = value;
  }
  for (const key of ['frequency', 'input_mhz', 'output_mhz', 'radius_m']) {
    const value = finite(record?.[key]);
    if (value != null) station[key] = value;
  }
  return { ok: true, station };
}

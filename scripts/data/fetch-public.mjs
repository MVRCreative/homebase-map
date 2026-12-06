// Download public Michigan datasets. Restricted repeater directories are not contacted.
// Nothing is published to Mapbox.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROVIDERS } from '../../data/providers.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const publicDir = path.join(root, 'data/public');
const rawDir = path.join(root, 'data/raw');
const UA = 'Homebase/0.2 (local preparedness map; https://github.com/MVRCreative/homebase-map)';
const fetchedAt = new Date().toISOString();
const MI_BOX = { west: -90.418, south: 41.696, east: -82.122, north: 48.306 };

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value)}\n`);
}

function collection(features) {
  return { type: 'FeatureCollection', features };
}

function pointFeature(properties, longitude, latitude) {
  const lon = Number(longitude);
  const lat = Number(latitude);
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return null;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
  return {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [Math.round(lon * 1e6) / 1e6, Math.round(lat * 1e6) / 1e6] },
    properties,
  };
}

async function getText(url) {
  const response = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json,text/csv,text/plain' } });
  if (!response.ok) throw new Error(`${url} returned ${response.status}`);
  return response.text();
}

async function fetchNwr() {
  const url = 'https://www.arcgis.com/sharing/rest/content/items/f399e8e588c64cdc898ed70dd7782fba/data?f=json';
  const payload = JSON.parse(await getText(url));
  fs.mkdirSync(rawDir, { recursive: true });
  fs.writeFileSync(path.join(rawDir, 'nwr-webmap.json'), JSON.stringify(payload));
  const layer = payload.operationalLayers?.[0]?.featureCollection?.layers?.[0];
  const features = [];
  for (const item of layer?.featureSet?.features || []) {
    const attributes = item.attributes || {};
    if (attributes.SITE_STATE !== 'MI') continue;
    const latitude = Number(attributes.T_LAT_D);
    const longitude = Number(attributes.T_LONG_D);
    const callsign = String(attributes.STATION_CA || '').trim();
    const frequency = Number(attributes.XMIT_FREQ);
    if (!callsign || !Number.isFinite(latitude) || !Number.isFinite(longitude)) continue;
    const feature = pointFeature({
      id: `nwr:${callsign}`,
      name: String(attributes.SITE_NAME || callsign).trim(),
      category: 'noaa_weather',
      service: 'NOAA Weather Radio',
      callsign,
      city: String(attributes.SITE_CITY || '').trim() || undefined,
      frequency: Number.isFinite(frequency) ? frequency : undefined,
      status: 'unconfirmed',
      visibility: 'public',
      redistributable: true,
      source: 'NOAA National Weather Service',
      provider: 'noaa-nwr',
      fetched_at: fetchedAt.slice(0, 10),
      site_id: attributes.SITE_ID,
    }, longitude, latitude);
    if (feature) features.push(feature);
  }
  const file = path.join(publicDir, 'noaa-nwr-mi.geojson');
  writeJson(file, collection(features));
  return { count: features.length, path: 'data/public/noaa-nwr-mi.geojson', status: 'imported' };
}

async function usgsLayer(layerId, category) {
  const features = [];
  let offset = 0;
  for (;;) {
    const params = new URLSearchParams({
      where: "state='MI'",
      outFields: 'name,city,address,permanent_identifier,state,ftype',
      returnGeometry: 'true',
      outSR: '4326',
      f: 'geojson',
      resultOffset: String(offset),
      resultRecordCount: '2000',
    });
    const url = `https://carto.nationalmap.gov/arcgis/rest/services/structures/MapServer/${layerId}/query?${params}`;
    const payload = JSON.parse(await getText(url));
    const batch = payload.features || [];
    for (const feature of batch) {
      if (feature.properties?.state && feature.properties.state !== 'MI') continue;
      const [longitude, latitude] = feature.geometry?.coordinates || [];
      const id = feature.properties?.permanent_identifier || `${category}:${offset}:${features.length}`;
      const name = String(feature.properties?.name || '').trim();
      const next = pointFeature({
        id: `usgs:${category}:${id}`,
        category,
        source: 'USGS National Structures Dataset',
        provider: 'usgs-structures',
        fetched_at: fetchedAt.slice(0, 10),
        ...(name ? { name } : {}),
        ...(feature.properties?.city ? { city: feature.properties.city } : {}),
        ...(feature.properties?.address ? { address: feature.properties.address } : {}),
      }, longitude, latitude);
      if (next) features.push(next);
    }
    if (!batch.length || batch.length < 2000) break;
    offset += batch.length;
    if (offset > 20000) break;
  }
  return features;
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

async function fetchAirports() {
  const csv = await getText('https://ourairports.com/countries/US/MI/airports.csv');
  fs.mkdirSync(rawDir, { recursive: true });
  fs.writeFileSync(path.join(rawDir, 'ourairports-mi.csv'), csv);
  const table = parseCsv(csv);
  const header = table[0].map((cell) => cell.trim());
  const keep = new Set(['large_airport', 'medium_airport', 'small_airport', 'seaplane_base', 'heliport']);
  const features = [];
  for (const cells of table.slice(1)) {
    const row = {};
    header.forEach((key, index) => { row[key] = cells[index]; });
    if (row.iso_region !== 'US-MI' || !keep.has(row.type)) continue;
    const feature = pointFeature({
      id: `ourairports:${row.ident}`,
      name: row.name,
      category: 'airport',
      facility: row.type,
      city: row.municipality || undefined,
      source: 'OurAirports',
      provider: 'ourairports',
      fetched_at: fetchedAt.slice(0, 10),
    }, row.longitude_deg, row.latitude_deg);
    if (feature) features.push(feature);
  }
  return features;
}

async function overpass(query) {
  const endpoints = [
    'https://overpass.kumi.systems/api/interpreter',
    'https://overpass-api.de/api/interpreter',
  ];
  let last = 'OpenStreetMap Overpass did not respond';
  for (const endpoint of endpoints) {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ data: query }),
    });
    if (!response.ok) {
      last = `${endpoint} returned ${response.status}`;
      continue;
    }
    const body = await response.text();
    if (!body.trim().startsWith('{')) {
      last = 'OpenStreetMap Overpass did not return data.';
      continue;
    }
    return JSON.parse(body);
  }
  throw new Error(last);
}

async function fetchOsm() {
  const box = `${MI_BOX.south},${MI_BOX.west},${MI_BOX.north},${MI_BOX.east}`;
  const query = `
    [out:json][timeout:180];
    (
      node["amenity"="pharmacy"](${box});
      way["amenity"="pharmacy"](${box});
      node["amenity"="fuel"](${box});
      way["amenity"="fuel"](${box});
      node["shop"~"^(supermarket|grocery)$"](${box});
      way["shop"~"^(supermarket|grocery)$"](${box});
      node["emergency"="shelter"](${box});
      way["emergency"="shelter"](${box});
      node["social_facility"~"^(shelter|homeless_shelter)$"](${box});
      way["social_facility"~"^(shelter|homeless_shelter)$"](${box});
    );
    out center tags;
  `;
  const payload = await overpass(query);
  fs.mkdirSync(rawDir, { recursive: true });
  fs.writeFileSync(path.join(rawDir, 'osm-services-mi.json'), JSON.stringify(payload));
  const features = [];
  for (const element of payload.elements || []) {
    const tags = element.tags || {};
    const latitude = element.lat ?? element.center?.lat;
    const longitude = element.lon ?? element.center?.lon;
    const category = osmCategory(tags);
    if (!category) continue;
    const name = String(tags.name || '').trim();
    const feature = pointFeature({
      id: `osm:${element.type}:${element.id}`,
      category,
      source: 'OpenStreetMap',
      provider: 'osm-services',
      fetched_at: fetchedAt.slice(0, 10),
      ...(name ? { name } : {}),
      ...(tags['addr:city'] ? { city: tags['addr:city'] } : {}),
      ...(tags['addr:street'] ? { address: [tags['addr:housenumber'], tags['addr:street']].filter(Boolean).join(' ') } : {}),
    }, longitude, latitude);
    if (feature) features.push(feature);
  }
  return features;
}

function osmCategory(tags) {
  if (tags.amenity === 'pharmacy') return 'pharmacy';
  if (tags.amenity === 'fuel') return 'fuel';
  if (tags.shop === 'supermarket' || tags.shop === 'grocery') return 'grocery';
  if (tags.emergency === 'shelter') return 'shelter';
  if (tags.social_facility === 'shelter' || tags.social_facility === 'homeless_shelter') return 'shelter';
  return '';
}

function entry(provider, extra) {
  return {
    id: extra.id,
    title: extra.title || provider.title,
    provider: provider.id,
    workspace: provider.workspace,
    kind: extra.kind || provider.kind,
    category: extra.category || provider.category || null,
    url: provider.url,
    extent: provider.extent,
    license: extra.license || provider.license,
    restrictions: extra.restrictions || provider.restrictions,
    source: extra.source || provider.source,
    attribution: extra.attribution || provider.attribution,
    record_count: extra.record_count,
    fetched_at: extra.fetched_at || null,
    verified_at: null,
    status: extra.status,
    access: provider.access,
    private: provider.private,
    path: extra.path || null,
    error: extra.error || null,
  };
}

function countOf(features, category) {
  return features.filter((feature) => feature.properties.category === category).length;
}

async function main() {
  const results = [];
  const services = [];
  let nwr = { count: 0, path: null, status: 'unavailable', error: null };
  try {
    nwr = await fetchNwr();
    console.log(`NOAA Weather Radio ${nwr.count}`);
  } catch (error) {
    nwr.error = error.message;
    console.error(`NOAA Weather Radio failed: ${error.message}`);
  }
  const usgsJobs = [
    [49, 'hospital'],
    [51, 'fire'],
    [53, 'police'],
    [60, 'campground'],
    [63, 'shelter'],
  ];
  const usgsErrors = [];
  for (const [layerId, category] of usgsJobs) {
    try {
      const features = await usgsLayer(layerId, category);
      services.push(...features);
      console.log(`USGS ${category} ${features.length}`);
    } catch (error) {
      usgsErrors.push(`${category}: ${error.message}`);
      console.error(`USGS ${category} failed: ${error.message}`);
    }
  }
  let airports = [];
  let airportError = null;
  try {
    airports = await fetchAirports();
    services.push(...airports);
    console.log(`Airports ${airports.length}`);
  } catch (error) {
    airportError = error.message;
    console.error(`Airports failed: ${error.message}`);
  }
  let osm = [];
  let osmError = null;
  try {
    osm = await fetchOsm();
    services.push(...osm);
    console.log(`OpenStreetMap ${osm.length}`);
  } catch (error) {
    osmError = error.message;
    console.error(`OpenStreetMap failed: ${error.message}`);
  }
  const serviceFile = 'data/public/services-mi.geojson';
  writeJson(path.join(root, serviceFile), collection(services));

  const byProvider = Object.fromEntries(PROVIDERS.map((item) => [item.id, item]));
  results.push(entry(byProvider['noaa-nwr'], {
    id: 'noaa-nwr-mi',
    record_count: nwr.count,
    status: nwr.status,
    path: nwr.path,
    fetched_at: nwr.status === 'imported' ? fetchedAt : null,
    error: nwr.error,
  }));
  for (const category of ['hospital', 'fire', 'police', 'campground']) {
    const count = countOf(services, category);
    results.push(entry(byProvider['usgs-structures'], {
      id: `usgs-${category}-mi`,
      title: `USGS ${category}`,
      category,
      record_count: usgsErrors.some((item) => item.startsWith(category)) ? 0 : count,
      status: usgsErrors.some((item) => item.startsWith(category)) ? 'unavailable' : 'imported',
      path: serviceFile,
      fetched_at: fetchedAt,
      error: usgsErrors.find((item) => item.startsWith(category)) || null,
    }));
  }
  const shelterCount = countOf(services, 'shelter');
  results.push(entry(byProvider['usgs-structures'], {
    id: 'shelters-mi',
    title: 'Emergency shelters',
    category: 'shelter',
    record_count: shelterCount,
    status: osmError && shelterCount === 0 ? 'unavailable' : 'imported',
    path: serviceFile,
    fetched_at: fetchedAt,
    error: [usgsErrors.find((item) => item.startsWith('shelter')), osmError].filter(Boolean).join(' ') || null,
    source: 'USGS National Structures Dataset and OpenStreetMap',
    attribution: 'USGS; © OpenStreetMap contributors',
    license: 'USGS public domain. OpenStreetMap features are ODbL 1.0.',
    restrictions: 'USGS shelter points in Michigan, plus OpenStreetMap features tagged as an emergency shelter or a shelter social facility. Picnic shelters are not included.',
  }));
  for (const category of ['pharmacy', 'grocery', 'fuel']) {
    results.push(entry(byProvider['osm-services'], {
      id: `osm-${category}-mi`,
      title: `OpenStreetMap ${category}`,
      category,
      record_count: osmError ? 0 : countOf(services, category),
      status: osmError ? 'unavailable' : 'imported',
      path: serviceFile,
      fetched_at: osmError ? null : fetchedAt,
      error: osmError,
    }));
  }
  results.push(entry(byProvider.ourairports, {
    id: 'ourairports-mi',
    record_count: airportError ? 0 : airports.length,
    status: airportError ? 'unavailable' : 'imported',
    path: serviceFile,
    fetched_at: airportError ? null : fetchedAt,
    error: airportError,
  }));
  for (const provider of PROVIDERS) {
    if (provider.access === 'public' || provider.access === 'live') continue;
    results.push(entry(provider, {
      id: provider.id,
      record_count: 0,
      status: provider.access === 'user' ? 'user' : 'permission_required',
      path: null,
    }));
  }
  results.push(entry(byProvider['nws-alerts'], {
    id: 'nws-alerts-mi',
    record_count: null,
    status: 'live',
    path: null,
  }));
  const registry = { updated_at: fetchedAt, datasets: results };
  fs.writeFileSync(path.join(root, 'data/registry.json'), `${JSON.stringify(registry, null, 2)}\n`);
  console.log(`Wrote ${results.length} registry records and ${services.length} service features`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

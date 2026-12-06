import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { importAuthorizedFile } from '../coverage/adapters.mjs';
import { publicExport, stationFeature, validateStation } from '../coverage/model.mjs';
import { isStale, selectAlerts } from '../advisories/nws.mjs';
import { publicWaypointExport, validateWaypoint } from '../places/waypoints.mjs';
import { validServiceFeature } from '../places/services.mjs';

test('a directory row without coordinates is skipped and is not geocoded', () => {
  const result = importAuthorizedFile('marc', 'callsign,city\nW8ABC,Detroit\n', { permitted: true });
  assert.equal(result.stations.length, 0);
  assert.match(result.errors[0], /coordinates/);
});

test('an authorized repeater file stays private and does not gain a radius', () => {
  const csv = 'callsign,latitude,longitude,city,frequency\nW8ABC,42.28,-83.75,Ann Arbor,146.52\n';
  assert.equal(importAuthorizedFile('repeaterbook', csv, { permitted: false }).ok, false);
  const result = importAuthorizedFile('repeaterbook', csv, { permitted: true });
  assert.equal(result.stations.length, 1);
  assert.equal(result.stations[0].redistributable, false);
  assert.equal(result.stations[0].visibility, 'private');
  assert.equal(result.stations[0].radius_m, undefined);
  assert.equal(result.stations[0].frequency, 146.52);
  const exported = publicExport({ type: 'FeatureCollection', features: [stationFeature(result.stations[0])] });
  assert.equal(exported.features.length, 0);
});

test('weather alerts drop expired items and a saved copy goes stale', () => {
  const now = Date.parse('2026-06-01T12:00:00Z');
  const alerts = selectAlerts({
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] },
        properties: { id: 'a', event: 'Tornado Warning', severity: 'Extreme', expires: '2026-06-01T13:00:00Z', sent: '2026-06-01T11:00:00Z', senderName: 'NWS Detroit', headline: 'Tornado Warning' },
      },
      { type: 'Feature', geometry: null, properties: { id: 'b', event: 'Flood Warning', expires: '2026-05-01T00:00:00Z' } },
    ],
  }, now);
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].event, 'Tornado Warning');
  assert.equal(alerts[0].geometry.type, 'Polygon');
  assert.equal(isStale('2026-06-01T11:00:00Z', now), true);
  assert.equal(isStale('2026-06-01T11:50:00Z', now), false);
});

test('waypoints stay out of the public export', () => {
  const result = validateWaypoint({ name: 'Cache', category: 'camp', latitude: 42.2, longitude: -83.7, icon: 'camp', notes: 'gate' });
  assert.equal(result.ok, true);
  assert.equal(publicWaypointExport().features.length, 0);
});

test('imported Michigan datasets keep their source and do not invent coverage', () => {
  const nwr = JSON.parse(fs.readFileSync(new URL('../data/public/noaa-nwr-mi.geojson', import.meta.url), 'utf8'));
  assert.ok(nwr.features.length > 0);
  for (const feature of nwr.features) {
    assert.equal(feature.properties.category, 'noaa_weather');
    assert.equal(feature.properties.radius_m, undefined);
    assert.ok(feature.properties.callsign);
    assert.equal(feature.properties.source, 'NOAA National Weather Service');
    const station = validateStation({ ...feature.properties, latitude: feature.geometry.coordinates[1], longitude: feature.geometry.coordinates[0] });
    assert.equal(station.ok, true);
  }
  const services = JSON.parse(fs.readFileSync(new URL('../data/public/services-mi.geojson', import.meta.url), 'utf8'));
  const counts = {};
  for (const feature of services.features) {
    assert.equal(validServiceFeature(feature), true);
    counts[feature.properties.category] = (counts[feature.properties.category] || 0) + 1;
  }
  assert.ok(counts.hospital > 0);
  assert.ok(counts.fire > 0);
  assert.ok(counts.police > 0);
  assert.ok(counts.airport > 0);
  assert.ok(counts.campground > 0);
  const registry = JSON.parse(fs.readFileSync(new URL('../data/registry.json', import.meta.url), 'utf8'));
  const repeaterbook = registry.datasets.find((item) => item.id === 'repeaterbook');
  assert.equal(repeaterbook.record_count, 0);
  assert.equal(repeaterbook.status, 'permission_required');
  const mygmrs = registry.datasets.find((item) => item.id === 'mygmrs');
  assert.equal(mygmrs.record_count, 0);
  assert.equal(mygmrs.status, 'permission_required');
});

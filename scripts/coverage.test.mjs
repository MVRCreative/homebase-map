import test from 'node:test';
import assert from 'node:assert/strict';
import {
  circlePolygon, csvToFeatures, featuresToCsv, fromDirectoryRecord, publicExport,
  stationFeature, validateObservation, validateStation, ESTIMATE_DISCLAIMER,
} from '../coverage/model.mjs';

test('a station requires real coordinates and does not invent a frequency', () => {
  const missing = validateStation({ category: 'amateur_repeater', name: 'Example' });
  assert.equal(missing.ok, false);
  const directory = fromDirectoryRecord({ callsign: 'N0CALL', lat: 42.28, lon: -83.75 }, 'fixture — not a published station');
  assert.equal(directory.ok, true);
  assert.equal(directory.station.frequency, undefined);
  assert.equal(directory.station.output_mhz, undefined);
  assert.equal(directory.station.status, 'unconfirmed');
  assert.equal(fromDirectoryRecord({ name: 'No place' }).ok, false);
});

test('private stations and observations stay out of the public export', () => {
  const home = validateStation({ category: 'home', name: 'House', latitude: 42.2, longitude: -83.7, visibility: 'public', notes: 'gate code' });
  const listed = validateStation({ category: 'amateur_repeater', name: 'Listed', latitude: 42.3, longitude: -83.8, visibility: 'public', source: 'Example directory' });
  const mesh = validateStation({ category: 'meshtastic', name: 'Node', latitude: 42.1, longitude: -83.6 });
  assert.equal(mesh.ok, false);
  const exported = publicExport({
    type: 'FeatureCollection',
    features: [stationFeature(home.station), stationFeature(listed.station)],
  });
  assert.equal(exported.features.length, 1);
  assert.equal(exported.features[0].properties.name, 'Listed');
  assert.equal(exported.features[0].properties.notes, undefined);
  const observation = validateObservation({ station_id: listed.station.id, result: 'success', latitude: 42.31, longitude: -83.81, equipment: 'handheld', conditions: 'clear' });
  assert.equal(observation.ok, true);
  assert.equal(observation.observation.visibility, 'private');
});

test('an estimated radius is labeled as an estimate and is close to the requested distance', () => {
  const station = validateStation({ category: 'noaa_weather', name: 'Weather', latitude: 42.28, longitude: -83.75, radius_m: 5000, visibility: 'public' }).station;
  const polygon = circlePolygon(station.longitude, station.latitude, station.radius_m);
  const north = polygon.coordinates[0][0];
  const meters = Math.abs(north[1] - station.latitude) * Math.PI / 180 * 6378137;
  assert.ok(Math.abs(meters - 5000) / 5000 < 0.01, `distance error ${meters}`);
  const feature = {
    properties: { coverage_kind: 'estimated', disclaimer: ESTIMATE_DISCLAIMER },
  };
  assert.match(feature.properties.disclaimer, /Not verified/);
});

test('station CSV export and import keep the call sign and coordinates', () => {
  const station = validateStation({
    category: 'gmrs_repeater', name: 'Local', callsign: 'WXYZ000', latitude: 42.24, longitude: -83.74, visibility: 'private',
  }).station;
  const csv = featuresToCsv({ type: 'FeatureCollection', features: [stationFeature(station)] });
  const parsed = csvToFeatures(csv);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.features[0].properties.callsign, 'WXYZ000');
  assert.equal(parsed.features[0].geometry.coordinates[1], 42.24);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_DURATION_S, objectivesFromGeoJSON, objectivesToGeoJSON, validateObjective,
} from '../places/objectives.mjs';
import { handleLocalApi } from './local-api.mjs';
import {
  applyFix, applyTick, classifyPresence, createMission, elapsedMs, remainingMs, restoreMission,
} from '../missions/capture.mjs';

const objective = validateObjective({
  name: 'Park capture',
  description: 'Hold the circle.',
  type: 'capture',
  latitude: 42.32842,
  longitude: -83.22204,
  radius_m: 40,
  duration_s: 300,
  reward_xp: 100,
}).objective;

function metersNorth(latitude, meters) {
  return latitude + (meters / 6371008.8) * (180 / Math.PI);
}

test('a capture objective requires a name and coordinates and defaults to five minutes', () => {
  const missing = validateObjective({ latitude: 42.3, longitude: -83.2 });
  assert.equal(missing.ok, false);
  const created = validateObjective({ name: 'Depot', latitude: 42.3, longitude: -83.2 });
  assert.equal(created.ok, true);
  assert.equal(created.objective.type, 'capture');
  assert.equal(created.objective.duration_s, DEFAULT_DURATION_S);
  assert.equal(created.objective.radius_m, 40);
});

test('objective GeoJSON round-trips without inventing extra records', () => {
  const geo = objectivesToGeoJSON([objective]);
  const restored = objectivesFromGeoJSON(geo);
  assert.equal(restored.length, 1);
  assert.equal(restored[0].name, 'Park capture');
  assert.equal(restored[0].reward_xp, 100);
});

test('a precise fix well inside the radius is inside, and a precise fix well outside is outside', () => {
  const inside = classifyPresence(objective, { latitude: objective.latitude, longitude: objective.longitude, accuracy_m: 5 });
  const outside = classifyPresence(objective, {
    latitude: metersNorth(objective.latitude, 80),
    longitude: objective.longitude,
    accuracy_m: 5,
  });
  assert.equal(inside.state, 'inside');
  assert.equal(outside.state, 'outside');
});

test('uncertain GPS pauses instead of counting as inside or outside', () => {
  const vague = classifyPresence(objective, { latitude: objective.latitude, longitude: objective.longitude, accuracy_m: 80 });
  assert.equal(vague.state, 'uncertain');
  let mission = createMission(objective.id, 1_000);
  mission = applyFix(mission, objective, { latitude: objective.latitude, longitude: objective.longitude, accuracy_m: 5 }, 1_000);
  mission = applyTick(mission, objective, 3_000);
  assert.equal(elapsedMs(mission, 3_000), 2_000);
  mission = applyFix(mission, objective, { latitude: objective.latitude, longitude: objective.longitude, accuracy_m: 80 }, 3_000);
  assert.equal(mission.presence, 'uncertain');
  assert.equal(mission.segmentStartedAt, null);
  assert.equal(elapsedMs(mission, 8_000), 2_000);
});

test('stale location updates pause capture progress', () => {
  let mission = createMission(objective.id, 1_000);
  mission = applyFix(mission, objective, { latitude: objective.latitude, longitude: objective.longitude, accuracy_m: 4 }, 1_000);
  mission = applyTick(mission, objective, 20_000);
  assert.equal(mission.presence, 'stale');
  assert.equal(mission.segmentStartedAt, null);
  const held = elapsedMs(mission, 20_000);
  mission = applyTick(mission, objective, 25_000);
  assert.equal(elapsedMs(mission, 25_000), held);
});

test('leaving the boundary resets capture progress', () => {
  let mission = createMission(objective.id, 1_000);
  mission = applyFix(mission, objective, { latitude: objective.latitude, longitude: objective.longitude, accuracy_m: 4 }, 1_000);
  mission = applyTick(mission, objective, 6_000);
  assert.ok(elapsedMs(mission, 6_000) >= 5_000);
  mission = applyFix(mission, objective, {
    latitude: metersNorth(objective.latitude, 90),
    longitude: objective.longitude,
    accuracy_m: 4,
  }, 6_000);
  assert.equal(mission.presence, 'outside');
  assert.equal(elapsedMs(mission, 6_000), 0);
});

test('remaining inside for the required duration completes the mission', () => {
  const short = { ...objective, duration_s: 15 };
  let mission = createMission(short.id, 1_000);
  mission = applyFix(mission, short, { latitude: short.latitude, longitude: short.longitude, accuracy_m: 4 }, 1_000);
  mission = applyTick(mission, short, 16_000);
  assert.equal(mission.status, 'complete');
  assert.equal(remainingMs(mission, short.duration_s, 16_000), 0);
});

test('objective writes from another device are refused', () => {
  const refused = handleLocalApi('PUT', '/api/objectives', { records: [objective] }, { remoteAddress: '192.168.1.20' });
  assert.equal(refused.status, 403);
  const allowedRead = handleLocalApi('GET', '/api/objectives', {}, { remoteAddress: '192.168.1.20' });
  assert.equal(allowedRead.status, 200);
});

test('the public host can read objectives and cannot write them', () => {
  const hostedRead = handleLocalApi('GET', '/api/objectives', {}, { hosted: true });
  assert.equal(hostedRead.status, 200);
  const hostedWrite = handleLocalApi('PUT', '/api/objectives', { records: [objective] }, { hosted: true });
  assert.equal(hostedWrite.status, 403);
  const privateRead = handleLocalApi('GET', '/api/waypoints', {}, { hosted: true });
  assert.equal(privateRead.status, 200);
  assert.equal(privateRead.body.waypoints.features.length, 0);
});

test('restored progress does not keep counting while the page was closed', () => {
  let mission = createMission(objective.id, 1_000);
  mission = applyFix(mission, objective, { latitude: objective.latitude, longitude: objective.longitude, accuracy_m: 4 }, 1_000);
  const restored = restoreMission(mission, 11_000);
  assert.equal(restored.segmentStartedAt, null);
  assert.equal(elapsedMs(restored, 20_000), 10_000);
});

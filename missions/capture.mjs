// Capture mission rules. Progress is timestamp-based so a paused tab cannot
// invent dwell time, and an uncertain or stale fix never counts as leaving.

import { distanceMeters } from '../cartography/measure.mjs';

export const STALE_AFTER_MS = 15000;

export function classifyPresence(objective, fix) {
  if (!fix || !Number.isFinite(fix.latitude) || !Number.isFinite(fix.longitude)) {
    return { state: 'uncertain', distance_m: null, reason: 'missing' };
  }
  const distance_m = distanceMeters(
    { latitude: fix.latitude, longitude: fix.longitude },
    { latitude: objective.latitude, longitude: objective.longitude },
  );
  const accuracy = Number(fix.accuracy_m);
  if (!Number.isFinite(accuracy) || accuracy <= 0 || accuracy > objective.radius_m) {
    return { state: 'uncertain', distance_m, reason: 'accuracy' };
  }
  if (distance_m + accuracy <= objective.radius_m) {
    return { state: 'inside', distance_m, reason: 'inside' };
  }
  if (distance_m - accuracy > objective.radius_m) {
    return { state: 'outside', distance_m, reason: 'outside' };
  }
  return { state: 'uncertain', distance_m, reason: 'boundary' };
}

export function isStale(lastFixAt, now, staleAfterMs = STALE_AFTER_MS) {
  if (!Number.isFinite(lastFixAt)) return true;
  return now - lastFixAt > staleAfterMs;
}

export function createMission(objectiveId, now = Date.now()) {
  return {
    objectiveId,
    status: 'active',
    accumulatedMs: 0,
    segmentStartedAt: null,
    lastFixAt: null,
    presence: 'uncertain',
    acceptedAt: now,
    completedAt: null,
  };
}

export function elapsedMs(mission, now = Date.now()) {
  if (!mission) return 0;
  if (mission.segmentStartedAt == null) return mission.accumulatedMs;
  return mission.accumulatedMs + Math.max(0, now - mission.segmentStartedAt);
}

export function remainingMs(mission, durationS, now = Date.now()) {
  return Math.max(0, durationS * 1000 - elapsedMs(mission, now));
}

export function pauseMission(mission, now = Date.now()) {
  if (!mission || mission.segmentStartedAt == null) return mission;
  return {
    ...mission,
    accumulatedMs: mission.accumulatedMs + Math.max(0, now - mission.segmentStartedAt),
    segmentStartedAt: null,
  };
}

export function restoreMission(saved, now = Date.now()) {
  if (!saved || typeof saved !== 'object' || !saved.objectiveId) return null;
  const mission = {
    objectiveId: String(saved.objectiveId),
    status: saved.status === 'complete' ? 'complete' : 'active',
    accumulatedMs: Number.isFinite(saved.accumulatedMs) ? Math.max(0, saved.accumulatedMs) : 0,
    segmentStartedAt: null,
    lastFixAt: Number.isFinite(saved.lastFixAt) ? saved.lastFixAt : null,
    presence: 'uncertain',
    acceptedAt: Number.isFinite(saved.acceptedAt) ? saved.acceptedAt : now,
    completedAt: Number.isFinite(saved.completedAt) ? saved.completedAt : null,
  };
  if (mission.status === 'complete') return mission;
  return pauseMission({ ...mission, segmentStartedAt: Number.isFinite(saved.segmentStartedAt) ? saved.segmentStartedAt : null }, now);
}

export function applyFix(mission, objective, fix, now = Date.now()) {
  if (!mission || mission.status !== 'active') return mission;
  const classified = classifyPresence(objective, fix);
  let next = { ...mission, lastFixAt: now, presence: classified.state };

  if (classified.state === 'outside') {
    next = pauseMission(next, now);
    return { ...next, accumulatedMs: 0, presence: 'outside', segmentStartedAt: null };
  }

  if (classified.state !== 'inside') {
    return { ...pauseMission(next, now), presence: 'uncertain' };
  }

  if (next.segmentStartedAt == null) next = { ...next, segmentStartedAt: now, presence: 'inside' };
  if (elapsedMs(next, now) >= objective.duration_s * 1000) {
    const done = pauseMission(next, now);
    return { ...done, status: 'complete', completedAt: now, presence: 'inside' };
  }
  return next;
}

export function applyTick(mission, objective, now = Date.now()) {
  if (!mission || mission.status !== 'active') return mission;
  if (isStale(mission.lastFixAt, now)) {
    return { ...pauseMission(mission, now), presence: 'stale' };
  }
  if (mission.presence === 'inside' && elapsedMs(mission, now) >= objective.duration_s * 1000) {
    const done = pauseMission(mission, now);
    return { ...done, status: 'complete', completedAt: now, presence: 'inside' };
  }
  return mission;
}

export function formatDuration(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

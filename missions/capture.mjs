// Capture mission rules. Progress is timestamp-based so a paused tab cannot
// invent dwell time, and an uncertain or stale fix never counts as leaving.
// The overall mission deadline is independent of capture progress.

import { distanceMeters } from '../cartography/measure.mjs';

export const STALE_AFTER_MS = 15000;
export const LIVE_PHASES = ['accepted', 'en_route', 'capturing'];
export const TERMINAL_PHASES = ['complete', 'failed', 'aborted'];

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

export function isLive(mission) {
  return Boolean(mission && LIVE_PHASES.includes(mission.phase));
}

export function isTerminal(mission) {
  return Boolean(mission && TERMINAL_PHASES.includes(mission.phase));
}

export function createMission(objectiveId, now = Date.now()) {
  return {
    id: `msn_${objectiveId}_${now}`,
    objectiveId,
    phase: 'accepted',
    accumulatedMs: 0,
    segmentStartedAt: null,
    lastFixAt: null,
    presence: 'uncertain',
    acceptedAt: now,
    endedAt: null,
  };
}

export function elapsedMs(mission, now = Date.now()) {
  if (!mission) return 0;
  if (mission.segmentStartedAt == null) return mission.accumulatedMs;
  return mission.accumulatedMs + Math.max(0, now - mission.segmentStartedAt);
}

export function captureRemainingMs(mission, durationS, now = Date.now()) {
  return Math.max(0, durationS * 1000 - elapsedMs(mission, now));
}

export function captureProgress(mission, durationS, now = Date.now()) {
  const total = Math.max(1, durationS * 1000);
  return Math.min(1, elapsedMs(mission, now) / total);
}

export function deadlineRemainingMs(mission, timeLimitS, now = Date.now()) {
  if (!mission || !Number.isFinite(mission.acceptedAt)) return 0;
  return Math.max(0, timeLimitS * 1000 - Math.max(0, now - mission.acceptedAt));
}

export function remainingMs(mission, durationS, now = Date.now()) {
  return captureRemainingMs(mission, durationS, now);
}

export function pauseMission(mission, now = Date.now()) {
  if (!mission || mission.segmentStartedAt == null) return mission;
  return {
    ...mission,
    accumulatedMs: mission.accumulatedMs + Math.max(0, now - mission.segmentStartedAt),
    segmentStartedAt: null,
  };
}

function endMission(mission, phase, now) {
  const paused = pauseMission(mission, now);
  return { ...paused, phase, endedAt: now, segmentStartedAt: null };
}

export function abortMission(mission, now = Date.now()) {
  if (!isLive(mission)) return mission;
  return endMission(mission, 'aborted', now);
}

export function failMission(mission, now = Date.now()) {
  if (!isLive(mission)) return mission;
  return { ...endMission(mission, 'failed', now), accumulatedMs: 0 };
}

export function deadlineExpired(mission, objective, now = Date.now()) {
  if (!isLive(mission) || !objective) return false;
  return deadlineRemainingMs(mission, objective.time_limit_s, now) <= 0;
}

function applyDeadline(mission, objective, now) {
  if (!deadlineExpired(mission, objective, now)) return mission;
  return failMission(mission, now);
}

function promoteTravel(mission) {
  if (!mission || mission.phase !== 'accepted') return mission;
  return { ...mission, phase: 'en_route' };
}

export function restoreMission(saved, now = Date.now()) {
  if (!saved || typeof saved !== 'object' || !saved.objectiveId) return null;
  const legacyComplete = saved.status === 'complete' || saved.phase === 'complete';
  const phase = TERMINAL_PHASES.includes(saved.phase)
    ? saved.phase
    : legacyComplete
      ? 'complete'
      : LIVE_PHASES.includes(saved.phase)
        ? saved.phase
        : 'en_route';
  const acceptedAt = Number.isFinite(saved.acceptedAt) ? saved.acceptedAt : now;
  const mission = {
    id: typeof saved.id === 'string' && saved.id ? saved.id : `msn_${saved.objectiveId}_${acceptedAt}`,
    objectiveId: String(saved.objectiveId),
    phase,
    accumulatedMs: Number.isFinite(saved.accumulatedMs) ? Math.max(0, saved.accumulatedMs) : 0,
    segmentStartedAt: null,
    lastFixAt: Number.isFinite(saved.lastFixAt) ? saved.lastFixAt : null,
    presence: 'uncertain',
    acceptedAt,
    endedAt: Number.isFinite(saved.endedAt) ? saved.endedAt : (Number.isFinite(saved.completedAt) ? saved.completedAt : null),
  };
  if (!isLive(mission)) return mission;
  return pauseMission({ ...mission, segmentStartedAt: Number.isFinite(saved.segmentStartedAt) ? saved.segmentStartedAt : null }, now);
}

export function applyFix(mission, objective, fix, now = Date.now()) {
  if (!isLive(mission)) return mission;
  const timed = applyDeadline(mission, objective, now);
  if (!isLive(timed)) return timed;

  const classified = classifyPresence(objective, fix);
  let next = { ...timed, lastFixAt: now, presence: classified.state };

  if (classified.state === 'outside') {
    next = pauseMission(next, now);
    return {
      ...next,
      phase: 'en_route',
      accumulatedMs: 0,
      presence: 'outside',
      segmentStartedAt: null,
    };
  }

  if (classified.state !== 'inside') {
    const paused = pauseMission(next, now);
    return {
      ...paused,
      phase: paused.phase === 'accepted' ? 'en_route' : paused.phase,
      presence: 'uncertain',
    };
  }

  if (next.segmentStartedAt == null) next = { ...next, segmentStartedAt: now, presence: 'inside', phase: 'capturing' };
  else next = { ...next, phase: 'capturing', presence: 'inside' };
  if (elapsedMs(next, now) >= objective.duration_s * 1000) {
    return endMission(next, 'complete', now);
  }
  return next;
}

export function applyTick(mission, objective, now = Date.now()) {
  if (!isLive(mission)) return mission;
  const timed = applyDeadline(mission, objective, now);
  if (!isLive(timed)) return timed;

  if (timed.phase === 'capturing' && timed.presence === 'inside' && elapsedMs(timed, now) >= objective.duration_s * 1000) {
    return endMission(timed, 'complete', now);
  }
  if (isStale(timed.lastFixAt, now)) {
    const paused = pauseMission(timed, now);
    if (paused.phase === 'capturing' && paused.accumulatedMs >= objective.duration_s * 1000) {
      return endMission(paused, 'complete', now);
    }
    return { ...promoteTravel(paused), presence: Number.isFinite(timed.lastFixAt) ? 'stale' : paused.presence };
  }
  return timed.phase === 'accepted' && Number.isFinite(timed.lastFixAt) ? promoteTravel(timed) : timed;
}

export function formatDuration(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (hours > 0) return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export function phaseLabel(phase) {
  if (phase === 'accepted') return 'Accepted';
  if (phase === 'en_route') return 'En route';
  if (phase === 'capturing') return 'Capturing';
  if (phase === 'complete') return 'Completed';
  if (phase === 'failed') return 'Failed';
  if (phase === 'aborted') return 'Aborted';
  return 'Available';
}

export function proximityBand(distanceM, radiusM) {
  if (!Number.isFinite(distanceM) || !Number.isFinite(radiusM)) return 'unknown';
  if (distanceM <= radiusM) return 'inside';
  if (distanceM <= Math.max(radiusM * 6, 250)) return 'approaching';
  return 'distant';
}

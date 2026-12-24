// Local player progression. Storage is injected so a later shared backend can
// replace localStorage without changing mission rules.

export const PROGRESS_KEY = 'openops.progress.v1';
export const XP_PER_LEVEL = 250;

export function emptyProgress() {
  return {
    version: 1,
    totalXp: 0,
    history: [],
  };
}

export function levelFromXp(totalXp) {
  const xp = Number.isFinite(totalXp) ? Math.max(0, totalXp) : 0;
  return 1 + Math.floor(xp / XP_PER_LEVEL);
}

export function xpIntoLevel(totalXp) {
  const xp = Number.isFinite(totalXp) ? Math.max(0, totalXp) : 0;
  return xp % XP_PER_LEVEL;
}

export function restoreProgress(saved) {
  const progress = emptyProgress();
  if (!saved || typeof saved !== 'object') return progress;
  progress.totalXp = Number.isFinite(saved.totalXp) ? Math.max(0, saved.totalXp) : 0;
  const history = Array.isArray(saved.history) ? saved.history : [];
  for (const entry of history) {
    const restored = restoreEntry(entry);
    if (restored) progress.history.push(restored);
  }
  return progress;
}

function restoreEntry(entry) {
  if (!entry || typeof entry !== 'object' || !entry.objectiveId || !entry.missionId) return null;
  const outcome = entry.outcome === 'complete' || entry.outcome === 'failed' || entry.outcome === 'aborted'
    ? entry.outcome
    : null;
  if (!outcome) return null;
  return {
    missionId: String(entry.missionId),
    objectiveId: String(entry.objectiveId),
    name: String(entry.name || 'Objective'),
    outcome,
    xp: Number.isFinite(entry.xp) ? Math.max(0, entry.xp) : 0,
    acceptedAt: Number.isFinite(entry.acceptedAt) ? entry.acceptedAt : 0,
    endedAt: Number.isFinite(entry.endedAt) ? entry.endedAt : 0,
  };
}

export function completedObjectiveIds(progress) {
  return new Set(
    (progress?.history || [])
      .filter((entry) => entry.outcome === 'complete')
      .map((entry) => entry.objectiveId),
  );
}

export function hasCompleted(progress, objectiveId) {
  return completedObjectiveIds(progress).has(objectiveId);
}

export function recordOutcome(progress, entry) {
  const current = restoreProgress(progress);
  if (!entry?.missionId || current.history.some((item) => item.missionId === entry.missionId)) {
    return { progress: current, awardedXp: 0, duplicate: true };
  }
  const alreadyComplete = entry.outcome === 'complete' && hasCompleted(current, entry.objectiveId);
  const xp = entry.outcome === 'complete' && !alreadyComplete ? Math.max(0, Number(entry.xp) || 0) : 0;
  const recorded = restoreEntry({ ...entry, xp });
  if (!recorded) return { progress: current, awardedXp: 0, duplicate: false };
  return {
    progress: {
      version: 1,
      totalXp: current.totalXp + xp,
      history: [recorded, ...current.history].slice(0, 200),
    },
    awardedXp: xp,
    duplicate: false,
  };
}

export function readProgress(storage) {
  try {
    return restoreProgress(JSON.parse(storage.getItem(PROGRESS_KEY) || 'null'));
  } catch {
    return emptyProgress();
  }
}

export function writeProgress(storage, progress) {
  storage.setItem(PROGRESS_KEY, JSON.stringify(restoreProgress(progress)));
}

export function createProgressStore(storage) {
  return {
    load() {
      return readProgress(storage);
    },
    save(progress) {
      writeProgress(storage, progress);
      return restoreProgress(progress);
    },
    record(entry) {
      const result = recordOutcome(readProgress(storage), entry);
      writeProgress(storage, result.progress);
      return result;
    },
  };
}

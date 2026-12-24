export const PROGRESS_KEY: string;
export const XP_PER_LEVEL: number;

export type MissionOutcome = 'complete' | 'failed' | 'aborted';

export interface MissionHistoryEntry {
  missionId: string;
  objectiveId: string;
  name: string;
  outcome: MissionOutcome;
  xp: number;
  acceptedAt: number;
  endedAt: number;
}

export interface PlayerProgress {
  version: 1;
  totalXp: number;
  history: MissionHistoryEntry[];
}

export interface ProgressStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function emptyProgress(): PlayerProgress;
export function levelFromXp(totalXp: number): number;
export function xpIntoLevel(totalXp: number): number;
export function restoreProgress(saved: unknown): PlayerProgress;
export function completedObjectiveIds(progress: PlayerProgress): Set<string>;
export function hasCompleted(progress: PlayerProgress, objectiveId: string): boolean;
export function recordOutcome(progress: PlayerProgress, entry: Partial<MissionHistoryEntry> & { outcome?: string }): {
  progress: PlayerProgress;
  awardedXp: number;
  duplicate: boolean;
};
export function readProgress(storage: ProgressStorage): PlayerProgress;
export function writeProgress(storage: ProgressStorage, progress: PlayerProgress): void;
export function createProgressStore(storage: ProgressStorage): {
  load(): PlayerProgress;
  save(progress: PlayerProgress): PlayerProgress;
  record(entry: Partial<MissionHistoryEntry> & { outcome?: string }): {
    progress: PlayerProgress;
    awardedXp: number;
    duplicate: boolean;
  };
};

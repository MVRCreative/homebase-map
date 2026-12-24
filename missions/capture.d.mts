import type { Objective } from '../places/objectives.d.mts';

export const STALE_AFTER_MS: number;

export interface LocationFix {
  latitude: number;
  longitude: number;
  accuracy_m: number;
}

export interface MissionState {
  objectiveId: string;
  status: 'active' | 'complete';
  accumulatedMs: number;
  segmentStartedAt: number | null;
  lastFixAt: number | null;
  presence: 'inside' | 'outside' | 'uncertain' | 'stale';
  acceptedAt: number;
  completedAt: number | null;
}

export function classifyPresence(objective: Objective, fix: Partial<LocationFix> | null | undefined): {
  state: 'inside' | 'outside' | 'uncertain';
  distance_m: number | null;
  reason: string;
};
export function isStale(lastFixAt: number | null, now: number, staleAfterMs?: number): boolean;
export function createMission(objectiveId: string, now?: number): MissionState;
export function elapsedMs(mission: MissionState | null, now?: number): number;
export function remainingMs(mission: MissionState | null, durationS: number, now?: number): number;
export function pauseMission(mission: MissionState | null, now?: number): MissionState | null;
export function restoreMission(saved: unknown, now?: number): MissionState | null;
export function applyFix(mission: MissionState | null, objective: Objective, fix: Partial<LocationFix> | null | undefined, now?: number): MissionState | null;
export function applyTick(mission: MissionState | null, objective: Objective, now?: number): MissionState | null;
export function formatDuration(ms: number): string;

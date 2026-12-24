import type { Objective } from '../places/objectives.d.mts';

export const STALE_AFTER_MS: number;
export const LIVE_PHASES: string[];
export const TERMINAL_PHASES: string[];

export type MissionPhase = 'accepted' | 'en_route' | 'capturing' | 'complete' | 'failed' | 'aborted';
export type PresenceState = 'inside' | 'outside' | 'uncertain' | 'stale';
export type ProximityBand = 'inside' | 'approaching' | 'distant' | 'unknown';

export interface LocationFix {
  latitude: number;
  longitude: number;
  accuracy_m: number;
}

export interface MissionState {
  id: string;
  objectiveId: string;
  phase: MissionPhase;
  accumulatedMs: number;
  segmentStartedAt: number | null;
  lastFixAt: number | null;
  presence: PresenceState;
  acceptedAt: number;
  endedAt: number | null;
}

export function classifyPresence(objective: Objective, fix: Partial<LocationFix> | null | undefined): {
  state: 'inside' | 'outside' | 'uncertain';
  distance_m: number | null;
  reason: string;
};
export function isStale(lastFixAt: number | null, now: number, staleAfterMs?: number): boolean;
export function isLive(mission: MissionState | null | undefined): boolean;
export function isTerminal(mission: MissionState | null | undefined): boolean;
export function createMission(objectiveId: string, now?: number): MissionState;
export function elapsedMs(mission: MissionState | null, now?: number): number;
export function captureRemainingMs(mission: MissionState | null, durationS: number, now?: number): number;
export function captureProgress(mission: MissionState | null, durationS: number, now?: number): number;
export function deadlineRemainingMs(mission: MissionState | null, timeLimitS: number, now?: number): number;
export function remainingMs(mission: MissionState | null, durationS: number, now?: number): number;
export function pauseMission(mission: MissionState | null, now?: number): MissionState | null;
export function abortMission(mission: MissionState | null, now?: number): MissionState | null;
export function failMission(mission: MissionState | null, now?: number): MissionState | null;
export function deadlineExpired(mission: MissionState | null, objective: Objective, now?: number): boolean;
export function restoreMission(saved: unknown, now?: number): MissionState | null;
export function applyFix(mission: MissionState | null, objective: Objective, fix: Partial<LocationFix> | null | undefined, now?: number): MissionState | null;
export function applyTick(mission: MissionState | null, objective: Objective, now?: number): MissionState | null;
export function formatDuration(ms: number): string;
export function phaseLabel(phase: string): string;
export function proximityBand(distanceM: number | null | undefined, radiusM: number): ProximityBand;

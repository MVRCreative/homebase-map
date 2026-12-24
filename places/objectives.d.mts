export const OBJECTIVE_TYPES: Array<{ id: string; label: string }>;
export const DEFAULT_TYPE: 'capture';
export const DEFAULT_RADIUS_M: number;
export const DEFAULT_DURATION_S: number;
export const DEFAULT_TIME_LIMIT_S: number;
export const DEFAULT_REWARD_XP: number;
export const MIN_RADIUS_M: number;
export const MAX_RADIUS_M: number;
export const MIN_DURATION_S: number;
export const MAX_DURATION_S: number;
export const MIN_TIME_LIMIT_S: number;
export const MAX_TIME_LIMIT_S: number;

export interface Objective {
  id: string;
  name: string;
  description: string;
  type: 'capture';
  latitude: number;
  longitude: number;
  radius_m: number;
  duration_s: number;
  time_limit_s: number;
  reward_xp: number;
}

export function validateObjective(input: object): { ok: true; objective: Objective } | { ok: false; errors: string[] };
export function objectiveFeature(objective: Objective): {
  type: 'Feature';
  id: string;
  geometry: { type: 'Point'; coordinates: number[] };
  properties: Record<string, unknown>;
};
export function objectivesToGeoJSON(objectives: Objective[]): { type: 'FeatureCollection'; features: ReturnType<typeof objectiveFeature>[] };
export function objectivesFromGeoJSON(collection: { features?: unknown[] } | null | undefined): Objective[];
export function recordsFromBody(body: unknown): unknown[];

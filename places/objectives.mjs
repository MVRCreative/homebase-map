// OpenOps objective records. Capture is the only mission type in Phase 0.
// duration_s is the capture hold time. time_limit_s is the overall mission deadline.

export const OBJECTIVE_TYPES = [{ id: 'capture', label: 'Capture' }];
export const DEFAULT_TYPE = 'capture';
export const DEFAULT_RADIUS_M = 40;
export const DEFAULT_DURATION_S = 45;
export const DEFAULT_TIME_LIMIT_S = 3600;
export const DEFAULT_REWARD_XP = 100;
export const MIN_RADIUS_M = 10;
export const MAX_RADIUS_M = 5000;
export const MIN_DURATION_S = 15;
export const MAX_DURATION_S = 7200;
export const MIN_TIME_LIMIT_S = 300;
export const MAX_TIME_LIMIT_S = 86400;

const TYPES = new Set(OBJECTIVE_TYPES.map((item) => item.id));

function text(value) {
  if (value == null) return undefined;
  const trimmed = String(value).trim();
  return trimmed || undefined;
}

function finite(value) {
  if (value == null || value === '') return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

export function validateObjective(input) {
  const errors = [];
  const name = text(input?.name);
  if (!name) errors.push('Name the objective.');
  const description = text(input?.description) || '';
  const type = text(input?.type) || DEFAULT_TYPE;
  if (!TYPES.has(type)) errors.push('Choose a supported objective type.');
  const latitude = finite(input?.latitude ?? input?.lat);
  const longitude = finite(input?.longitude ?? input?.lon);
  if (latitude == null || latitude < -90 || latitude > 90) errors.push('Latitude must be between -90 and 90.');
  if (longitude == null || longitude < -180 || longitude > 180) errors.push('Longitude must be between -180 and 180.');
  const radius_m = finite(input?.radius_m) ?? DEFAULT_RADIUS_M;
  if (radius_m < MIN_RADIUS_M || radius_m > MAX_RADIUS_M) {
    errors.push(`Radius must be between ${MIN_RADIUS_M} and ${MAX_RADIUS_M} meters.`);
  }
  const duration_s = finite(input?.duration_s) ?? DEFAULT_DURATION_S;
  if (duration_s < MIN_DURATION_S || duration_s > MAX_DURATION_S) {
    errors.push(`Capture duration must be between ${MIN_DURATION_S} and ${MAX_DURATION_S} seconds.`);
  }
  const time_limit_s = finite(input?.time_limit_s) ?? DEFAULT_TIME_LIMIT_S;
  if (time_limit_s < MIN_TIME_LIMIT_S || time_limit_s > MAX_TIME_LIMIT_S) {
    errors.push(`Mission time limit must be between ${MIN_TIME_LIMIT_S} and ${MAX_TIME_LIMIT_S} seconds.`);
  }
  const reward_xp = finite(input?.reward_xp) ?? DEFAULT_REWARD_XP;
  if (reward_xp < 0 || reward_xp > 100000) errors.push('XP reward must be between 0 and 100000.');
  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    objective: {
      id: text(input.id) || `obj_${crypto.randomUUID()}`,
      name,
      description,
      type,
      latitude,
      longitude,
      radius_m,
      duration_s,
      time_limit_s,
      reward_xp,
    },
  };
}

export function objectiveFeature(objective) {
  return {
    type: 'Feature',
    id: objective.id,
    geometry: { type: 'Point', coordinates: [objective.longitude, objective.latitude] },
    properties: { ...objective, feature_kind: 'objective' },
  };
}

export function objectivesToGeoJSON(objectives) {
  return {
    type: 'FeatureCollection',
    features: objectives.map((objective) => objectiveFeature(objective)),
  };
}

export function objectivesFromGeoJSON(collection) {
  const features = Array.isArray(collection?.features) ? collection.features : [];
  const objectives = [];
  for (const feature of features) {
    const coordinates = feature?.geometry?.coordinates;
    const properties = feature?.properties || {};
    const result = validateObjective({
      ...properties,
      id: properties.id || feature?.id,
      longitude: properties.longitude ?? coordinates?.[0],
      latitude: properties.latitude ?? coordinates?.[1],
    });
    if (result.ok) objectives.push(result.objective);
  }
  return objectives;
}

export function recordsFromBody(body) {
  if (Array.isArray(body?.records)) return body.records;
  if (Array.isArray(body?.objectives?.records)) return body.objectives.records;
  if (Array.isArray(body?.objectives?.features)) return objectivesFromGeoJSON(body.objectives);
  if (Array.isArray(body?.features)) return objectivesFromGeoJSON(body);
  return [];
}

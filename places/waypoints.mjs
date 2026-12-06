// User waypoints. They are private. Public exports of this collection are always empty.

export const WAYPOINT_CATEGORIES = [
  { id: 'general', label: 'General' },
  { id: 'home', label: 'Home' },
  { id: 'camp', label: 'Camp' },
  { id: 'water', label: 'Water' },
  { id: 'meet', label: 'Meeting point' },
  { id: 'medical', label: 'Medical' },
  { id: 'supply', label: 'Supply' },
  { id: 'radio', label: 'Radio' },
];

export const WAYPOINT_ICONS = [
  { id: 'flag', label: 'Flag', glyph: '●' },
  { id: 'home', label: 'Home', glyph: 'H' },
  { id: 'camp', label: 'Camp', glyph: 'C' },
  { id: 'water', label: 'Water', glyph: 'W' },
  { id: 'meet', label: 'Meeting', glyph: 'M' },
  { id: 'medical', label: 'Medical', glyph: '+' },
  { id: 'supply', label: 'Supply', glyph: 'S' },
  { id: 'radio', label: 'Radio', glyph: 'R' },
];

const CATEGORIES = new Set(WAYPOINT_CATEGORIES.map((item) => item.id));
const ICONS = new Set(WAYPOINT_ICONS.map((item) => item.id));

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

export function waypointGlyph(waypoint) {
  if (waypoint.icon === 'custom' && waypoint.mark) return waypoint.mark;
  return WAYPOINT_ICONS.find((item) => item.id === waypoint.icon)?.glyph || '●';
}

export function validateWaypoint(input) {
  const errors = [];
  const name = text(input?.name);
  if (!name) errors.push('Name the waypoint.');
  const category = text(input?.category) || 'general';
  if (!CATEGORIES.has(category)) errors.push('Choose a waypoint category.');
  const latitude = finite(input?.latitude ?? input?.lat);
  const longitude = finite(input?.longitude ?? input?.lon);
  if (latitude == null || latitude < -90 || latitude > 90) errors.push('Latitude must be between -90 and 90.');
  if (longitude == null || longitude < -180 || longitude > 180) errors.push('Longitude must be between -180 and 180.');
  const icon = text(input?.icon) || 'flag';
  if (!ICONS.has(icon) && icon !== 'custom') errors.push('Choose an icon.');
  const mark = text(input?.mark);
  if (icon === 'custom' && (!mark || !/^[A-Za-z0-9+]{1,2}$/.test(mark))) errors.push('A custom mark is one or two letters or digits.');
  if (errors.length) return { ok: false, errors };
  const waypoint = {
    id: text(input.id) || `wp_${crypto.randomUUID()}`,
    name,
    category,
    latitude,
    longitude,
    icon,
    visibility: 'private',
  };
  if (mark && icon === 'custom') waypoint.mark = mark;
  for (const key of ['description', 'notes']) {
    const value = text(input[key]);
    if (value) waypoint[key] = value;
  }
  return { ok: true, waypoint };
}

export function waypointFeature(waypoint) {
  return {
    type: 'Feature',
    id: waypoint.id,
    geometry: { type: 'Point', coordinates: [waypoint.longitude, waypoint.latitude] },
    properties: { ...waypoint, glyph: waypointGlyph(waypoint), feature_kind: 'waypoint' },
  };
}

export function publicWaypointExport() {
  return { type: 'FeatureCollection', features: [] };
}

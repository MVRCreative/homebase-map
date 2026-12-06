export const WAYPOINT_CATEGORIES: Array<{ id: string; label: string }>;
export const WAYPOINT_ICONS: Array<{ id: string; label: string; glyph: string }>;

export function validateWaypoint(input: object): { ok: true; waypoint: Waypoint } | { ok: false; errors: string[] };
export function waypointFeature(waypoint: Waypoint): { type: 'Feature'; geometry: { type: 'Point'; coordinates: number[] }; properties: Record<string, unknown> };
export function publicWaypointExport(): { type: 'FeatureCollection'; features: [] };

interface Waypoint {
  id: string;
  name: string;
  category: string;
  latitude: number;
  longitude: number;
  icon: string;
  visibility: 'private';
  mark?: string;
  description?: string;
  notes?: string;
}

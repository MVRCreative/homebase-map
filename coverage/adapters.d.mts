export function importAuthorizedFile(
  providerId: string,
  text: string,
  options?: { permitted?: boolean; authorized?: boolean },
): {
  ok: boolean;
  errors: string[];
  stations: Array<Record<string, unknown>>;
  polygons: Array<{ type: 'Feature'; geometry: { type: string; coordinates: number[] | number[][] | number[][][] }; properties: Record<string, unknown> }>;
};

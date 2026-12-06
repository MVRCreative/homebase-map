export const SERVICE_CATEGORIES: Array<{ id: string; label: string; color: string; glyph: string; maki: string }>;

export function serviceCategory(id: string): { id: string; label: string; color: string; glyph: string; maki: string } | undefined;
export function validServiceFeature(feature: { geometry?: { type?: string; coordinates?: number[] }; properties?: Record<string, unknown> }): boolean;

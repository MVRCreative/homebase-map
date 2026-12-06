import type { Feature, FeatureCollection, Polygon } from 'geojson';

export const STATION_CATEGORIES: Array<{ id: string; label: string; color: string; glyph: string }>;
export const ESTIMATE_DISCLAIMER: string;
export const HYPOTHETICAL_DISCLAIMER: string;
export const PUBLISHED_DISCLAIMER: string;
export const COVERAGE_UNKNOWN: string;
export function coverageStatement(station: { radius_m?: number }): string;

export function circlePolygon(longitude: number, latitude: number, radiusM: number, steps?: number): Polygon | null;
export function featuresToCsv(collection: FeatureCollection): string;
export function csvToFeatures(text: string): { ok: boolean; errors: string[]; features: Feature[] };
export function publicExport(collection: FeatureCollection): FeatureCollection;
export function stationFeature(station: object): Feature;
export function validateObservation(input: object): { ok: true; observation: object } | { ok: false; errors: string[] };
export function validateStation(input: object): { ok: true; station: object } | { ok: false; errors: string[] };

export interface MeasurePoint {
  id: string;
  name: string;
  longitude: number;
  latitude: number;
  number: number;
  autoName: boolean;
}

export interface MeasureSequence {
  id: string;
  name: string;
  visible: boolean;
  points: MeasurePoint[];
}

export interface SegmentMetric {
  from: number;
  to: number;
  meters: number;
}

export interface History<T> {
  past: T[];
  present: T;
  future: T[];
}

export function distanceMeters(a: { longitude: number; latitude: number }, b: { longitude: number; latitude: number }): number;
export function formatDistance(meters: number, style?: 'short' | 'long'): string;
export function midpoint(a: { longitude: number; latitude: number }, b: { longitude: number; latitude: number }): { longitude: number; latitude: number };
export function createSequence(name?: string): MeasureSequence;
export function addPoint(sequence: MeasureSequence, longitude: number, latitude: number, index?: number): MeasureSequence;
export function removePoint(sequence: MeasureSequence, id: string): MeasureSequence;
export function movePoint(sequence: MeasureSequence, id: string, longitude: number, latitude: number): MeasureSequence;
export function renamePoint(sequence: MeasureSequence, id: string, name: string): MeasureSequence;
export function renameSequence(sequence: MeasureSequence, name: string): MeasureSequence;
export function sequenceMetrics(sequence: MeasureSequence): { segments: SegmentMetric[]; totalMeters: number };
export function sequencesToGeoJSON(sequences: MeasureSequence[]): { type: 'FeatureCollection'; features: Array<{ type: 'Feature'; geometry: { type: string }; properties: Record<string, unknown> }> };
export function sequencesFromGeoJSON(collection: { features?: unknown[] }): MeasureSequence[];
export function waypointRecords(sequences: MeasureSequence[]): Array<Record<string, unknown>>;
export function historyStart<T>(present: T): History<T>;
export function historyCommit<T>(history: History<T>, present: T): History<T>;
export function historyUndo<T>(history: History<T>): History<T>;
export function historyRedo<T>(history: History<T>): History<T>;

export interface EditorControl {
  type: 'color' | 'number' | 'boolean' | 'select' | 'text';
  label: string;
  path: string;
  min?: number;
  max?: number;
  step?: number;
  title?: string;
  options?: Array<{ value: string | number; label: string }>;
}

export interface EditorGroup {
  id: string;
  title: string;
  controls: EditorControl[];
}

export interface EditorSection {
  id: string;
  title: string;
  note?: string;
  controls?: EditorControl[];
  groups?: EditorGroup[];
}

export const EDITOR_SECTIONS: EditorSection[];

import type { StyleSpecification } from 'mapbox-gl';
import { EDITOR_SECTIONS, type EditorControl, type EditorSection } from '../../design/editor-schema.mjs';

type Tokens = Record<string, unknown>;

interface DesignResponse {
  tokens?: Tokens;
  baseline?: Tokens;
  style?: StyleSpecification;
  error?: string;
  ok?: boolean;
  presets?: string[];
  id?: string;
}

export function mountEditor(options: {
  root: HTMLElement;
  actions: HTMLElement;
  status: HTMLElement;
  onStyle: (style: StyleSpecification) => void;
  report: (message: string) => void;
}): void {
  const { root, actions, status, onStyle, report } = options;
  let tokens: Tokens = {};
  let baseline: Tokens = {};
  let history: Tokens[] = [];
  let index = 0;
  let previewGen = 0;
  let timer = 0;
  let drafting = false;

  const controls = sectionsControls();
  renderActions();
  renderForm();
  load().catch((error: unknown) => report(errorText(error)));

  function renderActions(): void {
    actions.replaceChildren();
    const undo = button('Undo', () => step(-1));
    const redo = button('Redo', () => step(1));
    undo.id = 'editor-undo';
    redo.id = 'editor-redo';
    const preset = document.createElement('input');
    preset.type = 'text';
    preset.placeholder = 'Preset name';
    preset.setAttribute('aria-label', 'Preset name');
    preset.id = 'preset-name';
    const file = document.createElement('input');
    file.type = 'file';
    file.accept = 'application/json';
    file.hidden = true;
    file.addEventListener('change', () => {
      const chosen = file.files?.[0];
      if (chosen) importFile(chosen).catch((error: unknown) => report(errorText(error)));
      file.value = '';
    });
    actions.append(
      undo,
      redo,
      button('Restore baseline', () => restoreBaseline()),
      button('Export JSON', () => download()),
      button('Import JSON', () => file.click()),
      preset,
      button('Save preset', () => savePreset(preset.value).catch((error: unknown) => report(errorText(error)))),
      button('Save to repository', () => saveTokens().catch((error: unknown) => report(errorText(error)))),
      file,
    );
  }

  function renderForm(): void {
    root.replaceChildren();
    for (const section of EDITOR_SECTIONS) {
      const details = document.createElement('details');
      details.open = section.id === 'terrain';
      const summary = document.createElement('summary');
      summary.textContent = section.title;
      details.append(summary);
      if (section.note) {
        const note = document.createElement('p');
        note.className = 'editor-note';
        note.textContent = section.note;
        details.append(note);
      }
      const reset = button('Reset section', () => resetPaths(sectionPaths(section)));
      details.append(reset);
      for (const control of section.controls || []) details.append(field(control));
      for (const group of section.groups || []) {
        const block = document.createElement('fieldset');
        const legend = document.createElement('legend');
        legend.textContent = group.title;
        block.append(legend);
        for (const control of group.controls) block.append(field(control));
        details.append(block);
      }
      root.append(details);
    }
  }

  function field(control: EditorControl): HTMLElement {
    const row = document.createElement('div');
    row.className = 'field';
    const label = document.createElement('label');
    label.textContent = control.label;
    if (control.title) label.title = control.title;
    const input = controlInput(control);
    input.dataset.path = control.path;
    input.addEventListener('change', () => commit(control.path, readInput(control, input)));
    if (input instanceof HTMLInputElement && (input.type === 'number' || input.type === 'text' || input.type === 'color')) {
      input.addEventListener('input', () => commit(control.path, readInput(control, input), true));
    }
    const reset = button('Reset', () => commit(control.path, readPath(baseline, control.path)));
    reset.className = 'text-button';
    label.append(document.createElement('span'));
    row.append(label, input, reset);
    return row;
  }

  function paintFields(): void {
    for (const input of root.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-path]')) {
      const path = input.dataset.path;
      if (!path) continue;
      const control = controls.find((item) => item.path === path);
      if (!control) continue;
      writeInput(control, input, readPath(tokens, path));
    }
    updateHistoryButtons();
  }

  function updateHistoryButtons(): void {
    const undo = actions.querySelector<HTMLButtonElement>('#editor-undo');
    const redo = actions.querySelector<HTMLButtonElement>('#editor-redo');
    if (undo) undo.disabled = index <= 0;
    if (redo) redo.disabled = index >= history.length - 1;
  }

  function commit(path: string, value: unknown, live = false): void {
    const next = writePath(tokens, path, value);
    if (JSON.stringify(next) === JSON.stringify(tokens)) return;
    tokens = next;
    if (live) {
      if (!drafting) pushHistory();
      else replaceHistoryTip();
      drafting = true;
    } else if (drafting) {
      replaceHistoryTip();
      drafting = false;
    } else pushHistory();
    if (live) updateHistoryButtons();
    else paintFields();
    schedulePreview();
  }

  function pushHistory(): void {
    history = history.slice(0, index + 1);
    history.push(structuredClone(tokens));
    if (history.length > 40) history.shift();
    index = history.length - 1;
  }

  function replaceHistoryTip(): void {
    history[index] = structuredClone(tokens);
  }

  function step(direction: number): void {
    const next = index + direction;
    const snapshot = history[next];
    if (!snapshot) return;
    index = next;
    tokens = structuredClone(snapshot);
    drafting = false;
    paintFields();
    schedulePreview();
  }

  function resetPaths(paths: string[]): void {
    let next = tokens;
    for (const path of paths) next = writePath(next, path, readPath(baseline, path));
    tokens = next;
    drafting = false;
    pushHistory();
    paintFields();
    schedulePreview();
  }

  function schedulePreview(): void {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => { preview().catch((error: unknown) => report(errorText(error))); }, 200);
  }

  async function preview(): Promise<void> {
    const gen = ++previewGen;
    status.textContent = 'Updating map…';
    const body = await post('/api/design/preview', { tokens });
    if (gen !== previewGen) return;
    if (!body.style) throw new Error(body.error || 'The preview style did not build.');
    status.textContent = 'Previewing unsaved design changes.';
    onStyle(body.style);
  }

  async function load(): Promise<void> {
    const body = await get('/api/design/tokens');
    if (!body.tokens || !body.baseline) throw new Error(body.error || 'Design tokens did not load.');
    tokens = body.tokens;
    baseline = body.baseline;
    history = [structuredClone(tokens)];
    index = 0;
    paintFields();
    status.textContent = 'Showing the saved design tokens.';
  }

  async function saveTokens(): Promise<void> {
    const body = await post('/api/design/tokens', { tokens });
    if (!body.ok) throw new Error(body.error || 'The tokens were not saved.');
    status.textContent = 'Saved design/tokens.json. Nothing was published.';
  }

  async function savePreset(name: string): Promise<void> {
    const body = await post('/api/design/presets', { name, tokens });
    if (!body.ok) throw new Error(body.error || 'The preset was not saved.');
    status.textContent = `Saved preset ${body.id}.`;
  }

  function restoreBaseline(): void {
    tokens = structuredClone(baseline);
    pushHistory();
    paintFields();
    schedulePreview();
    status.textContent = 'Restored the working baseline in the preview. Save to write it back.';
  }

  function download(): void {
    const blob = new Blob([`${JSON.stringify(tokens, null, 2)}\n`], { type: 'application/json' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'homebase-tokens.json';
    link.click();
    URL.revokeObjectURL(link.href);
  }

  async function importFile(file: File): Promise<void> {
    const parsed = JSON.parse(await file.text()) as Tokens;
    const candidate = parsed.color ? parsed : (parsed.tokens as Tokens | undefined);
    if (!candidate?.color) throw new Error('That file is not a Homebase token document.');
    tokens = candidate;
    pushHistory();
    paintFields();
    schedulePreview();
    status.textContent = 'Imported tokens into the preview. Save to write them into the repository.';
  }
}

function sectionsControls(): EditorControl[] {
  const list: EditorControl[] = [];
  for (const section of EDITOR_SECTIONS) {
    list.push(...(section.controls || []));
    for (const group of section.groups || []) list.push(...group.controls);
  }
  return list;
}

function sectionPaths(section: EditorSection): string[] {
  return [
    ...(section.controls || []).map((control) => control.path),
    ...(section.groups || []).flatMap((group) => group.controls.map((control) => control.path)),
  ];
}

function controlInput(control: EditorControl): HTMLInputElement | HTMLSelectElement {
  if (control.type === 'boolean') {
    const input = document.createElement('input');
    input.type = 'checkbox';
    return input;
  }
  if (control.type === 'select') {
    const select = document.createElement('select');
    for (const option of control.options || []) {
      const item = document.createElement('option');
      item.value = String(option.value);
      item.textContent = option.label;
      select.append(item);
    }
    return select;
  }
  const input = document.createElement('input');
  input.type = control.type === 'number' ? 'number' : control.type === 'color' ? 'color' : 'text';
  if (control.type === 'number') {
    input.min = String(control.min ?? 0);
    input.max = String(control.max ?? 100);
    input.step = String(control.step ?? 1);
  }
  return input;
}

function readInput(control: EditorControl, input: HTMLInputElement | HTMLSelectElement): unknown {
  if (input instanceof HTMLInputElement && input.type === 'checkbox') return input.checked;
  if (control.type === 'number') return Number(input.value);
  if (control.type === 'select') {
    const sample = control.options?.[0]?.value;
    return typeof sample === 'number' ? Number(input.value) : input.value;
  }
  return input.value;
}

function writeInput(control: EditorControl, input: HTMLInputElement | HTMLSelectElement, value: unknown): void {
  if (input instanceof HTMLInputElement && input.type === 'checkbox') {
    input.checked = value === true;
    return;
  }
  if (input instanceof HTMLInputElement && input.type === 'color') {
    const hex = typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value) ? value : '#000000';
    input.value = hex;
    return;
  }
  input.value = value == null ? '' : String(value);
}

function readPath(source: unknown, path: string): unknown {
  let current: unknown = source;
  for (const key of path.split('.')) {
    if (!current || typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}

function writePath(source: Tokens, path: string, value: unknown): Tokens {
  const clone = structuredClone(source);
  const keys = path.split('.');
  let current: Record<string, unknown> = clone;
  for (const key of keys.slice(0, -1)) {
    const next = current[key];
    if (!next || typeof next !== 'object' || Array.isArray(next)) current[key] = {};
    current = current[key] as Record<string, unknown>;
  }
  const last = keys.at(-1);
  if (last) current[last] = value;
  return clone;
}

function button(label: string, onClick: () => void): HTMLButtonElement {
  const element = document.createElement('button');
  element.type = 'button';
  element.textContent = label;
  element.addEventListener('click', onClick);
  return element;
}

async function get(url: string): Promise<DesignResponse> {
  const response = await fetch(url);
  return response.json() as Promise<DesignResponse>;
}

async function post(url: string, body: unknown): Promise<DesignResponse> {
  const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return response.json() as Promise<DesignResponse>;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

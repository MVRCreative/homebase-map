import type { Feature, FeatureCollection } from 'geojson';
import type { GeoJSONSource, Map as MapboxMap } from 'mapbox-gl';
import { circlePolygon } from '../../coverage/model.mjs';
import {
  DEFAULT_DURATION_S, DEFAULT_RADIUS_M, DEFAULT_REWARD_XP, OBJECTIVE_TYPES,
  objectivesFromGeoJSON, objectivesToGeoJSON, validateObjective, type Objective,
} from '../../places/objectives.mjs';
import {
  applyFix, applyTick, createMission, formatDuration, remainingMs, restoreMission, type MissionState,
} from '../../missions/capture.mjs';
import { holdScreen, startWatch, stopWatch, type LocateFix } from './locate';

const OBJECTIVE_KEY = 'openops.objectives.v1';
const MISSION_KEY = 'openops.mission.v1';
const POINTS = 'oo-obj';
const AREAS = 'oo-obj-areas';
const PLAYER = 'oo-player';
export const OBJECTIVE_LAYERS = ['oo-obj-fill', 'oo-obj-line', 'oo-obj-point', 'oo-player-dot'];
const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };

interface MapHit {
  layer?: { id?: string };
  properties?: { id?: string } | null;
}

export function mountObjectives(options: {
  root: HTMLElement;
  inspector: HTMLElement;
  hud: HTMLElement;
  getMap: () => MapboxMap | undefined;
  report: (message: string) => void;
  admin: boolean;
}): {
  onStyleLoad: () => void;
  handleMapClick: (longitude: number, latitude: number, features: MapHit[]) => boolean;
} {
  const { root, inspector, hud, getMap, report, admin } = options;
  let objectives: Objective[] = [];
  let selected = '';
  let placing = false;
  let editing: Partial<Objective> | null = null;
  let mission: MissionState | null = restoreMission(readJson(MISSION_KEY));
  let watchId: number | null = null;
  let latestFix: LocateFix | null = null;
  let tickTimer = 0;
  let screenLock: { release: () => void } | null = null;

  render();
  paintHud();
  restore().catch((error: unknown) => report(messageOf(error)));
  window.addEventListener('pagehide', () => endWatch());

  async function restore(): Promise<void> {
    try {
      const response = await fetch('/api/objectives');
      if (response.ok) {
        const body = await response.json() as { objectives?: FeatureCollection };
        const hosted = objectivesFromGeoJSON(body.objectives || EMPTY);
        objectives = hosted.length ? hosted : objectivesFromGeoJSON(readJson(OBJECTIVE_KEY) as FeatureCollection);
        rememberObjectives();
      } else {
        objectives = objectivesFromGeoJSON(readJson(OBJECTIVE_KEY) as FeatureCollection);
      }
    } catch {
      objectives = objectivesFromGeoJSON(readJson(OBJECTIVE_KEY) as FeatureCollection);
    }
    if (mission && !objectives.some((item) => item.id === mission?.objectiveId) && mission.status !== 'complete') {
      abandonMission();
    } else if (mission?.status === 'active') {
      beginMissionWatch();
    }
    render();
    syncMap();
    paintHud();
  }

  function persistObjectives(): void {
    rememberObjectives();
    if (!admin) return;
    fetch('/api/objectives', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ records: objectives }),
    }).then(async (response) => {
      if (response.ok) return;
      const body = await response.json() as { error?: string };
      report(body.error || 'Objectives stayed in this browser. The host file was not updated.');
    }).catch((error: unknown) => report(messageOf(error)));
  }

  function rememberObjectives(): void {
    localStorage.setItem(OBJECTIVE_KEY, JSON.stringify(objectivesToGeoJSON(objectives)));
  }

  function persistMission(): void {
    if (!mission) localStorage.removeItem(MISSION_KEY);
    else localStorage.setItem(MISSION_KEY, JSON.stringify(mission));
  }

  function render(): void {
    root.replaceChildren();
    const intro = document.createElement('p');
    intro.className = 'quiet';
    intro.textContent = admin
      ? 'Admin mode. Click New objective, then tap the map to place it.'
      : 'Select an objective, accept the mission, then travel to the marked area.';
    root.append(intro);

    if (admin) root.append(adminActions());
    if (!objectives.length) {
      const empty = document.createElement('p');
      empty.className = 'quiet';
      empty.textContent = admin ? 'No objectives yet.' : 'No objectives are available.';
      root.append(empty);
    }
    for (const objective of objectives) root.append(objectiveRow(objective));
    if (admin && editing) root.append(editorForm());
    root.append(transfer());
  }

  function adminActions(): HTMLElement {
    const row = document.createElement('div');
    row.className = 'row-actions';
    row.append(action('New objective', () => {
      editing = {
        name: '',
        description: '',
        type: 'capture',
        radius_m: DEFAULT_RADIUS_M,
        duration_s: DEFAULT_DURATION_S,
        reward_xp: DEFAULT_REWARD_XP,
      };
      placing = true;
      selected = '';
      render();
      showPlaceHint();
    }));
    return row;
  }

  function objectiveRow(objective: Objective): HTMLElement {
    const block = document.createElement('section');
    block.className = 'route';
    if (objective.id === selected) block.classList.add('active');
    const head = document.createElement('div');
    head.className = 'route-head';
    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'text-button';
    open.textContent = objective.name;
    open.addEventListener('click', () => selectObjective(objective.id, true));
    head.append(open);
    if (admin) {
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'text-button';
      edit.textContent = 'Edit';
      edit.addEventListener('click', () => {
        editing = { ...objective };
        placing = false;
        selected = objective.id;
        render();
      });
      head.append(edit);
    }
    block.append(head);
    const meta = document.createElement('p');
    meta.className = 'quiet';
    meta.textContent = `${labelType(objective.type)} · ${objective.radius_m} m · ${formatDuration(objective.duration_s * 1000)} · ${objective.reward_xp} XP`;
    block.append(meta);
    return block;
  }

  function editorForm(): HTMLElement {
    const form = document.createElement('form');
    form.className = 'stack';
    form.append(
      field('Name', textInput('name', String(editing?.name || ''))),
      field('Description', textInput('description', String(editing?.description || ''))),
      field('Type', typeSelect(String(editing?.type || 'capture'))),
      field('Radius meters', numberInput('radius_m', Number(editing?.radius_m ?? DEFAULT_RADIUS_M), 1)),
      field('Duration minutes', numberInput('duration_min', Number(((editing?.duration_s ?? DEFAULT_DURATION_S) / 60).toFixed(2)), 0.25)),
      field('XP reward', numberInput('reward_xp', Number(editing?.reward_xp ?? DEFAULT_REWARD_XP), 1)),
    );
    const coords = document.createElement('p');
    coords.className = 'quiet';
    coords.textContent = Number.isFinite(editing?.latitude) && Number.isFinite(editing?.longitude)
      ? `${editing?.latitude?.toFixed(5)}, ${editing?.longitude?.toFixed(5)}`
      : 'No location yet.';
    const pick = action(placing ? 'Tap the map' : 'Choose on map', () => {
      captureEditing();
      placing = true;
      showPlaceHint();
      render();
    });
    const save = action('Save objective', () => undefined);
    save.type = 'submit';
    const cancel = action('Cancel', () => {
      editing = null;
      placing = false;
      render();
    });
    const buttons = document.createElement('div');
    buttons.className = 'row-actions';
    buttons.append(pick, save, cancel);
    if (editing?.id) {
      buttons.append(action('Delete', () => {
        objectives = objectives.filter((item) => item.id !== editing?.id);
        if (mission?.objectiveId === editing?.id) abandonMission();
        editing = null;
        placing = false;
        persistObjectives();
        render();
        syncMap();
      }));
    }
    form.append(coords, buttons);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      saveEditing(new FormData(form));
    });
    return form;
  }

  function captureEditing(): void {
    if (!editing) return;
    const form = root.querySelector('form');
    if (!(form instanceof HTMLFormElement)) return;
    const data = new FormData(form);
    const minutes = Number(data.get('duration_min'));
    editing = {
      ...editing,
      name: String(data.get('name') || ''),
      description: String(data.get('description') || ''),
      type: 'capture',
      radius_m: Number(data.get('radius_m') || editing.radius_m || DEFAULT_RADIUS_M),
      duration_s: Number.isFinite(minutes) ? Math.round(minutes * 60) : (editing.duration_s || DEFAULT_DURATION_S),
      reward_xp: Number(data.get('reward_xp') || editing.reward_xp || DEFAULT_REWARD_XP),
    };
  }

  function saveEditing(data: FormData): void {
    const minutes = Number(data.get('duration_min'));
    const result = validateObjective({
      id: editing?.id,
      name: data.get('name'),
      description: data.get('description'),
      type: data.get('type'),
      latitude: editing?.latitude,
      longitude: editing?.longitude,
      radius_m: data.get('radius_m'),
      duration_s: Number.isFinite(minutes) ? Math.round(minutes * 60) : DEFAULT_DURATION_S,
      reward_xp: data.get('reward_xp'),
    });
    if (!result.ok) {
      report(result.errors[0] || 'The objective could not be saved.');
      return;
    }
    const index = objectives.findIndex((item) => item.id === result.objective.id);
    if (index >= 0) objectives[index] = result.objective;
    else objectives.push(result.objective);
    selected = result.objective.id;
    editing = null;
    placing = false;
    persistObjectives();
    render();
    syncMap();
    selectObjective(selected, true);
  }

  function transfer(): HTMLElement {
    const block = document.createElement('div');
    block.className = 'row-actions';
    const file = document.createElement('input');
    file.type = 'file';
    file.accept = '.geojson,.json,application/geo+json';
    file.hidden = true;
    file.addEventListener('change', () => {
      const chosen = file.files?.[0];
      if (chosen) importFile(chosen).catch((error: unknown) => report(messageOf(error)));
      file.value = '';
    });
    block.append(
      action('Import GeoJSON', () => file.click()),
      action('Export GeoJSON', () => download('openops-objectives.geojson', JSON.stringify(objectivesToGeoJSON(objectives), null, 2)), objectives.length === 0),
      file,
    );
    const note = document.createElement('p');
    note.className = 'quiet';
    note.textContent = admin
      ? 'Objectives are saved on this computer. Export GeoJSON to move them by file.'
      : 'Objectives come from this OpenOps host.';
    block.append(note);
    return block;
  }

  async function importFile(file: File): Promise<void> {
    const imported = objectivesFromGeoJSON(JSON.parse(await file.text()) as FeatureCollection);
    if (!imported.length) throw new Error('No objectives with coordinates were found.');
    const next = objectives.slice();
    for (const objective of imported) {
      const index = next.findIndex((item) => item.id === objective.id);
      if (index >= 0) next[index] = objective;
      else next.push(objective);
    }
    objectives = next;
    persistObjectives();
    render();
    syncMap();
  }

  function selectObjective(id: string, fly: boolean): void {
    const objective = objectives.find((item) => item.id === id);
    if (!objective) return;
    selected = id;
    inspector.dataset.owner = 'objectives';
    inspector.hidden = false;
    inspector.replaceChildren();
    const lines = [
      objective.name,
      objective.description,
      `${labelType(objective.type)} · ${objective.radius_m} m · ${formatDuration(objective.duration_s * 1000)}`,
      `${objective.reward_xp} XP`,
    ].filter(Boolean);
    for (const line of lines) {
      const p = document.createElement('p');
      p.textContent = line;
      inspector.append(p);
    }
    if (!admin) {
      const accept = action(mission?.objectiveId === objective.id && mission.status === 'active' ? 'Mission accepted' : 'Accept mission', () => {
        acceptMission(objective);
      }, mission?.status === 'active');
      inspector.append(accept);
    }
    if (fly) {
      getMap()?.easeTo({ center: [objective.longitude, objective.latitude], zoom: Math.max(getMap()?.getZoom() || 14, 15), duration: 400 });
    }
    render();
    syncMap();
  }

  function acceptMission(objective: Objective): void {
    if (mission?.status === 'active' && mission.objectiveId !== objective.id) {
      report('Finish or abandon the current mission first.');
      return;
    }
    mission = createMission(objective.id);
    persistMission();
    beginMissionWatch();
    paintHud();
    selectObjective(objective.id, false);
  }

  function beginMissionWatch(): void {
    endWatch();
    watchId = startWatch({
      onFix: (fix) => {
        latestFix = fix;
        const objective = currentObjective();
        if (!objective || !mission) return;
        mission = applyFix(mission, objective, fix, Date.now());
        persistMission();
        syncMap();
        paintHud();
        if (mission?.status === 'complete') completeMission(objective);
      },
      onError: (message) => report(message),
    });
    tickTimer = window.setInterval(() => {
      const objective = currentObjective();
      if (!objective || !mission) return;
      mission = applyTick(mission, objective, Date.now());
      persistMission();
      paintHud();
      if (mission?.status === 'complete') completeMission(objective);
    }, 250);
    void holdScreen().then((lock) => { screenLock = lock; });
  }

  function completeMission(objective: Objective): void {
    endWatch();
    persistMission();
    paintHud();
    inspector.dataset.owner = 'objectives';
    inspector.hidden = false;
    inspector.replaceChildren();
    const done = document.createElement('p');
    done.textContent = `Mission complete. ${objective.name} captured. ${objective.reward_xp} XP.`;
    inspector.append(done);
    report(`Mission complete: ${objective.name}`);
  }

  function abandonMission(): void {
    endWatch();
    mission = null;
    latestFix = null;
    persistMission();
    paintHud();
    syncMap();
  }

  function endWatch(): void {
    stopWatch(watchId);
    watchId = null;
    window.clearInterval(tickTimer);
    tickTimer = 0;
    screenLock?.release();
    screenLock = null;
  }

  function currentObjective(): Objective | undefined {
    return objectives.find((item) => item.id === mission?.objectiveId);
  }

  function paintHud(): void {
    const objective = currentObjective();
    if (!mission || !objective) {
      hud.hidden = true;
      hud.replaceChildren();
      return;
    }
    hud.hidden = false;
    hud.replaceChildren();
    const title = document.createElement('p');
    title.className = 'mission-title';
    title.textContent = objective.name;
    const state = document.createElement('p');
    state.id = 'mission-state';
    state.textContent = mission.status === 'complete' ? 'Complete' : presenceLabel(mission.presence);
    const timer = document.createElement('p');
    timer.id = 'mission-timer';
    timer.textContent = mission.status === 'complete'
      ? `${objective.reward_xp} XP`
      : formatDuration(remainingMs(mission, objective.duration_s));
    const actions = document.createElement('div');
    actions.className = 'row-actions';
    actions.append(
      action('Center', () => centerOnPlayer(), !latestFix),
      action(mission.status === 'complete' ? 'Close' : 'Abandon', () => abandonMission()),
    );
    hud.append(title, state, timer, actions);
  }

  function centerOnPlayer(): void {
    if (!latestFix) return;
    getMap()?.easeTo({ center: [latestFix.longitude, latestFix.latitude], zoom: Math.max(getMap()?.getZoom() || 15, 16), duration: 400 });
  }

  function onStyleLoad(): void {
    const map = getMap();
    if (!map) return;
    if (!map.getSource(AREAS)) map.addSource(AREAS, { type: 'geojson', data: EMPTY });
    if (!map.getSource(POINTS)) map.addSource(POINTS, { type: 'geojson', data: EMPTY });
    if (!map.getSource(PLAYER)) map.addSource(PLAYER, { type: 'geojson', data: EMPTY });
    if (!map.getLayer('oo-obj-fill')) {
      map.addLayer({ id: 'oo-obj-fill', type: 'fill', source: AREAS, paint: { 'fill-color': '#A33A2E', 'fill-opacity': 0.16 } });
      map.addLayer({ id: 'oo-obj-line', type: 'line', source: AREAS, paint: { 'line-color': '#A33A2E', 'line-width': 1.6 } });
    }
    if (!map.getLayer('oo-obj-point')) {
      map.addLayer({
        id: 'oo-obj-point',
        type: 'circle',
        source: POINTS,
        paint: {
          'circle-radius': 7,
          'circle-color': '#A33A2E',
          'circle-stroke-color': '#F3F0E5',
          'circle-stroke-width': 2,
        },
      });
    }
    if (!map.getLayer('oo-player-dot')) {
      map.addLayer({
        id: 'oo-player-dot',
        type: 'circle',
        source: PLAYER,
        paint: {
          'circle-radius': 6,
          'circle-color': '#2F5D78',
          'circle-stroke-color': '#F3F0E5',
          'circle-stroke-width': 2,
        },
      });
    }
    syncMap();
  }

  function syncMap(): void {
    const map = getMap();
    if (!map?.getSource(POINTS)) return;
    const points: Feature[] = [];
    const areas: Feature[] = [];
    for (const objective of objectives) {
      points.push({
        type: 'Feature',
        properties: { id: objective.id, name: objective.name },
        geometry: { type: 'Point', coordinates: [objective.longitude, objective.latitude] },
      });
      const polygon = circlePolygon(objective.longitude, objective.latitude, objective.radius_m);
      if (polygon) {
        areas.push({
          type: 'Feature',
          properties: { id: objective.id },
          geometry: polygon,
        });
      }
    }
    (map.getSource(POINTS) as GeoJSONSource).setData({ type: 'FeatureCollection', features: points });
    (map.getSource(AREAS) as GeoJSONSource).setData({ type: 'FeatureCollection', features: areas });
    const player: Feature[] = latestFix ? [{
      type: 'Feature',
      properties: { kind: 'player' },
      geometry: { type: 'Point', coordinates: [latestFix.longitude, latestFix.latitude] },
    }] : [];
    (map.getSource(PLAYER) as GeoJSONSource).setData({ type: 'FeatureCollection', features: player });
  }

  function showPlaceHint(): void {
    inspector.dataset.owner = 'objectives';
    inspector.hidden = false;
    inspector.textContent = 'Tap the map to set this objective.';
  }

  return {
    onStyleLoad,
    handleMapClick(longitude, latitude, features) {
      if (admin && placing && editing) {
        captureEditing();
        editing = { ...editing, latitude, longitude };
        placing = false;
        render();
        inspector.textContent = 'Location taken from the map. Save the objective to keep it.';
        return true;
      }
      const hit = features.find((feature) => feature.layer?.id === 'oo-obj-point' || feature.layer?.id === 'oo-obj-fill');
      if (hit?.properties?.id) {
        selectObjective(String(hit.properties.id), false);
        return true;
      }
      return false;
    },
  };
}

function presenceLabel(presence: MissionState['presence']): string {
  if (presence === 'inside') return 'Inside the objective';
  if (presence === 'outside') return 'Outside the objective';
  if (presence === 'stale') return 'Waiting for a fresh location';
  return 'Location uncertain';
}

function labelType(type: string): string {
  return OBJECTIVE_TYPES.find((item) => item.id === type)?.label || type;
}

function field(label: string, input: HTMLElement): HTMLElement {
  const wrap = document.createElement('label');
  wrap.className = 'stack';
  const span = document.createElement('span');
  span.textContent = label;
  wrap.append(span, input);
  return wrap;
}

function textInput(name: string, value: string): HTMLInputElement {
  const input = document.createElement('input');
  input.name = name;
  input.type = 'text';
  input.value = value;
  return input;
}

function numberInput(name: string, value: number, step: number): HTMLInputElement {
  const input = document.createElement('input');
  input.name = name;
  input.type = 'number';
  input.step = String(step);
  input.value = String(value);
  return input;
}

function typeSelect(value: string): HTMLSelectElement {
  const select = document.createElement('select');
  select.name = 'type';
  for (const item of OBJECTIVE_TYPES) {
    const option = document.createElement('option');
    option.value = item.id;
    option.textContent = item.label;
    option.selected = item.id === value;
    select.append(option);
  }
  return select;
}

function action(label: string, onClick: () => void, disabled = false): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.disabled = disabled;
  button.addEventListener('click', onClick);
  return button;
}

function download(filename: string, contents: string): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([contents], { type: 'application/geo+json' }));
  link.download = filename;
  link.click();
  URL.revokeObjectURL(link.href);
}

function readJson(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null');
  } catch {
    return null;
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

import type { Feature, FeatureCollection } from 'geojson';
import type { GeoJSONSource, Map as MapboxMap } from 'mapbox-gl';
import { circlePolygon } from '../../coverage/model.mjs';
import { distanceMeters, formatDistance } from '../../cartography/measure.mjs';
import {
  DEFAULT_DURATION_S, DEFAULT_RADIUS_M, DEFAULT_REWARD_XP, DEFAULT_TIME_LIMIT_S,
  objectivesFromGeoJSON, objectivesToGeoJSON, validateObjective, type Objective,
} from '../../places/objectives.mjs';
import {
  abortMission, applyFix, applyTick, createMission, deadlineExpired,
  formatDuration, isLive, isTerminal, phaseLabel, restoreMission, type MissionState,
} from '../../missions/capture.mjs';
import {
  createProgressStore, hasCompleted, type PlayerProgress,
} from '../../missions/progress.mjs';
import { holdScreen, startWatch, stopWatch, type LocateFix } from './locate';
import {
  clearHud, hideBanner, hideConfirm, hideOutcome, mapsUrl, paintHistory, paintHud, pulse, showBanner,
  showConfirm, showOutcome,
} from './mission-ui';

const OBJECTIVE_KEY = 'openops.objectives.v1';
const MISSION_KEY = 'openops.mission.v1';
const POINTS = 'oo-obj';
const AREAS = 'oo-obj-areas';
const PLAYER = 'oo-player';
const BEARING = 'oo-bearing';
export const OBJECTIVE_LAYERS = ['oo-obj-fill', 'oo-obj-line', 'oo-obj-point', 'oo-player-dot', 'oo-bearing-line'];
const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };

interface MapHit {
  layer?: { id?: string };
  properties?: { id?: string } | null;
}

export function mountObjectives(options: {
  root: HTMLElement;
  inspector: HTMLElement;
  hud: HTMLElement;
  banner: HTMLElement;
  confirm: HTMLElement;
  outcome: HTMLElement;
  history: HTMLElement;
  getMap: () => MapboxMap | undefined;
  report: (message: string) => void;
  admin: boolean;
  onLiveChange?: (live: boolean) => void;
  onInspect?: () => void;
}): {
  onStyleLoad: () => void;
  handleMapClick: (longitude: number, latitude: number, features: MapHit[]) => boolean;
  refreshHistory: () => void;
} {
  const { root, inspector, hud, banner, confirm, outcome, history, getMap, report, admin, onLiveChange, onInspect } = options;
  const store = createProgressStore(localStorage);
  let objectives: Objective[] = [];
  let selected = '';
  let placing = false;
  let editing: Partial<Objective> | null = null;
  let mission: MissionState | null = restoreMission(readJson(MISSION_KEY));
  let progress: PlayerProgress = store.load();
  let watchId: number | null = null;
  let latestFix: LocateFix | null = null;
  let tickTimer = 0;
  let screenLock: { release: () => void } | null = null;
  let bannerTimer = 0;
  let followPlayer = false;
  let followBound = false;

  render();
  paintHudOrClear();
  paintHistory(history, progress);
  restore().catch((error: unknown) => report(messageOf(error)));
  window.addEventListener('pagehide', () => endWatch());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') resumeLiveMission();
  });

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
    const objective = currentObjective();
    if (mission && !objective && isLive(mission)) {
      finishMission(abortMission(mission), 'Mission ended because the objective is no longer available.');
    } else if (mission && objective && isLive(mission) && deadlineExpired(mission, objective)) {
      finishMission(applyTick(mission, objective, Date.now()));
    } else if (mission && isLive(mission)) {
      beginMissionWatch();
    } else if (mission && isTerminal(mission) && objective) {
      settleTerminal(objective);
    }
    render();
    syncMap();
    paintHudOrClear();
    paintHistory(history, progress);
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
      : 'Inspect an objective, then accept the mission when ready.';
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
        time_limit_s: DEFAULT_TIME_LIMIT_S,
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
    if (hasCompleted(progress, objective.id)) block.classList.add('secured');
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
    meta.textContent = `${availabilityLabel(objective)} · ${objective.radius_m} m · capture ${formatDuration(objective.duration_s * 1000)} · ${formatDuration(objective.time_limit_s * 1000)} limit · ${objective.reward_xp} XP`;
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
      field('Capture seconds', numberInput('duration_s', Number(editing?.duration_s ?? DEFAULT_DURATION_S), 1)),
      field('Time limit minutes', numberInput('time_limit_min', Number(((editing?.time_limit_s ?? DEFAULT_TIME_LIMIT_S) / 60).toFixed(2)), 1)),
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
        if (mission?.objectiveId === editing?.id && isLive(mission)) {
          finishMission(abortMission(mission), 'Mission ended because the objective was deleted.');
        }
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
    const minutes = Number(data.get('time_limit_min'));
    editing = {
      ...editing,
      name: String(data.get('name') || ''),
      description: String(data.get('description') || ''),
      type: 'capture',
      radius_m: Number(data.get('radius_m') || editing.radius_m || DEFAULT_RADIUS_M),
      duration_s: Number(data.get('duration_s') || editing.duration_s || DEFAULT_DURATION_S),
      time_limit_s: Number.isFinite(minutes) ? Math.round(minutes * 60) : (editing.time_limit_s || DEFAULT_TIME_LIMIT_S),
      reward_xp: Number(data.get('reward_xp') || editing.reward_xp || DEFAULT_REWARD_XP),
    };
  }

  function saveEditing(data: FormData): void {
    const minutes = Number(data.get('time_limit_min'));
    const result = validateObjective({
      id: editing?.id,
      name: data.get('name'),
      description: data.get('description'),
      type: data.get('type'),
      latitude: editing?.latitude,
      longitude: editing?.longitude,
      radius_m: data.get('radius_m'),
      duration_s: data.get('duration_s'),
      time_limit_s: Number.isFinite(minutes) ? Math.round(minutes * 60) : DEFAULT_TIME_LIMIT_S,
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
    onInspect?.();
    inspector.dataset.owner = 'objectives';
    inspector.hidden = false;
    inspector.replaceChildren();
    const distance = latestFix
      ? formatDistance(distanceMeters(latestFix, objective))
      : null;
    const lines = [
      objective.name,
      objective.description,
      availabilityLabel(objective),
      `Capture radius ${objective.radius_m} m · hold ${formatDuration(objective.duration_s * 1000)}`,
      `Time limit ${formatDuration(objective.time_limit_s * 1000)} · ${objective.reward_xp} XP`,
      distance ? `Distance ${distance}` : '',
    ].filter(Boolean);
    for (const line of lines) {
      const p = document.createElement('p');
      p.textContent = line;
      inspector.append(p);
    }
    const nav = action('Open in Maps', () => openMaps(objective));
    inspector.append(nav);
    if (!admin) {
      const completed = hasCompleted(progress, objective.id);
      const liveHere = isLive(mission) && mission?.objectiveId === objective.id;
      const blocked = isLive(mission) && mission?.objectiveId !== objective.id;
      const label = completed ? 'Objective secured' : liveHere ? 'Mission active' : 'Accept mission';
      inspector.append(action(label, () => acceptMission(objective), completed || liveHere || blocked));
    }
    if (fly) {
      getMap()?.easeTo({ center: [objective.longitude, objective.latitude], zoom: Math.max(getMap()?.getZoom() || 14, 15), duration: 400 });
    }
    render();
    syncMap();
  }

  function acceptMission(objective: Objective): void {
    if (hasCompleted(progress, objective.id)) {
      report('This objective is already secured.');
      return;
    }
    if (isLive(mission) && mission?.objectiveId !== objective.id) {
      report('Finish or abort the current mission first.');
      return;
    }
    if (isLive(mission) && mission?.objectiveId === objective.id) return;
    mission = createMission(objective.id);
    persistMission();
    beginMissionWatch();
    paintHudOrClear();
    notifyLive();
    pulse(20);
    flash(`Mission accepted. ${objective.name}`, 'info');
    inspector.hidden = true;
    render();
    syncMap();
  }

  function beginMissionWatch(): void {
    endWatch();
    watchId = startWatch({
      onFix: (fix) => {
        latestFix = fix;
        handleFix();
        if (followPlayer) followCamera(false);
      },
      onError: (message) => report(message),
    });
    tickTimer = window.setInterval(() => tickMission(), 250);
    void holdScreen().then((lock) => { screenLock = lock; });
    notifyLive();
  }

  function resumeLiveMission(): void {
    const objective = currentObjective();
    if (!mission || !objective || !isLive(mission)) return;
    if (deadlineExpired(mission, objective)) {
      finishMission(applyTick(mission, objective, Date.now()));
      return;
    }
    beginMissionWatch();
  }

  function handleFix(): void {
    const objective = currentObjective();
    if (!objective || !mission || !latestFix) return;
    const previous = mission;
    mission = applyFix(mission, objective, latestFix, Date.now());
    persistMission();
    syncMap();
    paintHudOrClear();
    announceTransition(previous, mission, objective);
    if (mission && isTerminal(mission)) settleTerminal(objective);
  }

  function tickMission(): void {
    const objective = currentObjective();
    if (!objective || !mission) return;
    const previous = mission;
    mission = applyTick(mission, objective, Date.now());
    persistMission();
    paintHudOrClear();
    announceTransition(previous, mission, objective);
    if (mission && isTerminal(mission)) settleTerminal(objective);
  }

  function announceTransition(previous: MissionState | null, next: MissionState | null, objective: Objective): void {
    if (!previous || !next || previous.phase === next.phase) return;
    if (next.phase === 'capturing') {
      flash(`Capture started. Hold ${objective.name}.`, 'info');
      pulse([30, 40, 30]);
    } else if (previous.phase === 'capturing' && next.phase === 'en_route') {
      flash('Capture interrupted. Return to the perimeter.', 'alert');
      pulse([80, 40, 80]);
    }
  }

  function settleTerminal(objective: Objective): void {
    if (!mission || !isTerminal(mission)) return;
    endWatch();
    persistMission();
    paintHudOrClear();
    notifyLive();
    const previousXp = progress.totalXp;
    const recorded = store.record({
      missionId: mission.id,
      objectiveId: objective.id,
      name: objective.name,
      outcome: mission.phase === 'complete' ? 'complete' : mission.phase === 'failed' ? 'failed' : 'aborted',
      xp: objective.reward_xp,
      acceptedAt: mission.acceptedAt,
      endedAt: mission.endedAt || Date.now(),
    });
    progress = recorded.progress;
    paintHistory(history, progress);
    render();
    syncMap();
    const earned = recorded.duplicate
      ? (progress.history.find((entry) => entry.missionId === mission?.id)?.xp ?? 0)
      : recorded.awardedXp;
    if (mission.phase === 'complete' && !recorded.duplicate) pulse([40, 50, 80]);
    showOutcome(outcome, {
      kind: mission.phase === 'complete' ? 'complete' : mission.phase === 'failed' ? 'failed' : 'aborted',
      objectiveName: objective.name,
      xpEarned: earned,
      progress,
      previousXp: recorded.duplicate ? Math.max(0, progress.totalXp - earned) : previousXp,
      onContinue: dismissOutcome,
    });
  }

  function finishMission(next: MissionState | null, message?: string): void {
    mission = next;
    persistMission();
    const objective = currentObjective();
    if (mission && objective && isTerminal(mission)) settleTerminal(objective);
    else {
      endWatch();
      paintHudOrClear();
      notifyLive();
      syncMap();
    }
    if (message) report(message);
  }

  function dismissOutcome(): void {
    hideOutcome(outcome);
    hideBanner(banner);
    mission = null;
    persistMission();
    paintHudOrClear();
    notifyLive();
    render();
    syncMap();
    if (selected) selectObjective(selected, false);
  }

  function requestAbort(): void {
    if (!isLive(mission)) return;
    showConfirm(confirm, {
      title: 'Abort mission',
      body: 'Aborting ends this mission with no XP. Continue?',
      confirmLabel: 'Abort mission',
      onConfirm: () => {
        hideConfirm(confirm);
        finishMission(abortMission(mission));
      },
      onCancel: () => hideConfirm(confirm),
    });
  }

  function endWatch(): void {
    followPlayer = false;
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

  function paintHudOrClear(): void {
    const objective = currentObjective();
    if (!mission || !objective || !isLive(mission)) {
      clearHud(hud);
      return;
    }
    const distanceM = latestFix ? distanceMeters(latestFix, objective) : null;
    paintHud(hud, { objective, mission, distanceM, now: Date.now() }, {
      onAbort: requestAbort,
      onNavigate: () => openMaps(objective),
      onCenter: startFollow,
      canCenter: Boolean(latestFix),
      following: followPlayer,
    });
  }

  function startFollow(): void {
    if (!latestFix) return;
    followPlayer = true;
    followCamera(true);
    paintHudOrClear();
  }

  function stopFollow(): void {
    if (!followPlayer) return;
    followPlayer = false;
    paintHudOrClear();
  }

  function followCamera(animate: boolean): void {
    const map = getMap();
    if (!map || !latestFix) return;
    const center: [number, number] = [latestFix.longitude, latestFix.latitude];
    if (animate) map.easeTo({ center, duration: 400 });
    else map.jumpTo({ center });
  }

  function bindFollowBreak(map: MapboxMap): void {
    if (followBound) return;
    followBound = true;
    map.on('dragstart', () => stopFollow());
    map.on('zoomend', () => {
      if (followPlayer) followCamera(false);
    });
  }

  function openMaps(objective: Objective): void {
    window.open(mapsUrl(objective.latitude, objective.longitude), '_blank', 'noopener,noreferrer');
  }

  function flash(message: string, tone: 'info' | 'alert'): void {
    showBanner(banner, message, tone);
    window.clearTimeout(bannerTimer);
    bannerTimer = window.setTimeout(() => hideBanner(banner), 4200);
  }

  function notifyLive(): void {
    onLiveChange?.(isLive(mission));
  }

  function availabilityLabel(objective: Objective): string {
    if (hasCompleted(progress, objective.id)) return 'Completed';
    if (isLive(mission) && mission?.objectiveId === objective.id) return phaseLabel(mission.phase);
    return 'Available';
  }

  function onStyleLoad(): void {
    const map = getMap();
    if (!map) return;
    bindFollowBreak(map);
    if (!map.getSource(AREAS)) map.addSource(AREAS, { type: 'geojson', data: EMPTY });
    if (!map.getSource(POINTS)) map.addSource(POINTS, { type: 'geojson', data: EMPTY });
    if (!map.getSource(PLAYER)) map.addSource(PLAYER, { type: 'geojson', data: EMPTY });
    if (!map.getSource(BEARING)) map.addSource(BEARING, { type: 'geojson', data: EMPTY });
    if (!map.getLayer('oo-obj-fill')) {
      map.addLayer({
        id: 'oo-obj-fill',
        type: 'fill',
        source: AREAS,
        paint: {
          'fill-color': ['case', ['==', ['get', 'status'], 'complete'], '#3F6B4A', '#A33A2E'],
          'fill-opacity': 0.16,
        },
      });
      map.addLayer({
        id: 'oo-obj-line',
        type: 'line',
        source: AREAS,
        paint: {
          'line-color': ['case', ['==', ['get', 'status'], 'complete'], '#3F6B4A', '#A33A2E'],
          'line-width': 1.6,
        },
      });
    }
    if (!map.getLayer('oo-bearing-line')) {
      map.addLayer({
        id: 'oo-bearing-line',
        type: 'line',
        source: BEARING,
        paint: {
          'line-color': '#2F5D78',
          'line-width': 1.4,
          'line-dasharray': [2, 2],
          'line-opacity': 0.7,
        },
      });
    }
    if (!map.getLayer('oo-obj-point')) {
      map.addLayer({
        id: 'oo-obj-point',
        type: 'circle',
        source: POINTS,
        paint: {
          'circle-radius': 7,
          'circle-color': ['case', ['==', ['get', 'status'], 'complete'], '#3F6B4A', '#A33A2E'],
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
      const status = hasCompleted(progress, objective.id) ? 'complete' : (isLive(mission) && mission?.objectiveId === objective.id ? 'active' : 'available');
      points.push({
        type: 'Feature',
        properties: { id: objective.id, name: objective.name, status },
        geometry: { type: 'Point', coordinates: [objective.longitude, objective.latitude] },
      });
      const polygon = circlePolygon(objective.longitude, objective.latitude, objective.radius_m);
      if (polygon) {
        areas.push({
          type: 'Feature',
          properties: { id: objective.id, status },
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
    const objective = currentObjective();
    const bearing: Feature[] = latestFix && objective && isLive(mission) ? [{
      type: 'Feature',
      properties: { kind: 'bearing' },
      geometry: {
        type: 'LineString',
        coordinates: [
          [latestFix.longitude, latestFix.latitude],
          [objective.longitude, objective.latitude],
        ],
      },
    }] : [];
    if (map.getSource(BEARING)) {
      (map.getSource(BEARING) as GeoJSONSource).setData({ type: 'FeatureCollection', features: bearing });
    }
  }

  function showPlaceHint(): void {
    inspector.dataset.owner = 'objectives';
    inspector.hidden = false;
    inspector.textContent = 'Tap the map to set this objective.';
  }

  notifyLive();

  return {
    onStyleLoad,
    refreshHistory() {
      progress = store.load();
      paintHistory(history, progress);
    },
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
  const option = document.createElement('option');
  option.value = 'capture';
  option.textContent = 'Capture';
  option.selected = value === 'capture';
  select.append(option);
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

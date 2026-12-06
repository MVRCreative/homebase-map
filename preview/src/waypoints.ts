import type { Feature, FeatureCollection, LineString, Point } from 'geojson';
import type { GeoJSONSource, Map as MapboxMap, MapMouseEvent } from 'mapbox-gl';
import {
  addPoint, createSequence, distanceMeters, formatDistance, historyCommit, historyRedo, historyStart, historyUndo,
  midpoint, movePoint, removePoint, renamePoint, renameSequence, sequenceMetrics, sequencesFromGeoJSON, sequencesToGeoJSON,
  waypointRecords, type History, type MeasureSequence,
} from '../../cartography/measure.mjs';
import { installSymbols } from './symbols';

const STORAGE_KEY = 'homebase.sequences.v1';
const LEGACY_KEY = 'homebase.waypoints.v1';
const POINTS = 'hb-wp';
const LINES = 'hb-wp-lines';
const LABELS = 'hb-wp-labels';
const DRAFT = 'hb-wp-draft';
export const WAYPOINT_LAYERS = ['hb-wp-point', 'hb-wp-line', 'hb-wp-label', 'hb-wp-draft-line', 'hb-wp-draft-label'];
const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };

interface MapHit {
  layer?: { id?: string };
  properties?: { id?: string } | null;
}

export function mountWaypoints(options: {
  root: HTMLElement;
  inspector: HTMLElement;
  getMap: () => MapboxMap | undefined;
  report: (message: string) => void;
  onSelect?: () => void;
  onDraw?: () => void;
}): {
  onStyleLoad: () => void;
  handleMapClick: (longitude: number, latitude: number, features: MapHit[]) => boolean;
  setActive: (active: boolean) => void;
  setVisible: (on: boolean) => void;
} {
  const { root, inspector, getMap, report, onSelect, onDraw } = options;
  let history: History<MeasureSequence[]> = historyStart([]);
  let activeId = '';
  let drawing = false;
  let shown = true;
  let insertAt: number | null = null;
  let selected = '';
  let suppressClick = false;
  let dragBefore: MeasureSequence[] | null = null;
  let dragging: { id: string; moved: boolean } | null = null;
  let listening = false;
  let saveTimer = 0;

  render();
  restore().catch((error: unknown) => report(messageOf(error)));
  window.addEventListener('keydown', onKey);

  function sequences(): MeasureSequence[] {
    return history.present;
  }

  function active(): MeasureSequence | undefined {
    return sequences().find((sequence) => sequence.id === activeId);
  }

  function commit(next: MeasureSequence[]): void {
    history = historyCommit(history, next);
    const current = active();
    if (!current) activeId = history.present[history.present.length - 1]?.id || '';
    persist();
    render();
    syncMap();
    refreshInspector();
  }

  function replace(next: History<MeasureSequence[]>): void {
    history = next;
    if (!active()) activeId = history.present[0]?.id || '';
    persist();
    render();
    syncMap();
    refreshInspector();
  }

  function refreshInspector(): void {
    if (inspector.dataset.owner !== 'waypoints') return;
    const point = sequences().flatMap((sequence) => sequence.points).find((item) => item.id === selected);
    if (point) {
      showInspector(selected);
      return;
    }
    selected = '';
    inspector.hidden = true;
    inspector.replaceChildren();
  }

  function render(): void {
    root.replaceChildren();
    const live = document.createElement('p');
    live.id = 'wp-live';
    live.className = 'quiet';
    live.textContent = drawing
      ? 'Click the map to place the next waypoint. Distances are straight line.'
      : 'Straight-line distance. Not a road or terrain distance.';
    root.append(live);
    if (!sequences().length) {
      const empty = document.createElement('p');
      empty.className = 'quiet';
      empty.textContent = 'No routes yet.';
      root.append(empty);
    }
    for (const sequence of sequences()) root.append(sequenceBlock(sequence));
    root.append(transfer());
  }

  function sequenceBlock(sequence: MeasureSequence): HTMLElement {
    const block = document.createElement('section');
    block.className = 'route';
    if (sequence.id === activeId) block.classList.add('active');
    const head = document.createElement('div');
    head.className = 'route-head';
    const show = document.createElement('input');
    show.type = 'checkbox';
    show.checked = sequence.visible;
    show.title = 'Show route';
    show.setAttribute('aria-label', `Show ${sequence.name}`);
    show.addEventListener('change', () => {
      commit(sequences().map((item) => item.id === sequence.id ? { ...item, visible: show.checked } : item));
    });
    const name = document.createElement('input');
    name.type = 'text';
    name.value = sequence.name;
    name.setAttribute('aria-label', 'Route name');
    name.addEventListener('change', () => {
      commit(sequences().map((item) => item.id === sequence.id ? renameSequence(item, name.value) : item));
    });
    const use = document.createElement('button');
    use.type = 'button';
    use.className = 'text-button';
    use.textContent = sequence.id === activeId && drawing ? 'Drawing' : 'Draw';
    use.addEventListener('click', () => {
      activeId = sequence.id;
      drawing = true;
      insertAt = null;
      onDraw?.();
      render();
      syncMap();
    });
    head.append(show, name, use);
    block.append(head);
    const metrics = sequenceMetrics(sequence);
    sequence.points.forEach((point, index) => {
      const row = document.createElement('div');
      row.className = 'route-point';
      const number = document.createElement('span');
      number.className = 'num';
      number.textContent = String(point.number);
      const label = document.createElement('input');
      label.type = 'text';
      label.value = point.name;
      label.setAttribute('aria-label', `Waypoint ${point.number} name`);
      label.addEventListener('change', () => {
        commit(sequences().map((item) => item.id === sequence.id ? renamePoint(item, point.id, label.value) : item));
      });
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'text-button';
      remove.textContent = 'Remove';
      remove.addEventListener('click', () => {
        if (selected === point.id) selected = '';
        commit(sequences().flatMap((item) => {
          if (item.id !== sequence.id) return [item];
          const next = removePoint(item, point.id);
          return next.points.length ? [next] : [];
        }));
      });
      row.append(number, label, remove);
      block.append(row);
      const coords = document.createElement('div');
      coords.className = 'coords';
      coords.append(
        coordInput('Latitude', point.latitude, (value) => commit(sequences().map((item) => item.id === sequence.id ? movePoint(item, point.id, point.longitude, value) : item))),
        coordInput('Longitude', point.longitude, (value) => commit(sequences().map((item) => item.id === sequence.id ? movePoint(item, point.id, value, point.latitude) : item))),
      );
      block.append(coords);
      const segment = metrics.segments.find((item) => item.to === index);
      if (segment) {
        const distance = document.createElement('p');
        distance.className = 'quiet';
        distance.textContent = `${formatDistance(segment.meters, 'long')}, straight line`;
        block.append(distance);
      }
      if (index < sequence.points.length - 1) {
        const insert = document.createElement('button');
        insert.type = 'button';
        insert.className = 'text-button';
        insert.textContent = 'Insert after';
        insert.addEventListener('click', () => {
          activeId = sequence.id;
          drawing = true;
          insertAt = index + 1;
          onDraw?.();
          const live = root.querySelector('#wp-live');
          if (live) live.textContent = `Click the map to insert after ${point.name}.`;
        });
        block.append(insert);
      }
    });
    if (sequence.points.length >= 2) {
      const total = document.createElement('p');
      total.className = 'total';
      total.textContent = `Total ${formatDistance(metrics.totalMeters, 'long')}, straight line`;
      block.append(total);
    }
    if (sequence.id === activeId && drawing) {
      const end = document.createElement('button');
      end.type = 'button';
      end.textContent = 'End route';
      end.addEventListener('click', () => {
        drawing = false;
        insertAt = null;
        clearDraft();
        render();
      });
      block.append(end);
    }
    return block;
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
      action('Undo', () => replace(historyUndo(history)), history.past.length === 0),
      action('Redo', () => replace(historyRedo(history)), history.future.length === 0),
      action('Import GeoJSON', () => file.click(), false),
      action('Export GeoJSON', () => download('homebase-waypoints.geojson', JSON.stringify(sequencesToGeoJSON(sequences()), null, 2)), sequences().length === 0),
      file,
    );
    const note = document.createElement('p');
    note.className = 'quiet';
    note.textContent = 'Routes stay on this computer.';
    block.append(note);
    return block;
  }

  function place(longitude: number, latitude: number): void {
    let next = sequences().slice();
    let sequence = next.find((item) => item.id === activeId);
    if (!drawing || !sequence) {
      sequence = createSequence(`Route ${next.length + 1}`);
      next = [...next, sequence];
      activeId = sequence.id;
      drawing = true;
    }
    const index = insertAt == null ? sequence.points.length : insertAt;
    const updated = addPoint(sequence, longitude, latitude, index);
    insertAt = null;
    selected = updated.points[Math.min(index, updated.points.length - 1)]?.id || '';
    commit(next.map((item) => item.id === updated.id ? updated : item));
    showInspector(selected);
  }

  function showInspector(id: string): void {
    const point = sequences().flatMap((sequence) => sequence.points).find((item) => item.id === id);
    if (!point) return;
    selected = id;
    inspector.dataset.owner = 'waypoints';
    inspector.hidden = false;
    inspector.replaceChildren();
    for (const line of [point.name, `${point.latitude.toFixed(5)}, ${point.longitude.toFixed(5)}`, 'Straight-line waypoint. Private to this computer.']) {
      const p = document.createElement('p');
      p.textContent = line;
      inspector.append(p);
    }
  }

  async function restore(): Promise<void> {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) {
      const parsed = JSON.parse(stored) as { sequences?: MeasureSequence[]; activeId?: string };
      history = historyStart(parsed.sequences || []);
      activeId = parsed.activeId || history.present[0]?.id || '';
    } else {
      const legacy = localStorage.getItem(LEGACY_KEY);
      const records = legacy ? JSON.parse(legacy) as Array<Record<string, unknown>> : [];
      if (records.length) {
        const sequence = records.reduce((item, record) => {
          const latitude = Number(record.latitude);
          const longitude = Number(record.longitude);
          if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return item;
          const named = addPoint(item, longitude, latitude);
          const point = named.points[named.points.length - 1];
          return point ? renamePoint(named, point.id, String(record.name || point.name)) : named;
        }, createSequence('Saved places'));
        history = historyStart(sequence.points.length ? [sequence] : []);
      } else {
        const response = await fetch('/api/waypoints');
        const body = await response.json() as { waypoints?: { type: 'FeatureCollection'; features?: unknown[] } };
        const imported = sequencesFromGeoJSON(body.waypoints || { features: [] });
        history = historyStart(imported);
      }
      activeId = history.present[0]?.id || '';
    }
    render();
    syncMap();
  }

  function persist(): void {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ sequences: sequences(), activeId }));
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => {
      fetch('/api/waypoints', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ waypoints: { records: waypointRecords(sequences()) } }),
      }).catch((error: unknown) => report(messageOf(error)));
    }, 300);
  }

  async function importFile(file: File): Promise<void> {
    const geo = JSON.parse(await file.text()) as { features?: unknown[] };
    const imported = sequencesFromGeoJSON(geo);
    if (!imported.length) throw new Error('No waypoint points with coordinates were found.');
    const next = sequences().slice();
    for (const sequence of imported) {
      const index = next.findIndex((item) => item.id === sequence.id);
      if (index >= 0) next[index] = sequence;
      else next.push(sequence);
    }
    activeId = imported[0]?.id || activeId;
    commit(next);
  }

  function onStyleLoad(): void {
    const map = getMap();
    if (!map) return;
    void installSymbols(map).then(() => {
      if (!map.getSource(POINTS)) map.addSource(POINTS, { type: 'geojson', data: EMPTY });
      if (!map.getSource(LINES)) map.addSource(LINES, { type: 'geojson', data: EMPTY });
      if (!map.getSource(LABELS)) map.addSource(LABELS, { type: 'geojson', data: EMPTY });
      if (!map.getSource(DRAFT)) map.addSource(DRAFT, { type: 'geojson', data: EMPTY });
      const font = ['DIN Pro Medium', 'Arial Unicode MS Regular'];
      if (!map.getLayer('hb-wp-line')) {
        map.addLayer({ id: 'hb-wp-line', type: 'line', source: LINES, paint: { 'line-color': '#252B2A', 'line-width': 1.5, 'line-opacity': 0.9 } });
      }
      if (!map.getLayer('hb-wp-draft-line')) {
        map.addLayer({ id: 'hb-wp-draft-line', type: 'line', source: DRAFT, filter: ['==', ['geometry-type'], 'LineString'], paint: { 'line-color': '#252B2A', 'line-width': 1.25, 'line-opacity': 0.55, 'line-dasharray': [1.2, 1.2] } });
      }
      if (!map.getLayer('hb-wp-label')) {
        map.addLayer({ id: 'hb-wp-label', type: 'symbol', source: LABELS, layout: { 'text-field': ['get', 'label'], 'text-size': 11, 'text-font': font, 'text-allow-overlap': true }, paint: { 'text-color': '#252B2A', 'text-halo-color': '#F3F0E5', 'text-halo-width': 1.4 } });
      }
      if (!map.getLayer('hb-wp-draft-label')) {
        map.addLayer({ id: 'hb-wp-draft-label', type: 'symbol', source: DRAFT, filter: ['==', ['geometry-type'], 'Point'], layout: { 'text-field': ['get', 'label'], 'text-size': 11, 'text-font': font, 'text-allow-overlap': true }, paint: { 'text-color': '#626860', 'text-halo-color': '#F3F0E5', 'text-halo-width': 1.4 } });
      }
      if (!map.getLayer('hb-wp-point')) {
        map.addLayer({
          id: 'hb-wp-point', type: 'symbol', source: POINTS,
          layout: {
            'icon-image': 'waypoint', 'icon-size': 0.78, 'icon-allow-overlap': true,
            'text-field': ['to-string', ['get', 'number']], 'text-size': 11, 'text-font': ['DIN Pro Bold', 'Arial Unicode MS Bold'],
            'text-offset': [0, -1.35], 'text-anchor': 'bottom', 'text-allow-overlap': true,
          },
          paint: { 'text-color': '#252B2A', 'text-halo-color': '#F3F0E5', 'text-halo-width': 1.3 },
        });
      }
      if (!listening) {
        listening = true;
        map.on('mousedown', 'hb-wp-point', onDown);
        map.on('mousemove', onMove);
        map.on('mouseup', onUp);
      }
      syncMap();
    }).catch((error: unknown) => report(messageOf(error)));
  }

  function onDown(event: MapMouseEvent): void {
    const id = event.features?.[0]?.properties?.id;
    if (!id) return;
    event.preventDefault();
    dragBefore = history.present;
    dragging = { id: String(id), moved: false };
    getMap()?.dragPan.disable();
  }

  function onMove(event: MapMouseEvent): void {
    if (dragging) {
      dragging.moved = true;
      const located = movePointIn(dragging.id, event.lngLat.lng, event.lngLat.lat);
      if (located) preview(located);
      return;
    }
    updateDraft(event.lngLat.lng, event.lngLat.lat);
  }

  function onUp(): void {
    if (!dragging) return;
    const moved = dragging.moved;
    const before = dragBefore;
    const next = history.present;
    dragging = null;
    dragBefore = null;
    getMap()?.dragPan.enable();
    if (moved && before) {
      suppressClick = true;
      history = { ...history, present: before };
      commit(next);
    }
  }

  function movePointIn(id: string, longitude: number, latitude: number): MeasureSequence[] | null {
    const owner = sequences().find((sequence) => sequence.points.some((point) => point.id === id));
    if (!owner) return null;
    return sequences().map((sequence) => sequence.id === owner.id ? movePoint(sequence, id, longitude, latitude) : sequence);
  }

  function preview(next: MeasureSequence[]): void {
    history = { ...history, present: next };
    syncMap();
  }

  function updateDraft(longitude: number, latitude: number): void {
    const map = getMap();
    const source = map?.getSource(DRAFT) as GeoJSONSource | undefined;
    const sequence = active();
    if (!source || !drawing || !shown || !sequence?.visible || !sequence.points.length) {
      clearDraft();
      return;
    }
    const index = insertAt == null ? sequence.points.length : insertAt;
    const previous = sequence.points[index - 1];
    const next = insertAt == null ? undefined : sequence.points[index];
    const anchor = previous || next;
    if (!anchor) {
      clearDraft();
      return;
    }
    const coordinates: Array<[number, number]> = [];
    if (previous) coordinates.push([previous.longitude, previous.latitude]);
    coordinates.push([longitude, latitude]);
    if (next) coordinates.push([next.longitude, next.latitude]);
    const features: Feature[] = [];
    if (coordinates.length >= 2) {
      const line: Feature<LineString> = { type: 'Feature', properties: { kind: 'draft' }, geometry: { type: 'LineString', coordinates } };
      features.push(line);
    }
    if (previous) {
      const mid = midpoint(previous, { longitude, latitude });
      const point: Feature<Point> = {
        type: 'Feature',
        properties: { label: formatDistance(distanceMeters(previous, { longitude, latitude }), 'short') },
        geometry: { type: 'Point', coordinates: [mid.longitude, mid.latitude] },
      };
      features.push(point);
      paintLive(`${formatDistance(distanceMeters(previous, { longitude, latitude }), 'long')} from ${previous.name}, straight line`);
    }
    source.setData({ type: 'FeatureCollection', features });
  }

  function paintLive(text: string): void {
    const live = root.querySelector('#wp-live');
    if (live) live.textContent = text;
  }

  function clearDraft(): void {
    const source = getMap()?.getSource(DRAFT) as GeoJSONSource | undefined;
    source?.setData(EMPTY);
  }

  function syncMap(): void {
    const map = getMap();
    if (!map?.getSource(POINTS)) return;
    const visible = shown ? sequences().filter((sequence) => sequence.visible) : [];
    const points: Feature[] = [];
    const lines: Feature[] = [];
    const labels: Feature[] = [];
    for (const sequence of visible) {
      for (const point of sequence.points) {
        points.push({
          type: 'Feature',
          properties: { id: point.id, name: point.name, number: point.number, sequence_id: sequence.id },
          geometry: { type: 'Point', coordinates: [point.longitude, point.latitude] },
        });
      }
      if (sequence.points.length >= 2) {
        lines.push({
          type: 'Feature',
          properties: { sequence_id: sequence.id },
          geometry: { type: 'LineString', coordinates: sequence.points.map((point) => [point.longitude, point.latitude]) },
        });
        for (const segment of sequenceMetrics(sequence).segments) {
          const from = sequence.points[segment.from];
          const to = sequence.points[segment.to];
          if (!from || !to) continue;
          const mid = midpoint(from, to);
          labels.push({
            type: 'Feature',
            properties: { label: formatDistance(segment.meters, 'short') },
            geometry: { type: 'Point', coordinates: [mid.longitude, mid.latitude] },
          });
        }
      }
    }
    (map.getSource(POINTS) as GeoJSONSource).setData({ type: 'FeatureCollection', features: points });
    (map.getSource(LINES) as GeoJSONSource).setData({ type: 'FeatureCollection', features: lines });
    (map.getSource(LABELS) as GeoJSONSource).setData({ type: 'FeatureCollection', features: labels });
  }

  function onKey(event: KeyboardEvent): void {
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
    const command = event.metaKey || event.ctrlKey;
    if (command && event.key.toLowerCase() === 'z') {
      event.preventDefault();
      replace(event.shiftKey ? historyRedo(history) : historyUndo(history));
    } else if (event.key === 'Escape' && drawing) {
      drawing = false;
      insertAt = null;
      clearDraft();
      render();
    }
  }

  return {
    onStyleLoad,
    setActive(active: boolean) {
      drawing = active;
      if (!active) {
        insertAt = null;
        clearDraft();
      }
      getMap()?.doubleClickZoom[active ? 'disable' : 'enable']();
      render();
    },
    setVisible(on: boolean) {
      shown = on;
      syncMap();
    },
    handleMapClick(longitude, latitude, features) {
      if (suppressClick) {
        suppressClick = false;
        return true;
      }
      const hit = features.find((feature) => feature.layer?.id === 'hb-wp-point');
      if (hit?.properties?.id) {
        const id = String(hit.properties.id);
        const owner = sequences().find((sequence) => sequence.points.some((point) => point.id === id));
        if (owner) activeId = owner.id;
        showInspector(id);
        onSelect?.();
        render();
        return true;
      }
      if (!drawing) return false;
      place(longitude, latitude);
      onSelect?.();
      return true;
    },
  };
}

function coordInput(label: string, value: number, onChange: (value: number) => void): HTMLElement {
  const field = document.createElement('label');
  const span = document.createElement('span');
  span.textContent = label;
  const input = document.createElement('input');
  input.type = 'number';
  input.step = '0.00001';
  input.value = value.toFixed(5);
  input.addEventListener('change', () => {
    const next = Number(input.value);
    if (Number.isFinite(next)) onChange(next);
  });
  field.append(span, input);
  return field;
}

function action(label: string, onClick: () => void, disabled: boolean): HTMLButtonElement {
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

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

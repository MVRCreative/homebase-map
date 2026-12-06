import type { FeatureCollection, Geometry } from 'geojson';
import type { GeoJSONSource, Map as MapboxMap } from 'mapbox-gl';

const SOURCE = 'hb-alert';
export const ADVISORY_LAYERS = ['hb-alert-fill', 'hb-alert-line'];
const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };

interface AlertRecord {
  id: string;
  event: string;
  severity: string;
  headline: string;
  sender?: string;
  sent?: string;
  onset?: string;
  expires?: string;
  area?: string;
  geometry: Geometry | null;
}

interface AlertResponse {
  fetched_at: string | null;
  alerts: AlertRecord[];
  collection: FeatureCollection;
  stale: boolean;
  unavailable: boolean;
  warning?: string;
}

interface MapHit {
  layer?: { id?: string };
  properties?: { id?: string } | null;
}

export function mountAdvisories(options: {
  root: HTMLElement;
  inspector: HTMLElement;
  getMap: () => MapboxMap | undefined;
  report: (message: string) => void;
}): { onStyleLoad: () => void; handleMapClick: (features: MapHit[]) => boolean } {
  const { root, inspector, getMap, report } = options;
  let payload: AlertResponse = { fetched_at: null, alerts: [], collection: EMPTY, stale: true, unavailable: true };
  let show = true;

  render();
  refresh(false).catch((error: unknown) => report(messageOf(error)));

  function render(): void {
    root.replaceChildren();
    const status = document.createElement('p');
    status.className = payload.stale || payload.unavailable ? 'stale' : 'editor-note';
    status.textContent = payload.warning
      || (payload.stale
        ? 'Saved copy. This does not represent current emergency conditions.'
        : `Official National Weather Service alerts. Refreshed ${formatTime(payload.fetched_at)}.`);
    const row = document.createElement('label');
    row.className = 'check';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = show;
    input.addEventListener('change', () => {
      show = input.checked;
      applyVisibility();
    });
    row.append(input, document.createTextNode(`Alert boundaries (${payload.alerts.length})`));
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = 'Refresh alerts';
    button.addEventListener('click', () => { refresh(true).catch((error: unknown) => report(messageOf(error))); });
    const list = document.createElement('ul');
    list.className = 'station-list';
    if (!payload.alerts.length) {
      const item = document.createElement('li');
      item.textContent = payload.unavailable ? 'Weather alerts are unavailable.' : 'No active Michigan alerts in this refresh.';
      list.append(item);
    }
    for (const alert of payload.alerts) {
      const item = document.createElement('li');
      const open = document.createElement('button');
      open.type = 'button';
      open.textContent = alert.event;
      open.addEventListener('click', () => paint(alert));
      item.append(open);
      list.append(item);
    }
    root.append(status, row, button, list);
  }

  function paint(alert: AlertRecord): void {
    inspector.dataset.owner = 'advisories';
    inspector.hidden = false;
    inspector.replaceChildren();
    const lines = [
      alert.event,
      alert.headline,
      alert.severity ? `Severity ${alert.severity}` : '',
      alert.sender ? `Source ${alert.sender}` : '',
      alert.sent ? `Issued ${formatTime(alert.sent)}` : '',
      alert.onset ? `Onset ${formatTime(alert.onset)}` : '',
      alert.expires ? `Expires ${formatTime(alert.expires)}` : '',
      alert.area || '',
      alert.geometry ? '' : 'No boundary was supplied.',
      payload.stale ? 'Saved copy. This does not represent current emergency conditions.' : `Last refresh ${formatTime(payload.fetched_at)}`,
    ].filter(Boolean);
    for (const line of lines) {
      const p = document.createElement('p');
      p.textContent = line;
      inspector.append(p);
    }
  }

  async function refresh(force: boolean): Promise<void> {
    const response = await fetch('/api/advisories', { method: force ? 'POST' : 'GET' });
    payload = await response.json() as AlertResponse;
    if (!payload.collection) payload.collection = EMPTY;
    render();
    syncMap();
  }

  function onStyleLoad(): void {
    const map = getMap();
    if (!map) return;
    if (!map.getSource(SOURCE)) map.addSource(SOURCE, { type: 'geojson', data: EMPTY });
    const color = ['match', ['get', 'severity'], 'Extreme', '#A33A2E', 'Severe', '#C4554A', 'Moderate', '#C18A42', '#8A8E82'] as unknown as string;
    if (!map.getLayer('hb-alert-fill')) {
      map.addLayer({ id: 'hb-alert-fill', type: 'fill', source: SOURCE, paint: { 'fill-color': color, 'fill-opacity': 0.18 } });
      map.addLayer({ id: 'hb-alert-line', type: 'line', source: SOURCE, paint: { 'line-color': color, 'line-width': 1.6 } });
    }
    syncMap();
  }

  function syncMap(): void {
    const source = getMap()?.getSource(SOURCE) as GeoJSONSource | undefined;
    source?.setData(payload.collection || EMPTY);
    applyVisibility();
  }

  function applyVisibility(): void {
    const map = getMap();
    if (!map) return;
    for (const id of ADVISORY_LAYERS) {
      if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', show ? 'visible' : 'none');
    }
  }

  return {
    onStyleLoad,
    handleMapClick(features) {
      const hit = features.find((feature) => feature.layer?.id === 'hb-alert-fill' || feature.layer?.id === 'hb-alert-line');
      const alert = payload.alerts.find((item) => item.id === hit?.properties?.id);
      if (!alert) return false;
      paint(alert);
      return true;
    },
  };
}

function formatTime(value: string | null | undefined): string {
  if (!value) return '—';
  const time = new Date(value);
  if (Number.isNaN(time.getTime())) return value;
  return time.toLocaleString();
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

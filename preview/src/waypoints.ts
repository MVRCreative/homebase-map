import type { Feature, FeatureCollection } from 'geojson';
import type { GeoJSONSource, Map as MapboxMap } from 'mapbox-gl';
import { publicWaypointExport, validateWaypoint, waypointFeature, WAYPOINT_CATEGORIES, WAYPOINT_ICONS } from '../../places/waypoints.mjs';

const SOURCE = 'hb-wp';
const STORAGE_KEY = 'homebase.waypoints.v1';
export const WAYPOINT_LAYERS = ['hb-wp-point', 'hb-wp-label'];
const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };

interface Waypoint {
  id: string;
  name: string;
  category: string;
  latitude: number;
  longitude: number;
  icon: string;
  mark?: string;
  description?: string;
  notes?: string;
  visibility: 'private';
}

interface MapHit {
  layer?: { id?: string };
  properties?: { id?: string } | null;
}

export function mountWaypoints(options: {
  root: HTMLElement;
  inspector: HTMLElement;
  getMap: () => MapboxMap | undefined;
  report: (message: string) => void;
}): { onStyleLoad: () => void; handleMapClick: (longitude: number, latitude: number, features: MapHit[]) => boolean } {
  const { root, inspector, getMap, report } = options;
  let waypoints: Waypoint[] = [];
  let selected = '';
  let picking = false;
  let saveTimer = 0;

  render();
  restore().catch((error: unknown) => report(messageOf(error)));

  function render(): void {
    root.replaceChildren();
    const note = document.createElement('p');
    note.className = 'editor-note';
    note.textContent = 'Waypoints stay on this computer. They are left out of public exports.';
    root.append(note, form(), list(), transfer());
  }

  function form(): HTMLElement {
    const element = document.createElement('form');
    element.id = 'waypoint-form';
    element.addEventListener('submit', (event) => {
      event.preventDefault();
      save(new FormData(element));
    });
    const category = document.createElement('select');
    category.name = 'category';
    for (const item of WAYPOINT_CATEGORIES) category.append(option(item.id, item.label));
    const icon = document.createElement('select');
    icon.name = 'icon';
    for (const item of WAYPOINT_ICONS) icon.append(option(item.id, item.label));
    icon.append(option('custom', 'Custom mark'));
    element.append(
      field('Name', input('name', 'text')),
      field('Category', category),
      field('Latitude', input('latitude', 'number')),
      field('Longitude', input('longitude', 'number')),
      field('Description', input('description', 'text')),
      field('Icon', icon),
      field('Custom mark', input('mark', 'text')),
      field('Notes', input('notes', 'text')),
    );
    const pick = document.createElement('button');
    pick.type = 'button';
    pick.textContent = 'Choose on map';
    pick.addEventListener('click', () => {
      picking = true;
      inspector.dataset.owner = 'waypoints';
      inspector.hidden = false;
      inspector.textContent = 'Click the map to set this waypoint.';
    });
    const saveButton = document.createElement('button');
    saveButton.type = 'submit';
    saveButton.textContent = 'Save waypoint';
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = 'Remove waypoint';
    remove.addEventListener('click', () => {
      if (!selected) return;
      waypoints = waypoints.filter((item) => item.id !== selected);
      selected = '';
      persist();
      render();
      if (inspector.dataset.owner === 'waypoints') {
        inspector.hidden = true;
        inspector.replaceChildren();
      }
    });
    element.append(pick, saveButton, remove);
    return element;
  }

  function list(): HTMLElement {
    const element = document.createElement('ul');
    element.className = 'station-list';
    if (!waypoints.length) {
      const item = document.createElement('li');
      item.textContent = 'No waypoints yet.';
      element.append(item);
      return element;
    }
    for (const waypoint of waypoints) {
      const item = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = waypoint.name;
      if (waypoint.id === selected) button.setAttribute('aria-pressed', 'true');
      button.addEventListener('click', () => select(waypoint.id));
      item.append(button);
      element.append(item);
    }
    return element;
  }

  function transfer(): HTMLElement {
    const block = document.createElement('div');
    block.className = 'editor-actions';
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
      button('Import GeoJSON', () => file.click()),
      button('Export my waypoints', () => download('homebase-waypoints.geojson', JSON.stringify(collection(), null, 2))),
      file,
    );
    const privateNote = document.createElement('p');
    privateNote.className = 'editor-note';
    privateNote.textContent = `Public export contains ${publicWaypointExport().features.length} waypoints.`;
    block.append(privateNote);
    return block;
  }

  function save(data: FormData): void {
    const record: Record<string, unknown> = Object.fromEntries(data.entries());
    if (selected) record.id = selected;
    const result = validateWaypoint(record);
    if (!result.ok) {
      report(result.errors[0] || 'The waypoint is not valid.');
      return;
    }
    const waypoint = result.waypoint as Waypoint;
    const index = waypoints.findIndex((item) => item.id === waypoint.id);
    if (index >= 0) waypoints[index] = waypoint;
    else waypoints.push(waypoint);
    selected = waypoint.id;
    persist();
    render();
    fill(waypoint);
  }

  function select(id: string): void {
    selected = id;
    const waypoint = waypoints.find((item) => item.id === id);
    render();
    if (waypoint) {
      fill(waypoint);
      getMap()?.flyTo({ center: [waypoint.longitude, waypoint.latitude], zoom: Math.max(getMap()?.getZoom() || 0, 12) });
    }
  }

  function fill(waypoint: Waypoint): void {
    const element = root.querySelector<HTMLFormElement>('#waypoint-form');
    if (!element) return;
    for (const [key, value] of Object.entries(waypoint)) {
      const control = element.elements.namedItem(key);
      if (control instanceof HTMLInputElement || control instanceof HTMLSelectElement) control.value = value == null ? '' : String(value);
    }
    inspector.dataset.owner = 'waypoints';
    inspector.hidden = false;
    inspector.replaceChildren();
    for (const line of [waypoint.name, waypoint.description || '', waypoint.notes ? `Notes ${waypoint.notes}` : '', 'Private to this computer.'].filter(Boolean)) {
      const p = document.createElement('p');
      p.textContent = line;
      inspector.append(p);
    }
  }

  async function restore(): Promise<void> {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) waypoints = JSON.parse(stored) as Waypoint[];
    else {
      const response = await fetch('/api/waypoints');
      const body = await response.json() as { waypoints?: FeatureCollection };
      waypoints = (body.waypoints?.features || []).flatMap((feature) => {
        const coordinates = feature.geometry?.type === 'Point' ? feature.geometry.coordinates : [];
        const result = validateWaypoint({ ...(feature.properties || {}), latitude: coordinates[1], longitude: coordinates[0] });
        return result.ok ? [result.waypoint as Waypoint] : [];
      });
    }
    render();
    syncMap();
  }

  function persist(): void {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(waypoints));
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => {
      fetch('/api/waypoints', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ waypoints }),
      }).catch((error: unknown) => report(messageOf(error)));
    }, 300);
    syncMap();
  }

  function collection(): FeatureCollection {
    return { type: 'FeatureCollection', features: waypoints.map((waypoint) => waypointFeature(waypoint) as Feature) };
  }

  async function importFile(file: File): Promise<void> {
    const geo = JSON.parse(await file.text()) as FeatureCollection;
    let added = 0;
    for (const feature of geo.features || []) {
      const coordinates = feature.geometry?.type === 'Point' ? feature.geometry.coordinates : [];
      const result = validateWaypoint({ ...(feature.properties || {}), latitude: coordinates[1], longitude: coordinates[0] });
      if (!result.ok) continue;
      const waypoint = result.waypoint as Waypoint;
      const index = waypoints.findIndex((item) => item.id === waypoint.id);
      if (index >= 0) waypoints[index] = waypoint;
      else waypoints.push(waypoint);
      added += 1;
    }
    if (!added) throw new Error('No waypoints with a name and coordinates were found.');
    persist();
    render();
  }

  function onStyleLoad(): void {
    const map = getMap();
    if (!map) return;
    if (!map.getSource(SOURCE)) map.addSource(SOURCE, { type: 'geojson', data: EMPTY });
    if (!map.getLayer('hb-wp-point')) {
      map.addLayer({ id: 'hb-wp-point', type: 'circle', source: SOURCE, paint: { 'circle-radius': 6, 'circle-color': '#252B2A', 'circle-stroke-color': '#F3F0E5', 'circle-stroke-width': 2 } });
      map.addLayer({ id: 'hb-wp-label', type: 'symbol', source: SOURCE, layout: { 'text-field': ['get', 'glyph'], 'text-size': 11, 'text-font': ['DIN Pro Bold', 'Arial Unicode MS Bold'], 'text-offset': [0, 1.15], 'text-anchor': 'top' }, paint: { 'text-color': '#252B2A', 'text-halo-color': '#F3F0E5', 'text-halo-width': 1.2 } });
    }
    syncMap();
  }

  function syncMap(): void {
    const source = getMap()?.getSource(SOURCE) as GeoJSONSource | undefined;
    source?.setData(collection());
  }

  return {
    onStyleLoad,
    handleMapClick(longitude, latitude, features) {
      if (picking) {
        picking = false;
        const element = root.querySelector<HTMLFormElement>('#waypoint-form');
        const lat = element?.elements.namedItem('latitude');
        const lon = element?.elements.namedItem('longitude');
        if (lat instanceof HTMLInputElement) lat.value = latitude.toFixed(5);
        if (lon instanceof HTMLInputElement) lon.value = longitude.toFixed(5);
        inspector.textContent = 'Coordinates taken from the map. Save the waypoint to keep them.';
        return true;
      }
      const hit = features.find((feature) => feature.layer?.id === 'hb-wp-point' || feature.layer?.id === 'hb-wp-label');
      if (hit?.properties?.id) {
        select(String(hit.properties.id));
        return true;
      }
      return false;
    },
  };
}

function option(value: string, label: string): HTMLOptionElement {
  const element = document.createElement('option');
  element.value = value;
  element.textContent = label;
  return element;
}

function input(name: string, type: string): HTMLInputElement {
  const element = document.createElement('input');
  element.name = name;
  element.type = type;
  if (type === 'number') element.step = '0.00001';
  return element;
}

function field(label: string, control: HTMLElement): HTMLElement {
  const element = document.createElement('label');
  element.className = 'stack';
  const span = document.createElement('span');
  span.textContent = label;
  element.append(span, control);
  return element;
}

function button(label: string, onClick: () => void): HTMLButtonElement {
  const element = document.createElement('button');
  element.type = 'button';
  element.textContent = label;
  element.addEventListener('click', onClick);
  return element;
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

import type { Feature, FeatureCollection } from 'geojson';
import type { GeoJSONFeature, GeoJSONSource, Map as MapboxMap } from 'mapbox-gl';
import { importAuthorizedFile } from '../../coverage/adapters.mjs';
import { ESTIMATE_DISCLAIMER, HYPOTHETICAL_DISCLAIMER, PUBLISHED_DISCLAIMER, STATION_CATEGORIES, circlePolygon, csvToFeatures, featuresToCsv, publicExport, stationFeature, validateObservation, validateStation } from '../../coverage/model.mjs';
import { PROVIDERS } from '../../data/providers.mjs';

interface StationRecord {
  id: string;
  name?: string;
  category: string;
  service?: string;
  callsign?: string;
  city?: string;
  latitude: number;
  longitude: number;
  frequency?: number;
  input_mhz?: number;
  output_mhz?: number;
  channel?: string;
  tone?: string;
  mode?: string;
  access?: string;
  published_coverage?: string;
  radius_m?: number;
  planning_radius_m?: number;
  status?: string;
  source?: string;
  verified_at?: string;
  fetched_at?: string;
  notes?: string;
  visibility?: string;
  deployment?: string;
  authorized?: boolean;
  provider?: string;
  redistributable?: boolean;
  glyph?: string;
}

interface ObservationRecord {
  id: string;
  station_id: string;
  result: 'success' | 'fail';
  latitude: number;
  longitude: number;
  observed_at: string;
  equipment?: string;
  conditions?: string;
  notes?: string;
  visibility: 'private';
}

interface CoverageView {
  markers: boolean;
  estimated: boolean;
  hypothetical: boolean;
  published: boolean;
  observations: boolean;
  amateur_repeater: boolean;
  gmrs_repeater: boolean;
  noaa_weather: boolean;
  personal: boolean;
  meshtastic: boolean;
}

interface DatasetCount {
  id: string;
  title: string;
  record_count: number | null;
  status: string;
  restrictions: string;
  provider: string;
}

const STORAGE_KEY = 'homebase.coverage.v1';
const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };
const LAYERS = ['hb-cov-cluster', 'hb-cov-count', 'hb-cov-estimate', 'hb-cov-estimate-line', 'hb-cov-hypothetical', 'hb-cov-hypothetical-line', 'hb-cov-published', 'hb-cov-published-line', 'hb-cov-station', 'hb-cov-label', 'hb-cov-name', 'hb-cov-observation'];
const DEFAULT_VIEW: CoverageView = {
  markers: true,
  estimated: true,
  hypothetical: true,
  published: true,
  observations: true,
  amateur_repeater: true,
  gmrs_repeater: true,
  noaa_weather: true,
  personal: true,
  meshtastic: true,
};

export function mountCoverage(options: {
  root: HTMLElement;
  inspector: HTMLElement;
  getMap: () => MapboxMap | undefined;
  report: (message: string) => void;
}): {
  onStyleLoad: () => void;
  handleMapClick: (longitude: number, latitude: number, features: GeoJSONFeature[]) => boolean;
} {
  const { root, inspector, getMap, report } = options;
  let stations: StationRecord[] = [];
  let publicStations: StationRecord[] = [];
  let observations: ObservationRecord[] = [];
  let published: Feature[] = [];
  let planningRadii: Record<string, number> = {};
  let datasets: DatasetCount[] = [];
  let selected = '';
  let picking = false;
  let query = '';
  let saveTimer = 0;
  const view: CoverageView = { ...DEFAULT_VIEW };

  render();
  restore().catch((error: unknown) => report(errorText(error)));

  function render(): void {
    root.replaceChildren();
    root.append(
      section('Layers', true, layerBlock()),
      section('Coverage', true, coverageNote()),
      section('Stations', true, stationForm(), searchField(), listBlock(), observationForm(), transferBlock()),
      section('Data sources', false, dataBlock()),
    );
    paintInspector();
  }

  function layerBlock(): HTMLElement {
    const block = document.createElement('div');
    block.append(check('Station markers', view.markers, (on) => { view.markers = on; applyVisibility(); }));
    block.append(layerCheck('Amateur radio repeaters', 'amateur_repeater', countCategory('amateur_repeater')));
    block.append(layerCheck('GMRS repeaters', 'gmrs_repeater', countCategory('gmrs_repeater')));
    block.append(layerCheck('Weather radio transmitters', 'noaa_weather', countCategory('noaa_weather')));
    block.append(layerCheck('Personal stations', 'personal', countCategory('personal')));
    block.append(layerCheck('Authorized mesh nodes', 'meshtastic', countCategory('meshtastic')));
    block.append(check(`Published coverage (${published.length})`, view.published, (on) => { view.published = on; syncMap(); }));
    block.append(check(`Known range (${countRadius()})`, view.estimated, (on) => { view.estimated = on; syncMap(); }));
    block.append(check(`Added range (${countPlanning()})`, view.hypothetical, (on) => { view.hypothetical = on; syncMap(); }));
    block.append(check(`Connectivity observations (${observations.length})`, view.observations, (on) => { view.observations = on; syncMap(); }));
    return block;
  }

  function layerCheck(label: string, key: keyof CoverageView, count: number): HTMLElement {
    const category = STATION_CATEGORIES.find((item) => item.id === key);
    return check(`${label} (${count})`, view[key] !== false, (on) => {
      view[key] = on;
      syncMap();
      const list = root.querySelector('#station-list');
      list?.replaceWith(listBlock());
    }, category?.color);
  }

  function coverageNote(): HTMLElement {
    const note = document.createElement('div');
    const estimated = document.createElement('p');
    estimated.className = 'editor-note';
    estimated.textContent = 'A transparent circle shows a range that came with the record. None is added when a directory does not include one. Overlapping circles are not a coverage prediction.';
    const hypothetical = document.createElement('p');
    hypothetical.className = 'editor-note';
    hypothetical.textContent = HYPOTHETICAL_DISCLAIMER;
    const publishedNote = document.createElement('p');
    publishedNote.className = 'editor-note';
    publishedNote.textContent = PUBLISHED_DISCLAIMER;
    const observed = document.createElement('p');
    observed.className = 'editor-note';
    observed.textContent = 'A connectivity observation is one test at one place. It is not a coverage area.';
    note.append(estimated, hypothetical, publishedNote, observed);
    return note;
  }

  function stationForm(): HTMLElement {
    const form = document.createElement('form');
    form.id = 'station-form';
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      saveStation(new FormData(form));
    });
    const category = document.createElement('select');
    category.name = 'category';
    for (const item of STATION_CATEGORIES) {
      const option = document.createElement('option');
      option.value = item.id;
      option.textContent = item.label;
      category.append(option);
    }
    form.append(
      labeled('Category', category),
      labeled('Name', textInput('name')),
      labeled('Call sign', textInput('callsign')),
      labeled('City', textInput('city')),
      labeled('Latitude', numberInput('latitude', 0.00001)),
      labeled('Longitude', numberInput('longitude', 0.00001)),
    );
    const pick = document.createElement('button');
    pick.type = 'button';
    pick.textContent = 'Choose on map';
    pick.addEventListener('click', () => {
      picking = true;
      inspector.dataset.owner = 'coverage';
      inspector.hidden = false;
      inspector.textContent = 'Click the map to set this station.';
    });
    form.append(pick);
    form.append(
      labeled('Radio service', textInput('service')),
      labeled('Frequency MHz', numberInput('frequency', 0.0001)),
      labeled('Input MHz', numberInput('input_mhz', 0.0001)),
      labeled('Output MHz', numberInput('output_mhz', 0.0001)),
      labeled('Channel', textInput('channel')),
      labeled('Access tone', textInput('tone')),
      labeled('Mode', textInput('mode')),
      labeled('Access', textInput('access')),
      labeled('Published coverage note', textInput('published_coverage')),
      labeled('Known range meters', numberInput('radius_m', 100)),
      labeled('Added range meters', numberInput('planning_radius_m', 100)),
      labeled('Status', selectInput('status', [['unconfirmed', 'Unconfirmed'], ['operational', 'Operational'], ['offline', 'Offline']])),
      labeled('Source', textInput('source')),
      labeled('Last verified', textInput('verified_at')),
      labeled('Deployment', selectInput('deployment', [['', '—'], ['portable', 'Portable'], ['mobile', 'Mobile'], ['base', 'Base']])),
      labeled('Visibility', selectInput('visibility', [['private', 'Private'], ['shared', 'Shared with permission'], ['public', 'Public directory']])),
      labeled('Notes', textInput('notes')),
    );
    const authorized = document.createElement('input');
    authorized.type = 'checkbox';
    authorized.name = 'authorized';
    form.append(labeled('Authorized Meshtastic node', authorized));
    const save = document.createElement('button');
    save.type = 'submit';
    save.textContent = 'Save station';
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = 'Remove station';
    remove.addEventListener('click', () => removeStation());
    form.append(save, remove);
    return form;
  }

  function searchField(): HTMLElement {
    const input = document.createElement('input');
    input.type = 'search';
    input.placeholder = 'Name, service, city, or call sign';
    input.value = query;
    input.addEventListener('input', () => {
      query = input.value.trim().toLowerCase();
      root.querySelector('#station-list')?.replaceWith(listBlock());
      syncMap();
    });
    return labeled('Search', input);
  }

  function observationForm(): HTMLElement {
    const form = document.createElement('form');
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      saveObservation(new FormData(form));
    });
    const title = document.createElement('h2');
    title.textContent = 'Connectivity test';
    form.append(title);
    form.append(
      labeled('Result', selectInput('result', [['success', 'Heard / connected'], ['fail', 'Not heard']])),
      labeled('Date', textInput('observed_at')),
      labeled('Equipment', textInput('equipment')),
      labeled('Conditions', textInput('conditions')),
      labeled('Latitude', numberInput('obs_latitude', 0.00001)),
      labeled('Longitude', numberInput('obs_longitude', 0.00001)),
    );
    const save = document.createElement('button');
    save.type = 'submit';
    save.textContent = 'Record test';
    form.append(save);
    return form;
  }

  function transferBlock(): HTMLElement {
    const block = document.createElement('div');
    block.className = 'editor-actions';
    const file = document.createElement('input');
    file.type = 'file';
    file.accept = '.geojson,.json,.csv,application/geo+json,text/csv';
    file.hidden = true;
    file.addEventListener('change', () => {
      const chosen = file.files?.[0];
      if (chosen) importOwnFile(chosen).catch((error: unknown) => report(errorText(error)));
      file.value = '';
    });
    block.append(
      button('Import my stations', () => file.click()),
      button('Export public GeoJSON', () => download('homebase-coverage-public.geojson', JSON.stringify(publicExport(stationCollection()), null, 2))),
      button('Export my stations', () => download('homebase-coverage-private.geojson', JSON.stringify(stationCollection(), null, 2))),
      button('Export CSV', () => download('homebase-coverage-private.csv', featuresToCsv(stationCollection()), 'text/csv')),
      file,
    );
    return block;
  }

  function dataBlock(): HTMLElement {
    const block = document.createElement('div');
    const intro = document.createElement('p');
    intro.className = 'editor-note';
    intro.textContent = 'Public datasets load with the map. Restricted directories are imported only from a file you have permission to keep, and those records stay private.';
    block.append(intro);
    for (const provider of PROVIDERS.filter((item) => item.workspace === 'coverage')) {
      const dataset = datasets.find((item) => item.provider === provider.id);
      const count = dataset?.record_count;
      const details = document.createElement('details');
      const summary = document.createElement('summary');
      summary.textContent = `${provider.title} — ${count == null ? provider.access : `${count} records`}`;
      const text = document.createElement('p');
      text.className = 'editor-note';
      text.textContent = provider.restrictions;
      details.append(summary, text);
      block.append(details);
    }
    const provider = document.createElement('select');
    provider.id = 'import-provider';
    for (const item of PROVIDERS.filter((entry) => entry.access === 'authorized-file' || entry.access === 'user')) {
      const option = document.createElement('option');
      option.value = item.id;
      option.textContent = item.title;
      provider.append(option);
    }
    const permitted = document.createElement('input');
    permitted.type = 'checkbox';
    permitted.id = 'import-permitted';
    const authorized = document.createElement('input');
    authorized.type = 'checkbox';
    authorized.id = 'import-authorized';
    const file = document.createElement('input');
    file.type = 'file';
    file.accept = '.geojson,.json,.csv,text/csv,application/geo+json';
    file.hidden = true;
    file.addEventListener('change', () => {
      const chosen = file.files?.[0];
      if (chosen) importProviderFile(chosen, provider.value, permitted.checked, authorized.checked).catch((error: unknown) => report(errorText(error)));
      file.value = '';
    });
    block.append(
      labeled('Import from', provider),
      labeled('I have permission to keep this file here', permitted),
      labeled('These mesh nodes are authorized', authorized),
      button('Import authorized file', () => file.click()),
      file,
    );
    return block;
  }

  function listBlock(): HTMLElement {
    const list = document.createElement('ul');
    list.id = 'station-list';
    list.className = 'station-list';
    const visible = combined().filter((station) => categoryOn(station.category) && matches(station));
    if (!visible.length) {
      const item = document.createElement('li');
      item.textContent = 'No stations in this view.';
      list.append(item);
      return list;
    }
    const shown = visible.slice(0, 80);
    for (const station of shown) {
      const item = document.createElement('li');
      const open = document.createElement('button');
      open.type = 'button';
      open.textContent = station.name || station.callsign || station.id;
      if (station.id === selected) open.setAttribute('aria-pressed', 'true');
      open.addEventListener('click', () => selectStation(station.id));
      item.append(open);
      list.append(item);
    }
    if (visible.length > shown.length) {
      const more = document.createElement('li');
      more.textContent = `Showing ${shown.length} of ${visible.length}. Search to narrow the list.`;
      list.append(more);
    }
    return list;
  }

  function saveStation(data: FormData): void {
    const planning = finite(data.get('planning_radius_m'));
    if (selected && isPublic(selected)) {
      if (planning != null && planning > 0) planningRadii[selected] = planning;
      else delete planningRadii[selected];
      persist();
      paintInspector();
      return;
    }
    const record: Record<string, unknown> = Object.fromEntries(data.entries());
    record.authorized = data.get('authorized') === 'on';
    if (selected) record.id = selected;
    const result = validateStation(record);
    if (!result.ok) {
      report(result.errors[0] || 'The station is not valid.');
      return;
    }
    const station = result.station as StationRecord;
    if (planning != null && planning > 0) planningRadii[station.id] = planning;
    else delete planningRadii[station.id];
    const index = stations.findIndex((item) => item.id === station.id);
    if (index >= 0) stations[index] = station;
    else stations.push(station);
    selected = station.id;
    persist();
    render();
    fillForm(station);
  }

  function removeStation(): void {
    if (!selected) return;
    if (isPublic(selected)) {
      report('This is a published record. Hide its layer to take it off the map.');
      return;
    }
    stations = stations.filter((station) => station.id !== selected);
    observations = observations.filter((item) => item.station_id !== selected);
    published = published.filter((feature) => feature.properties?.station_id !== selected);
    delete planningRadii[selected];
    selected = '';
    persist();
    render();
  }

  function saveObservation(data: FormData): void {
    if (!selected) {
      report('Select a station before recording a test.');
      return;
    }
    const result = validateObservation({
      station_id: selected,
      result: data.get('result'),
      observed_at: data.get('observed_at'),
      equipment: data.get('equipment'),
      conditions: data.get('conditions'),
      latitude: data.get('obs_latitude'),
      longitude: data.get('obs_longitude'),
    });
    if (!result.ok) {
      report(result.errors[0] || 'The observation is not valid.');
      return;
    }
    observations.push(result.observation as ObservationRecord);
    persist();
    paintInspector();
  }

  function selectStation(id: string): void {
    selected = id;
    const station = combined().find((item) => item.id === id);
    render();
    if (station) fillForm(station);
    const map = getMap();
    if (map && station) map.flyTo({ center: [station.longitude, station.latitude], zoom: Math.max(map.getZoom(), 10) });
  }

  function fillForm(station: StationRecord): void {
    const form = root.querySelector<HTMLFormElement>('#station-form');
    if (!form) return;
    for (const [key, value] of Object.entries(station)) {
      const field = form.elements.namedItem(key);
      if (field instanceof HTMLInputElement && field.type === 'checkbox') field.checked = value === true;
      else if (field instanceof HTMLInputElement || field instanceof HTMLSelectElement) field.value = value == null ? '' : String(value);
    }
    const planning = form.elements.namedItem('planning_radius_m');
    if (planning instanceof HTMLInputElement) planning.value = planningRadius(station) ? String(planningRadius(station)) : '';
    const locked = isPublic(station.id);
    for (const element of form.elements) {
      if (element instanceof HTMLButtonElement) continue;
      if (element instanceof HTMLInputElement || element instanceof HTMLSelectElement) {
        element.disabled = locked && element.name !== 'planning_radius_m';
      }
    }
    paintInspector();
  }

  function paintInspector(): void {
    const station = combined().find((item) => item.id === selected);
    if (!station && !picking) {
      if (inspector.dataset.owner === 'coverage') {
        inspector.hidden = true;
        inspector.replaceChildren();
      }
      return;
    }
    if (!station) return;
    inspector.dataset.owner = 'coverage';
    inspector.hidden = false;
    const category = STATION_CATEGORIES.find((item) => item.id === station.category);
    const tests = observations.filter((item) => item.station_id === station.id);
    const lines = [
      station.name || station.callsign || 'Station',
      category?.label || station.category,
      station.callsign ? `Call sign ${station.callsign}` : '',
      station.city || '',
      formatFrequency(station),
      station.tone ? `Tone ${station.tone}` : '',
      station.status ? `Status ${station.status}` : '',
      station.source ? `Source ${station.source}` : '',
      station.fetched_at ? `Record retrieved ${station.fetched_at}` : '',
      station.verified_at ? `Verified ${station.verified_at}` : '',
      station.radius_m ? ESTIMATE_DISCLAIMER : '',
      planningRadius(station) ? HYPOTHETICAL_DISCLAIMER : '',
      isPublic(station.id) ? 'Published record. Hide the layer to take it off the map.' : '',
      station.visibility === 'private' ? 'Private to this computer.' : '',
      tests.length ? `${tests.length} connectivity test${tests.length === 1 ? '' : 's'}.` : '',
    ].filter(Boolean);
    inspector.replaceChildren();
    for (const line of lines) {
      const p = document.createElement('p');
      p.textContent = line;
      inspector.append(p);
    }
  }

  async function restore(): Promise<void> {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) {
      const parsed = JSON.parse(stored) as { stations?: StationRecord[]; observations?: ObservationRecord[]; published?: Feature[]; view?: Partial<CoverageView> & { categories?: Record<string, boolean> }; planningRadii?: Record<string, number>; rangeCircles?: boolean };
      stations = parsed.stations || [];
      observations = parsed.observations || [];
      published = parsed.published || [];
      planningRadii = parsed.planningRadii || {};
      Object.assign(view, normalizeView(parsed.view));
      if (parsed.rangeCircles !== true) {
        view.estimated = true;
        view.hypothetical = true;
      }
    } else {
      const response = await fetch('/api/coverage/stations');
      const body = await response.json() as { stations?: FeatureCollection; observations?: FeatureCollection };
      stations = featuresToStations(body.stations);
      observations = featuresToObservations(body.observations);
    }
    const [registryResponse, publicResponse] = await Promise.all([
      fetch('/api/data/registry'),
      fetch('/api/data/stations'),
    ]);
    const registry = await registryResponse.json() as { datasets?: DatasetCount[] };
    datasets = registry.datasets || [];
    const publishedStations = await publicResponse.json() as FeatureCollection;
    publicStations = featuresToStations(publishedStations).filter((station) => station.redistributable !== false);
    render();
    syncMap();
  }

  function remember(): void {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ stations, observations, published, view, planningRadii, rangeCircles: true }));
  }

  function persist(): void {
    remember();
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => {
      fetch('/api/coverage/stations', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stations, observations }),
      }).catch((error: unknown) => report(errorText(error)));
    }, 300);
    syncMap();
  }

  async function importOwnFile(file: File): Promise<void> {
    const text = await file.text();
    if (file.name.endsWith('.csv')) {
      const parsed = csvToFeatures(text);
      if (!parsed.features.length) throw new Error(parsed.errors[0] || 'No stations were found in that CSV.');
      mergeFeatures(parsed.features);
      if (parsed.errors.length) report(parsed.errors[0] || 'Some rows were skipped.');
      return;
    }
    const geo = JSON.parse(text) as FeatureCollection | Feature;
    const features = geo.type === 'FeatureCollection' ? geo.features : geo.type === 'Feature' ? [geo] : [];
    mergeFeatures(features);
  }

  async function importProviderFile(file: File, providerId: string, permitted: boolean, authorized: boolean): Promise<void> {
    const result = importAuthorizedFile(providerId, await file.text(), { permitted, authorized });
    if (!result.stations.length && !result.polygons.length) throw new Error(result.errors[0] || 'Nothing was imported.');
    for (const station of result.stations) {
      const record = station as unknown as StationRecord;
      const index = stations.findIndex((item) => item.id === record.id);
      if (index >= 0) stations[index] = record;
      else stations.push(record);
    }
    published.push(...result.polygons as Feature[]);
    if (result.errors[0]) report(`${result.stations.length} imported. ${result.errors[0]}`);
    persist();
    render();
  }

  function mergeFeatures(features: Feature[]): void {
    let added = 0;
    for (const feature of features) {
      const kind = feature.geometry?.type;
      const properties = { ...(feature.properties || {}) } as Record<string, unknown>;
      if (kind === 'Polygon' || kind === 'MultiPolygon') {
        properties.coverage_kind = properties.coverage_kind || 'published';
        properties.feature_kind = 'coverage';
        properties.disclaimer = PUBLISHED_DISCLAIMER;
        published.push({ type: 'Feature', geometry: feature.geometry, properties });
        added += 1;
        continue;
      }
      if (kind !== 'Point') continue;
      const [longitude, latitude] = feature.geometry?.type === 'Point' ? feature.geometry.coordinates : [];
      const result = validateStation({ ...properties, latitude: properties.latitude ?? latitude, longitude: properties.longitude ?? longitude });
      if (!result.ok) {
        report(result.errors[0] || 'A station was skipped.');
        continue;
      }
      const station = result.station as StationRecord;
      const index = stations.findIndex((item) => item.id === station.id);
      if (index >= 0) stations[index] = station;
      else stations.push(station);
      added += 1;
    }
    if (!added) return;
    persist();
    render();
  }

  function onStyleLoad(): void {
    const map = getMap();
    if (!map) return;
    if (!map.getSource('hb-cov-stations')) {
      map.addSource('hb-cov-stations', { type: 'geojson', data: EMPTY, cluster: true, clusterRadius: 46, clusterMaxZoom: 8 });
    }
    if (!map.getSource('hb-cov-areas')) map.addSource('hb-cov-areas', { type: 'geojson', data: EMPTY });
    if (!map.getSource('hb-cov-observations')) map.addSource('hb-cov-observations', { type: 'geojson', data: EMPTY });
    const color = ['match', ['get', 'category'], ...STATION_CATEGORIES.flatMap((item) => [item.id, item.color]), '#626860'] as unknown as string;
    if (!map.getLayer('hb-cov-estimate')) {
      map.addLayer({ id: 'hb-cov-estimate', type: 'fill', source: 'hb-cov-areas', filter: ['==', ['get', 'coverage_kind'], 'estimated'], paint: { 'fill-color': color, 'fill-opacity': 0.18 } });
      map.addLayer({ id: 'hb-cov-estimate-line', type: 'line', source: 'hb-cov-areas', filter: ['==', ['get', 'coverage_kind'], 'estimated'], paint: { 'line-color': color, 'line-width': 1.5, 'line-opacity': 0.7 } });
      map.addLayer({ id: 'hb-cov-hypothetical', type: 'fill', source: 'hb-cov-areas', filter: ['==', ['get', 'coverage_kind'], 'hypothetical'], paint: { 'fill-color': color, 'fill-opacity': 0.1 } });
      map.addLayer({ id: 'hb-cov-hypothetical-line', type: 'line', source: 'hb-cov-areas', filter: ['==', ['get', 'coverage_kind'], 'hypothetical'], paint: { 'line-color': color, 'line-width': 1.25, 'line-opacity': 0.85, 'line-dasharray': [1, 2] } });
      map.addLayer({ id: 'hb-cov-published', type: 'fill', source: 'hb-cov-areas', filter: ['==', ['get', 'coverage_kind'], 'published'], paint: { 'fill-color': color, 'fill-opacity': 0.16 } });
      map.addLayer({ id: 'hb-cov-published-line', type: 'line', source: 'hb-cov-areas', filter: ['==', ['get', 'coverage_kind'], 'published'], paint: { 'line-color': color, 'line-width': 1.8 } });
    }
    if (!map.getLayer('hb-cov-cluster')) {
      map.addLayer({ id: 'hb-cov-cluster', type: 'circle', source: 'hb-cov-stations', filter: ['has', 'point_count'], paint: { 'circle-color': '#2F5D78', 'circle-radius': ['step', ['get', 'point_count'], 13, 15, 17, 40, 21], 'circle-opacity': 0.88 } });
      map.addLayer({ id: 'hb-cov-count', type: 'symbol', source: 'hb-cov-stations', filter: ['has', 'point_count'], layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-size': 11, 'text-font': ['DIN Pro Medium', 'Arial Unicode MS Regular'] }, paint: { 'text-color': '#F3F0E5' } });
    }
    if (!map.getLayer('hb-cov-station')) {
      map.addLayer({ id: 'hb-cov-station', type: 'circle', source: 'hb-cov-stations', filter: ['!', ['has', 'point_count']], paint: { 'circle-radius': 6, 'circle-color': color, 'circle-stroke-color': '#F3F0E5', 'circle-stroke-width': 1.5 } });
      map.addLayer({ id: 'hb-cov-label', type: 'symbol', source: 'hb-cov-stations', filter: ['!', ['has', 'point_count']], layout: { 'text-field': ['get', 'glyph'], 'text-size': 11, 'text-font': ['DIN Pro Bold', 'Arial Unicode MS Bold'] }, paint: { 'text-color': '#F3F0E5' } });
      map.addLayer({ id: 'hb-cov-name', type: 'symbol', source: 'hb-cov-stations', filter: ['!', ['has', 'point_count']], minzoom: 10, layout: { 'text-field': ['coalesce', ['get', 'name'], ['get', 'callsign']], 'text-size': 11, 'text-font': ['DIN Pro Medium', 'Arial Unicode MS Regular'], 'text-offset': [0, 1.15], 'text-anchor': 'top', 'text-optional': true }, paint: { 'text-color': '#252B2A', 'text-halo-color': '#F3F0E5', 'text-halo-width': 1.2 } });
    }
    if (!map.getLayer('hb-cov-observation')) {
      map.addLayer({
        id: 'hb-cov-observation', type: 'circle', source: 'hb-cov-observations',
        paint: { 'circle-radius': 4, 'circle-color': ['match', ['get', 'result'], 'success', '#3E6B4F', '#A33A2E'], 'circle-stroke-color': '#F3F0E5', 'circle-stroke-width': 1 },
      });
    }
    syncMap();
  }

  function syncMap(): void {
    const map = getMap();
    if (!map?.getSource('hb-cov-stations')) return;
    const shown = combined().filter((station) => categoryOn(station.category) && matches(station)).map((station) => {
      const category = STATION_CATEGORIES.find((item) => item.id === station.category);
      return stationFeature({ ...station, glyph: category?.glyph || '•' });
    });
    (map.getSource('hb-cov-stations') as GeoJSONSource).setData({ type: 'FeatureCollection', features: shown });
    const areas: Feature[] = [];
    for (const station of combined()) {
      if (!categoryOn(station.category)) continue;
      if (view.estimated && station.radius_m) areas.push(circleFeature(station, station.radius_m, 'estimated', ESTIMATE_DISCLAIMER));
      const planning = planningRadius(station);
      if (view.hypothetical && planning) areas.push(circleFeature(station, planning, 'hypothetical', HYPOTHETICAL_DISCLAIMER));
    }
    if (view.published) areas.push(...published);
    (map.getSource('hb-cov-areas') as GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: areas.filter((feature) => feature.geometry?.type !== 'Polygon' || (feature.geometry.coordinates[0]?.length || 0) > 3),
    });
    const tests = view.observations ? observations.filter((item) => {
      const station = combined().find((entry) => entry.id === item.station_id);
      return station && categoryOn(station.category);
    }).map((item) => ({ type: 'Feature' as const, geometry: { type: 'Point' as const, coordinates: [item.longitude, item.latitude] }, properties: item })) : [];
    (map.getSource('hb-cov-observations') as GeoJSONSource).setData({ type: 'FeatureCollection', features: tests });
    applyVisibility();
  }

  function stationCollection(): FeatureCollection {
    return { type: 'FeatureCollection', features: stations.map((station) => stationFeature(station)) };
  }

  function applyVisibility(): void {
    const map = getMap();
    if (!map) return;
    const visibility = (id: string, on: boolean) => { if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'); };
    visibility('hb-cov-cluster', view.markers);
    visibility('hb-cov-count', view.markers);
    visibility('hb-cov-station', view.markers);
    visibility('hb-cov-label', view.markers);
    visibility('hb-cov-name', view.markers);
    visibility('hb-cov-estimate', view.estimated);
    visibility('hb-cov-estimate-line', view.estimated);
    visibility('hb-cov-hypothetical', view.hypothetical);
    visibility('hb-cov-hypothetical-line', view.hypothetical);
    visibility('hb-cov-published', view.published);
    visibility('hb-cov-published-line', view.published);
    visibility('hb-cov-observation', view.observations);
    remember();
    refreshCounts();
  }

  function refreshCounts(): void {
    const labels: Record<string, number> = {
      'Amateur radio repeaters': countCategory('amateur_repeater'),
      'GMRS repeaters': countCategory('gmrs_repeater'),
      'Weather radio transmitters': countCategory('noaa_weather'),
      'Personal stations': countCategory('personal'),
      'Authorized mesh nodes': countCategory('meshtastic'),
      'Published coverage': published.length,
      'Known range': countRadius(),
      'Added range': countPlanning(),
      'Connectivity observations': observations.length,
    };
    for (const row of root.querySelectorAll('label.check')) {
      const text = [...row.childNodes].find((node) => node.nodeType === Node.TEXT_NODE);
      if (!text?.textContent) continue;
      const match = /^(.*) \(\d+\)$/.exec(text.textContent);
      const name = match?.[1];
      if (!name || !(name in labels)) continue;
      text.textContent = `${name} (${labels[name]})`;
    }
  }

  function combined(): StationRecord[] {
    const mine = new Set(stations.map((station) => station.id));
    return [...stations, ...publicStations.filter((station) => !mine.has(station.id))];
  }

  function categoryOn(category: string): boolean {
    if (category === 'home' || category === 'personal_field') return view.personal;
    if (category === 'amateur_repeater') return view.amateur_repeater;
    if (category === 'gmrs_repeater') return view.gmrs_repeater;
    if (category === 'noaa_weather') return view.noaa_weather;
    if (category === 'meshtastic') return view.meshtastic;
    return true;
  }

  function matches(station: StationRecord): boolean {
    if (!query) return true;
    return [station.name, station.service, station.city, station.callsign].join(' ').toLowerCase().includes(query);
  }

  function countCategory(key: 'amateur_repeater' | 'gmrs_repeater' | 'noaa_weather' | 'personal' | 'meshtastic'): number {
    return combined().filter((station) => (key === 'personal' ? station.category === 'home' || station.category === 'personal_field' : station.category === key)).length;
  }

  function countRadius(): number {
    return combined().filter((station) => (station.radius_m || 0) > 0).length;
  }

  function countPlanning(): number {
    return combined().filter((station) => planningRadius(station) > 0).length;
  }

  function planningRadius(station: StationRecord): number {
    const value = planningRadii[station.id] ?? station.planning_radius_m;
    return value != null && value > 0 ? value : 0;
  }

  function isPublic(id: string): boolean {
    return publicStations.some((station) => station.id === id) && !stations.some((station) => station.id === id);
  }

  return {
    onStyleLoad,
    handleMapClick(longitude, latitude, features) {
      if (picking) {
        picking = false;
        const form = root.querySelector<HTMLFormElement>('#station-form');
        const lat = form?.elements.namedItem('latitude');
        const lon = form?.elements.namedItem('longitude');
        if (lat instanceof HTMLInputElement) lat.value = latitude.toFixed(5);
        if (lon instanceof HTMLInputElement) lon.value = longitude.toFixed(5);
        inspector.textContent = 'Coordinates taken from the map. Save the station to keep them.';
        return true;
      }
      const cluster = features.find((feature) => feature.layer?.id === 'hb-cov-cluster' || feature.layer?.id === 'hb-cov-count');
      if (cluster?.geometry?.type === 'Point') {
        const map = getMap();
        const source = map?.getSource('hb-cov-stations') as GeoJSONSource | undefined;
        const clusterId = Number(cluster.properties?.cluster_id);
        const lng = cluster.geometry.coordinates[0];
        const lat = cluster.geometry.coordinates[1];
        if (map && source && Number.isFinite(clusterId) && lng != null && lat != null) {
          source.getClusterExpansionZoom(clusterId, (error, zoom) => {
            if (!error && zoom != null) map.easeTo({ center: [lng, lat], zoom });
          });
        }
        return true;
      }
      const hit = features.find((feature) => feature.layer?.id === 'hb-cov-station' || feature.layer?.id === 'hb-cov-label' || feature.layer?.id === 'hb-cov-name');
      const id = hit?.properties?.id;
      if (typeof id === 'string') {
        selectStation(id);
        return true;
      }
      return false;
    },
  };
}

function circleFeature(station: StationRecord, radius: number, kind: string, disclaimer: string): Feature {
  const polygon = circlePolygon(station.longitude, station.latitude, radius);
  return {
    type: 'Feature',
    geometry: polygon || { type: 'Polygon', coordinates: [] },
    properties: { coverage_kind: kind, category: station.category, station_id: station.id, disclaimer },
  };
}

function featuresToStations(collection: FeatureCollection | undefined): StationRecord[] {
  const records: StationRecord[] = [];
  for (const feature of collection?.features || []) {
    if (feature.geometry?.type !== 'Point') continue;
    const [longitude, latitude] = feature.geometry.coordinates;
    const result = validateStation({ ...(feature.properties || {}), latitude, longitude });
    if (result.ok) records.push(result.station as StationRecord);
  }
  return records;
}

function featuresToObservations(collection: FeatureCollection | undefined): ObservationRecord[] {
  const records: ObservationRecord[] = [];
  for (const feature of collection?.features || []) {
    if (feature.geometry?.type !== 'Point') continue;
    const [longitude, latitude] = feature.geometry.coordinates;
    const result = validateObservation({ ...(feature.properties || {}), latitude, longitude });
    if (result.ok) records.push(result.observation as ObservationRecord);
  }
  return records;
}

function normalizeView(saved: (Partial<CoverageView> & { categories?: Record<string, boolean> }) | undefined): CoverageView {
  const next = { ...DEFAULT_VIEW };
  if (!saved) return next;
  for (const key of Object.keys(DEFAULT_VIEW) as Array<keyof CoverageView>) {
    if (typeof saved[key] === 'boolean') next[key] = saved[key];
  }
  const categories = saved.categories;
  if (categories) {
    if (categories.amateur_repeater === false) next.amateur_repeater = false;
    if (categories.gmrs_repeater === false) next.gmrs_repeater = false;
    if (categories.noaa_weather === false) next.noaa_weather = false;
    if (categories.meshtastic === false) next.meshtastic = false;
    next.personal = categories.home !== false || categories.personal_field !== false;
    if (categories.home === false && categories.personal_field === false) next.personal = false;
  }
  return next;
}

function formatFrequency(station: StationRecord): string {
  if (station.output_mhz && station.input_mhz) return `${station.output_mhz} MHz out / ${station.input_mhz} MHz in`;
  if (station.frequency) return `${station.frequency} MHz`;
  if (station.channel) return `Channel ${station.channel}`;
  return '';
}

function finite(value: FormDataEntryValue | null): number | undefined {
  if (value == null || value === '') return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

function section(title: string, open: boolean, ...nodes: HTMLElement[]): HTMLElement {
  const details = document.createElement('details');
  details.open = open;
  const summary = document.createElement('summary');
  summary.textContent = title;
  details.append(summary, ...nodes);
  return details;
}

function check(label: string, on: boolean, change: (on: boolean) => void, color?: string): HTMLElement {
  const row = document.createElement('label');
  row.className = 'check';
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.checked = on;
  input.addEventListener('change', () => change(input.checked));
  row.append(input, document.createTextNode(label));
  if (color) {
    const swatch = document.createElement('span');
    swatch.className = 'dot';
    swatch.style.background = color;
    row.append(swatch);
  }
  return row;
}

function labeled(text: string, control: HTMLElement): HTMLElement {
  const label = document.createElement('label');
  label.className = 'stack';
  const span = document.createElement('span');
  span.textContent = text;
  label.append(span, control);
  return label;
}

function textInput(name: string): HTMLInputElement {
  const input = document.createElement('input');
  input.name = name;
  input.type = name === 'verified_at' || name === 'observed_at' ? 'date' : 'text';
  return input;
}

function numberInput(name: string, step: number): HTMLInputElement {
  const input = document.createElement('input');
  input.name = name;
  input.type = 'number';
  input.step = String(step);
  return input;
}

function selectInput(name: string, options: Array<[string, string]>): HTMLSelectElement {
  const select = document.createElement('select');
  select.name = name;
  for (const [value, label] of options) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    select.append(option);
  }
  return select;
}

function button(label: string, onClick: () => void): HTMLButtonElement {
  const element = document.createElement('button');
  element.type = 'button';
  element.textContent = label;
  element.addEventListener('click', onClick);
  return element;
}

function download(filename: string, contents: string, type = 'application/geo+json'): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([contents], { type }));
  link.download = filename;
  link.click();
  URL.revokeObjectURL(link.href);
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export { LAYERS };

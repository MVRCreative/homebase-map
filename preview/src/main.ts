import type { FeatureCollection } from 'geojson';
import mapboxgl from 'mapbox-gl';
import type { GeoJSONSource, Map as MapboxMap, StyleSpecification } from 'mapbox-gl';
import 'mapbox-gl/dist/mapbox-gl.css';
import './style.css';
import { mountEditor } from './editor';
import { mountAdvisories, ADVISORY_LAYERS } from './advisories';
import { LAYERS as COVERAGE_LAYERS, mountCoverage } from './coverage';
import { SERVICE_LAYERS, mountServices } from './services';
import { mountSources } from './sources';
import { WAYPOINT_LAYERS, mountWaypoints } from './waypoints';

interface PreviewSource {
  id: string;
  kind: string;
  layer: string;
}

interface SchemaOption {
  default?: boolean | number | string;
}

interface PreviewStatus {
  vendor: boolean;
  style: boolean;
  publicToken: boolean;
  secretToken: boolean;
  grid: boolean;
  boundaries: boolean;
  michigan: { bbox: number[] };
  overlays: Array<{ id: string; label: string; generated: boolean }>;
}

interface LayerControl {
  id: string;
  label: string;
  keys: string[];
  source: 'basemap' | 'grid' | 'boundaries';
  hint?: string;
}

const LAYERS: LayerControl[] = [
  { id: 'topography', label: 'Topography', keys: ['showHillshade'], source: 'basemap' },
  { id: 'contours', label: 'Elevation contours', keys: ['showContours'], source: 'basemap', hint: 'Index contours from zoom 10. Intermediate contours from zoom 13. Labels are in feet.' },
  { id: 'elevation', label: 'Elevation labels', keys: ['showElevationPoints'], source: 'basemap', hint: 'Adds a height in feet to named peaks. Geographic names stay either way.' },
  { id: 'counties', label: 'County boundaries', keys: ['showCountyLines', 'showCountyLabels'], source: 'boundaries' },
  { id: 'municipal', label: 'Municipal boundaries', keys: ['showMunicipalLines'], source: 'boundaries', hint: 'City, village, and township limits share one line style.' },
  { id: 'townships', label: 'Township labels', keys: ['showTownshipLabels'], source: 'boundaries' },
  { id: 'miles', label: 'Mile grid', keys: ['showGridImperial'], source: 'grid' },
  { id: 'usng', label: 'USNG / MGRS grid', keys: ['showGridUSNG'], source: 'grid' },
  { id: 'latlon', label: 'Latitude / longitude', keys: ['showGridLatLon'], source: 'grid' },
  { id: 'emergency', label: 'Emergency services', keys: ['showEssentialServices'], source: 'basemap', hint: 'Hospitals, police, fire, airports, campgrounds, and related points of interest.' },
];

const VIEWS: Array<{ id: string; label: string; center?: [number, number]; zoom?: number }> = [
  { id: 'national', label: 'National', center: [-98.35, 39.5], zoom: 4.2 },
  { id: 'michigan', label: 'Michigan' },
  { id: 'regional', label: 'Regional', center: [-83.75, 42.27], zoom: 10 },
  { id: 'local', label: 'Local', center: [-83.748, 42.281], zoom: 14.2 },
  { id: 'street', label: 'Street', center: [-83.748, 42.281], zoom: 16.4 },
  { id: 'mountains', label: 'Mountains', center: [-105.68, 40.34], zoom: 12.2 },
];

const LEGEND: Array<{ swatch: string; label: string }> = [
  { swatch: 'road-interstate', label: 'Interstate' },
  { swatch: 'road-us', label: 'US highway' },
  { swatch: 'road-state', label: 'State highway' },
  { swatch: 'road-arterial', label: 'Arterial' },
  { swatch: 'road-street', label: 'Residential street' },
  { swatch: 'road-unpaved', label: 'Unpaved road' },
  { swatch: 'road-trail', label: 'Trail' },
  { swatch: 'contour-index', label: 'Index contour' },
  { swatch: 'contour', label: 'Intermediate contour' },
  { swatch: 'boundary-state', label: 'State line' },
  { swatch: 'boundary-county', label: 'County line' },
  { swatch: 'boundary-municipal', label: 'Municipal line' },
  { swatch: 'service', label: 'Hospital, police, fire' },
];

const setupEl = requireEl<HTMLElement>('#setup');
const layersEl = requireEl<HTMLFieldSetElement>('#layers');
const viewsEl = requireEl<HTMLElement>('#views');
const errorsEl = requireEl<HTMLElement>('#errors');
const readout = requireEl<HTMLElement>('#readout');
const legendEl = requireEl<HTMLElement>('#legend-body');

let map: MapboxMap | undefined;
let styleDoc: StyleSpecification | undefined;
let michiganBBox: [number, number, number, number] | undefined;
const configState: Record<string, boolean> = {};
let refreshTimer = 0;
let refreshGen = 0;
let cursor = '—';

function requireEl<T extends Element>(selector: string): T {
  const el = document.querySelector<T>(selector);
  if (!el) throw new Error(`Missing ${selector}`);
  return el;
}

function safe(value: string): string {
  return value
    .replace(/access_token=[^&\s"]+/g, 'access_token=***')
    .replace(/sk\.[A-Za-z0-9._-]+/g, 'sk.***')
    .replace(/pk\.[A-Za-z0-9._-]+/g, 'pk.***');
}

function note(text: string, bad = false): void {
  const p = document.createElement('p');
  p.textContent = text;
  if (bad) p.className = 'bad';
  setupEl.append(p);
}

function report(message: string): void {
  const text = safe(message);
  for (const child of errorsEl.children) if (child.textContent === text) return;
  const item = document.createElement('li');
  item.textContent = text;
  errorsEl.append(item);
  while (errorsEl.children.length > 4) errorsEl.firstChild?.remove();
}

function formatPair(lng: number, lat: number): string {
  const ns = lat >= 0 ? 'N' : 'S';
  const ew = lng >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(5)}° ${ns}, ${Math.abs(lng).toFixed(5)}° ${ew}`;
}

function paintReadout(): void {
  const zoom = map ? map.getZoom().toFixed(2) : '—';
  readout.textContent = `Cursor ${cursor} · z ${zoom}`;
}

function isBBox(value: number[]): value is [number, number, number, number] {
  return value.length === 4 && value.every((n) => Number.isFinite(n));
}

function availability(control: LayerControl, status: PreviewStatus): 'ready' | 'local' | 'missing' {
  if (control.source === 'grid') return status.grid ? 'local' : 'missing';
  if (control.source === 'boundaries') return status.boundaries ? 'local' : 'missing';
  return 'ready';
}

function styleSchema(style: StyleSpecification): Record<string, SchemaOption> {
  const schema = (style as { schema?: Record<string, SchemaOption> }).schema;
  return schema ?? {};
}

function previewSources(style: StyleSpecification): PreviewSource[] {
  const metadata = style.metadata as { 'homebase:preview'?: { sources?: PreviewSource[] } } | undefined;
  return metadata?.['homebase:preview']?.sources ?? [];
}

function buildLayers(style: StyleSpecification, status: PreviewStatus): void {
  const schema = styleSchema(style);
  for (const control of LAYERS) {
    const present = control.keys.filter((key) => schema[key]);
    const on = present.length > 0 && present.every((key) => schema[key]?.default !== false);
    for (const key of present) configState[key] = on;
    const state = availability(control, status);
    if (state === 'missing') continue;
    const row = document.createElement('div');
    row.className = 'layer';
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = on;
    input.dataset.layer = control.id;
    if (control.hint) input.title = control.hint;
    input.addEventListener('change', () => {
      for (const key of present) setOption(key, input.checked);
    });
    label.append(input, document.createTextNode(control.label));
    row.append(label);
    layersEl.append(row);
  }
}

function buildLegend(): void {
  for (const item of LEGEND) {
    const row = document.createElement('li');
    const swatch = document.createElement('span');
    swatch.className = `swatch ${item.swatch}`;
    swatch.setAttribute('aria-hidden', 'true');
    row.append(swatch, document.createTextNode(item.label));
    legendEl.append(row);
  }
}

function buildViews(): void {
  for (const view of VIEWS) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = view.label;
    button.dataset.view = view.id;
    button.setAttribute('aria-pressed', String(view.id === 'michigan'));
    button.addEventListener('click', () => {
      for (const other of viewsEl.querySelectorAll('button')) other.setAttribute('aria-pressed', String(other === button));
      showView(view.id);
    });
    viewsEl.append(button);
  }
}

function showView(id: string): void {
  if (!map) return;
  const view = VIEWS.find((item) => item.id === id);
  if (!view) return;
  if (view.id === 'michigan' && michiganBBox) {
    const [west, south, east, north] = michiganBBox;
    map.fitBounds([[west, south], [east, north]], { padding: 32, pitch: 0, bearing: 0, linear: true });
    return;
  }
  if (view.center && view.zoom !== undefined) {
    map.jumpTo({ center: view.center, zoom: view.zoom, pitch: 0, bearing: 0 });
  }
}

// Mapbox GL JS 3.36 loads a classic style as an import named "basemap".
// Config and GeoJSON sources live on that import, not on the root style.
const STYLE_IMPORT = 'basemap';

interface HomebaseFragment {
  getOwnSource(id: string): GeoJSONSource | undefined;
}

function homebaseFragment(instance: MapboxMap): HomebaseFragment | undefined {
  const style = (instance as unknown as { style?: { getFragmentStyle?: (id: string) => HomebaseFragment } }).style;
  return style?.getFragmentStyle?.(STYLE_IMPORT);
}

function setOption(key: string, value: boolean): void {
  configState[key] = value;
  if (map?.isStyleLoaded()) map.setConfigProperty(STYLE_IMPORT, key, value);
  if (key === 'showEssentialServices') services.syncBasemap();
}

function applyConfig(): void {
  if (!map?.isStyleLoaded()) return;
  for (const [key, value] of Object.entries(configState)) map.setConfigProperty(STYLE_IMPORT, key, value);
}

async function refreshLocal(): Promise<void> {
  if (!map) return;
  const sources = styleDoc ? previewSources(styleDoc) : [];
  if (!sources.length) return;
  const gen = ++refreshGen;
  const bounds = map.getBounds();
  if (!bounds) return;
  const bbox = [bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()].join(',');
  const zoom = map.getZoom();
  await Promise.all(sources.map(async (source) => {
    const response = await fetch(`/data/${source.kind}/${source.layer}?bbox=${bbox}&zoom=${zoom}`);
    const data = await response.json() as { type?: string; features?: unknown[]; warning?: string; truncated?: boolean };
    const geo = map ? homebaseFragment(map)?.getOwnSource(source.id) : undefined;
    if (gen !== refreshGen || !geo) return;
    const collection: FeatureCollection = { type: 'FeatureCollection', features: [] };
    if (Array.isArray(data.features)) collection.features = data.features as FeatureCollection['features'];
    geo.setData(collection);
    if (data.warning && !data.warning.includes('has not been generated')) report(data.warning);
    if (data.truncated) report(`${source.layer} was clipped in this view.`);
  }));
}

function scheduleRefresh(): void {
  window.clearTimeout(refreshTimer);
  refreshTimer = window.setTimeout(() => { refreshLocal().catch((error: unknown) => report(errorText(error))); }, 150);
}

async function loadStyle(): Promise<StyleSpecification> {
  const response = await fetch('/style.json?data=local');
  const body = await response.json() as { error?: string };
  if (!response.ok) throw new Error(body.error || 'Style request failed.');
  return body as StyleSpecification;
}

function syncSchema(style: StyleSpecification): void {
  const schema = styleSchema(style);
  for (const control of LAYERS) {
    const present = control.keys.filter((key) => schema[key]);
    const on = present.length > 0 && present.every((key) => schema[key]?.default !== false);
    for (const key of present) configState[key] = on;
    const input = layersEl.querySelector<HTMLInputElement>(`input[data-layer="${control.id}"]`);
    if (input) input.checked = on;
  }
}

function showStyle(style: StyleSpecification): void {
  if (!map) return;
  const camera = { center: map.getCenter(), zoom: map.getZoom(), pitch: 0, bearing: 0 };
  styleDoc = style;
  syncSchema(style);
  map.setStyle(style);
    map.once('style.load', () => {
    map?.jumpTo(camera);
    applyConfig();
    scheduleRefresh();
    coverage.onStyleLoad();
    services.onStyleLoad();
    waypoints.onStyleLoad();
    advisories.onStyleLoad();
  });
}

async function reloadStyle(): Promise<void> {
  showStyle(await loadStyle());
}

function lockNorthUp(instance: MapboxMap): void {
  instance.dragRotate.disable();
  instance.touchZoomRotate.disableRotation();
  instance.keyboard.disableRotation();
  instance.touchPitch.disable();
}

async function boot(): Promise<void> {
  buildViews();
  buildLegend();
  const [session, status] = await Promise.all([
    fetch('/session.json').then((response) => response.json() as Promise<{ publicToken?: string }>),
    fetch('/status').then((response) => response.json() as Promise<PreviewStatus>),
  ]);
  const bbox = status.michigan?.bbox ?? [];
  if (isBBox(bbox)) michiganBBox = bbox;
  if (!status.publicToken) note('MAPBOX_PUBLIC_TOKEN is missing from .env. Add a pk. token and refresh.', true);
  if (!status.vendor) note('The Outdoors base style is not pinned. Run npm run fetch.', true);
  if (!status.style) note('The Homebase style is not built. Run npm run check.', true);
  mountSources(requireEl('#data-sources-body'), status).catch((error: unknown) => report(errorText(error)));
  const token = session.publicToken ?? '';
  if (!token.startsWith('pk.') || !status.style) return;

  styleDoc = await loadStyle();
  buildLayers(styleDoc, status);
  mapboxgl.accessToken = token;
  map = new mapboxgl.Map({
    container: 'map',
    style: styleDoc,
    center: michiganBBox ? [(michiganBBox[0] + michiganBBox[2]) / 2, (michiganBBox[1] + michiganBBox[3]) / 2] : [-84.5, 44.3],
    zoom: 5.5,
    bearing: 0,
    pitch: 0,
    maxPitch: 0,
    minPitch: 0,
    projection: 'mercator',
    dragRotate: false,
    pitchWithRotate: false,
    touchPitch: false,
    attributionControl: true,
  });
  lockNorthUp(map);
  map.addControl(new mapboxgl.NavigationControl({ showCompass: false }), 'top-left');
  map.addControl(new mapboxgl.ScaleControl({ unit: 'imperial', maxWidth: 120 }), 'bottom-left');
  map.on('error', (event) => report(event.error?.message || 'Map error'));
  map.on('load', () => {
    applyConfig();
    showView('michigan');
    scheduleRefresh();
    coverage.onStyleLoad();
    services.onStyleLoad();
    waypoints.onStyleLoad();
    advisories.onStyleLoad();
  });
  map.on('mousemove', (event) => {
    cursor = formatPair(event.lngLat.lng, event.lngLat.lat);
    paintReadout();
  });
  map.on('mouseout', () => {
    cursor = '—';
    paintReadout();
  });
  map.on('move', paintReadout);
  map.on('moveend', scheduleRefresh);
  map.on('click', (event) => {
    const present = [...COVERAGE_LAYERS, ...SERVICE_LAYERS, ...WAYPOINT_LAYERS, ...ADVISORY_LAYERS].filter((id) => map?.getLayer(id));
    const features = present.length ? map?.queryRenderedFeatures(event.point, { layers: present }) ?? [] : [];
    if (coverage.handleMapClick(event.lngLat.lng, event.lngLat.lat, features)) return;
    if (waypoints.handleMapClick(event.lngLat.lng, event.lngLat.lat, features)) return;
    if (services.handleMapClick(features)) return;
    advisories.handleMapClick(features);
  });
}

const coverage = mountCoverage({
  root: requireEl('#coverage'),
  inspector: requireEl('#inspector'),
  getMap: () => map,
  report,
});

const services = mountServices({
  root: requireEl('#services'),
  inspector: requireEl('#inspector'),
  getMap: () => map,
  essentialOn: () => configState.showEssentialServices !== false,
  report,
});

const waypoints = mountWaypoints({
  root: requireEl('#waypoints'),
  inspector: requireEl('#inspector'),
  getMap: () => map,
  report,
});

const advisories = mountAdvisories({
  root: requireEl('#advisories'),
  inspector: requireEl('#inspector'),
  getMap: () => map,
  report,
});

mountEditor({
  root: requireEl('#editor'),
  actions: requireEl('#editor-actions'),
  status: requireEl('#editor-status'),
  onStyle: showStyle,
  report,
});

for (const tab of document.querySelectorAll<HTMLButtonElement>('[data-workspace]')) {
  tab.addEventListener('click', () => {
    const name = tab.dataset.workspace;
    for (const other of document.querySelectorAll<HTMLButtonElement>('[data-workspace]')) {
      other.setAttribute('aria-pressed', String(other === tab));
    }
    for (const id of ['map', 'design', 'coverage']) {
      const panel = document.getElementById(`workspace-${id}`);
      if (panel) panel.hidden = id !== name;
    }
  });
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

if (import.meta.hot) {
  import.meta.hot.on('homebase:style', (data) => {
    if (data?.ok === false) {
      report(data.error || 'Style rebuild failed');
      return;
    }
    reloadStyle().catch((error: unknown) => report(errorText(error)));
  });
}

boot().catch((error: unknown) => note(safe(errorText(error)), true));

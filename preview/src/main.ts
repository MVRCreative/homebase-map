import type { FeatureCollection } from 'geojson';
import mapboxgl from 'mapbox-gl';
import type { GeoJSONSource, Map as MapboxMap, StyleSpecification } from 'mapbox-gl';
import 'mapbox-gl/dist/mapbox-gl.css';
import './style.css';
import { formatCoordinate } from '../../cartography/coordinates.mjs';
import { runtimeGroup } from '../../cartography/groups.mjs';
import { SYMBOLS, symbolUrl } from '../../cartography/symbols.mjs';
import { mountAdvisories, ADVISORY_LAYERS } from './advisories';
import { LAYERS as COVERAGE_LAYERS, mountCoverage } from './coverage';
import { mountCrosshair, type CoordinateFormat } from './crosshair';
import { mountEditor } from './editor';
import { SERVICE_LAYERS, mountServices } from './services';
import { mountSources } from './sources';
import { WAYPOINT_LAYERS, mountWaypoints } from './waypoints';
import { OBJECTIVE_LAYERS, mountObjectives } from './objectives';

interface SchemaOption { default?: boolean | number | string }
interface PreviewSource { id: string; kind: string; layer: string }
interface PreviewStatus {
  vendor: boolean;
  style: boolean;
  publicToken: boolean;
  grid: boolean;
  boundaries: boolean;
  michigan: { bbox: number[] };
}

const PREF_KEY = 'homebase.layers.v1';
const ADMIN = new URLSearchParams(window.location.search).get('admin') === '1';
const STYLE_IMPORT = 'basemap';
const VIEWS: Array<{ id: string; label: string; center?: [number, number]; zoom?: number }> = [
  { id: 'national', label: 'National', center: [-98.35, 39.5], zoom: 4.2 },
  { id: 'michigan', label: 'Michigan' },
  { id: 'regional', label: 'Regional', center: [-83.75, 42.27], zoom: 10 },
  { id: 'local', label: 'Local', center: [-83.748, 42.281], zoom: 14.2 },
  { id: 'street', label: 'Street', center: [-83.748, 42.281], zoom: 16.4 },
  { id: 'mountains', label: 'Mountains', center: [-105.68, 40.34], zoom: 12.2 },
];
const LINE_LEGEND: Array<{ swatch: string; label: string }> = [
  { swatch: 'road-interstate', label: 'Interstate' },
  { swatch: 'road-us', label: 'US highway' },
  { swatch: 'road-state', label: 'State highway' },
  { swatch: 'road-arterial', label: 'Arterial' },
  { swatch: 'road-street', label: 'Street' },
  { swatch: 'road-unpaved', label: 'Unpaved road' },
  { swatch: 'road-trail', label: 'Trail' },
  { swatch: 'contour-index', label: 'Index contour' },
  { swatch: 'contour', label: 'Intermediate contour' },
  { swatch: 'boundary-state', label: 'State line' },
  { swatch: 'boundary-county', label: 'County line' },
  { swatch: 'boundary-municipal', label: 'Municipal line' },
];

const errorsEl = requireEl<HTMLElement>('#errors');
const readout = requireEl<HTMLElement>('#readout');
const legendEl = requireEl<HTMLElement>('#legend-body');
const viewsEl = requireEl<HTMLElement>('#views');
const panelEl = requireEl<HTMLElement>('#panel');
const formatEl = requireEl<HTMLSelectElement>('#coord-format');
const crosshairButton = requireEl<HTMLButtonElement>('#crosshair-toggle');
const exportMenu = requireEl<HTMLElement>('#export-menu');
const crosshair = mountCrosshair(requireEl('#reticle'));

let map: MapboxMap | undefined;
let styleDoc: StyleSpecification | undefined;
let michiganBBox: [number, number, number, number] | undefined;
let tool: 'pan' | 'waypoints' = 'pan';
let panel = '';
let format: CoordinateFormat = 'decimal';
let crosshairOn = false;
let routesOn = true;
let applyingView = false;
let refreshTimer = 0;
let refreshGen = 0;
let pointer: { longitude: number; latitude: number } | null = null;
const configState: Record<string, boolean> = {};
const runtime: Record<string, boolean> = {
  landcover: true, water: true, buildings: true, highways: true, arterials: true, streets: true, trails: true, rail: true,
};

loadPrefs();
formatEl.value = format;
crosshair.setEnabled(crosshairOn);
crosshairButton.setAttribute('aria-pressed', String(crosshairOn));
buildViews();
buildLegend();
bindChrome();

const coverage = mountCoverage({
  root: requireEl('#coverage'),
  inspector: requireEl('#inspector'),
  getMap: () => map,
  report,
  onView: paintComms,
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
  onSelect: () => showPanel('waypoints'),
  onDraw: () => setTool('waypoints'),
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
waypoints.setVisible(routesOn);
const objectives = mountObjectives({
  root: requireEl('#objectives'),
  inspector: requireEl('#inspector'),
  hud: requireEl('#mission'),
  banner: requireEl('#mission-banner'),
  confirm: requireEl('#mission-confirm'),
  outcome: requireEl('#mission-outcome'),
  history: requireEl('#history'),
  getMap: () => map,
  report,
  admin: ADMIN,
  onLiveChange: (live) => {
    document.body.classList.toggle('mission-active', live);
    map?.resize();
  },
  onInspect: () => closePanel(),
});

function requireEl<T extends Element>(selector: string): T {
  const el = document.querySelector<T>(selector);
  if (!el) throw new Error(`Missing ${selector}`);
  return el;
}

function safe(value: string): string {
  return value.replace(/access_token=[^&\s"]+/g, 'access_token=***').replace(/sk\.[A-Za-z0-9._-]+/g, 'sk.***').replace(/pk\.[A-Za-z0-9._-]+/g, 'pk.***');
}

function report(message: string): void {
  const text = safe(message);
  for (const child of errorsEl.children) if (child.textContent === text) return;
  const item = document.createElement('li');
  item.textContent = text;
  errorsEl.append(item);
  while (errorsEl.children.length > 3) errorsEl.firstChild?.remove();
}

function loadPrefs(): void {
  try {
    const saved = JSON.parse(localStorage.getItem(PREF_KEY) || '{}') as {
      config?: Record<string, boolean>;
      runtime?: Record<string, boolean>;
      routes?: boolean;
      format?: string;
      crosshair?: boolean;
    };
    if (saved.config) Object.assign(configState, saved.config);
    if (saved.runtime) Object.assign(runtime, saved.runtime);
    if (typeof saved.routes === 'boolean') routesOn = saved.routes;
    if (saved.format === 'decimal' || saved.format === 'dms' || saved.format === 'usng') format = saved.format;
    if (typeof saved.crosshair === 'boolean') crosshairOn = saved.crosshair;
  } catch {
    /* Ignore a damaged preference file and keep the defaults. */
  }
}

function savePrefs(): void {
  localStorage.setItem(PREF_KEY, JSON.stringify({ config: configState, runtime, routes: routesOn, format, crosshair: crosshairOn }));
}

function paintReadout(): void {
  const zoom = map ? map.getZoom().toFixed(1) : '—';
  readout.textContent = pointer ? `${formatCoordinate(pointer.longitude, pointer.latitude, format).pair} · z ${zoom}` : `z ${zoom}`;
}

function styleSchema(style: StyleSpecification): Record<string, SchemaOption> {
  return (style as { schema?: Record<string, SchemaOption> }).schema ?? {};
}

function previewSources(style: StyleSpecification): PreviewSource[] {
  const metadata = style.metadata as { 'homebase:preview'?: { sources?: PreviewSource[] } } | undefined;
  return metadata?.['homebase:preview']?.sources ?? [];
}

function syncControls(style: StyleSpecification): void {
  const schema = styleSchema(style);
  for (const input of document.querySelectorAll<HTMLInputElement>('[data-config]')) {
    const keys = (input.dataset.config || '').split(/\s+/).filter((key) => schema[key]);
    if (!keys.length) continue;
    const on = keys.every((key) => (typeof configState[key] === 'boolean' ? configState[key] : schema[key]?.default !== false));
    for (const key of keys) configState[key] = on;
    input.checked = on;
  }
  for (const input of document.querySelectorAll<HTMLInputElement>('[data-runtime]')) {
    const key = input.dataset.runtime || '';
    input.checked = runtime[key] !== false;
  }
  const routes = document.querySelector<HTMLInputElement>('[data-master="routes"]');
  if (routes) routes.checked = routesOn;
  syncMasters();
}

function setOption(key: string, value: boolean): void {
  configState[key] = value;
  if (map?.isStyleLoaded()) map.setConfigProperty(STYLE_IMPORT, key, value);
  if (key === 'showEssentialServices') services.syncBasemap();
  savePrefs();
}

function applyConfig(): void {
  if (!map?.isStyleLoaded()) return;
  for (const [key, value] of Object.entries(configState)) map.setConfigProperty(STYLE_IMPORT, key, value);
}

function layerIds(instance: MapboxMap): string[] {
  const ids: string[] = [];
  const style = instance.getStyle() as { layers?: Array<{ id: string }>; imports?: Array<{ id: string; data?: { layers?: Array<{ id: string }> } }> };
  for (const layer of style.layers ?? []) ids.push(layer.id);
  for (const imported of style.imports ?? []) {
    for (const layer of imported.data?.layers ?? []) ids.push(`${imported.id}/${layer.id}`);
  }
  return ids;
}

function applyRuntime(): void {
  if (!map?.isStyleLoaded()) return;
  for (const id of layerIds(map)) {
    if (!map.getLayer(id)) continue;
    const group = runtimeGroup(id);
    if (!group || typeof runtime[group] !== 'boolean') continue;
    map.setLayoutProperty(id, 'visibility', runtime[group] ? 'visible' : 'none');
  }
}

function syncMasters(): void {
  for (const master of document.querySelectorAll<HTMLInputElement>('[data-master]')) {
    const group = master.closest('.group');
    const boxes = [...(group?.querySelectorAll<HTMLInputElement>('[data-runtime], [data-config], [data-comms]') ?? [])].filter((input) => input !== master);
    if (!boxes.length || master.dataset.master === 'routes') continue;
    const on = boxes.filter((input) => input.checked).length;
    master.checked = on === boxes.length;
    master.indeterminate = on > 0 && on < boxes.length;
  }
}

function paintComms(view: { markers: boolean; estimated: boolean; hypothetical: boolean; published: boolean }): void {
  applyingView = true;
  const markers = document.querySelector<HTMLInputElement>('[data-comms="markers"]');
  const areas = document.querySelector<HTMLInputElement>('[data-comms="coverage"]');
  if (markers) markers.checked = view.markers;
  if (areas) {
    const any = view.estimated || view.hypothetical || view.published;
    const all = view.estimated && view.hypothetical && view.published;
    areas.checked = any;
    areas.indeterminate = any && !all;
  }
  applyingView = false;
  syncMasters();
}

function bindChrome(): void {
  for (const button of document.querySelectorAll<HTMLButtonElement>('.group-toggle')) {
    button.addEventListener('click', () => {
      const group = button.closest('.group');
      const collapsed = group?.classList.toggle('collapsed') ?? false;
      button.setAttribute('aria-expanded', String(!collapsed));
    });
  }
  for (const input of document.querySelectorAll<HTMLInputElement>('[data-config], [data-runtime], [data-comms]')) {
    input.addEventListener('change', () => {
      if (applyingView) return;
      if (input.dataset.master === 'essential') {
        setOption('showEssentialServices', input.checked);
        services.setAll(input.checked);
        input.indeterminate = false;
        return;
      }
      for (const key of (input.dataset.config || '').split(/\s+/).filter(Boolean)) setOption(key, input.checked);
      if (input.dataset.runtime) {
        runtime[input.dataset.runtime] = input.checked;
        applyRuntime();
        savePrefs();
      }
      if (input.dataset.comms === 'markers') coverage.setMarkers(input.checked);
      if (input.dataset.comms === 'coverage') coverage.setCoverage(input.checked);
      syncMasters();
    });
  }
  for (const master of document.querySelectorAll<HTMLInputElement>('[data-master]')) {
    if (master.dataset.config || master.dataset.master === 'essential') continue;
    master.addEventListener('change', () => {
      const name = master.dataset.master;
      master.indeterminate = false;
      if (name === 'comms') {
        coverage.setMarkers(master.checked);
        coverage.setCoverage(master.checked);
        return;
      }
      if (name === 'routes') {
        routesOn = master.checked;
        waypoints.setVisible(routesOn);
        savePrefs();
        return;
      }
      const group = master.closest('.group');
      for (const input of group?.querySelectorAll<HTMLInputElement>('[data-runtime], [data-config]') ?? []) {
        if (input === master) continue;
        input.checked = master.checked;
        input.dispatchEvent(new Event('change'));
      }
    });
  }
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-tool]')) {
    button.addEventListener('click', () => setTool(button.dataset.tool === 'waypoints' ? 'waypoints' : 'pan'));
  }
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-panel]')) {
    button.addEventListener('click', () => openPanel(button.dataset.panel || 'layers', button.dataset.group));
  }
  requireEl('#panel-close').addEventListener('click', closePanel);
  requireEl('[data-action="export"]').addEventListener('click', () => {
    const open = exportMenu.hidden;
    exportMenu.hidden = !open;
    requireEl<HTMLButtonElement>('[data-action="export"]').setAttribute('aria-expanded', String(open));
  });
  requireEl('#export-png').addEventListener('click', exportImage);
  requireEl('#export-print').addEventListener('click', printMap);
  formatEl.addEventListener('change', () => {
    if (formatEl.value === 'decimal' || formatEl.value === 'dms' || formatEl.value === 'usng') format = formatEl.value;
    savePrefs();
    paintReadout();
  });
  crosshairButton.addEventListener('click', () => {
    crosshairOn = !crosshairOn;
    crosshair.setEnabled(crosshairOn);
    crosshairButton.setAttribute('aria-pressed', String(crosshairOn));
    savePrefs();
  });
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closePanel();
  });
}

function setTool(next: 'pan' | 'waypoints'): void {
  tool = next;
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-tool]')) {
    button.setAttribute('aria-pressed', String(button.dataset.tool === next));
  }
  waypoints.setActive(next === 'waypoints');
  if (next === 'waypoints') showPanel('waypoints');
}

function showPanel(name: string): void {
  if (panel === name) return;
  openPanel(name);
}

function openPanel(name: string, group?: string): void {
  exportMenu.hidden = true;
  if (panel === name && !group) {
    closePanel();
    return;
  }
  panel = name;
  panelEl.hidden = false;
  const titles: Record<string, string> = { layers: 'Layers', comms: 'Communications', waypoints: 'Waypoints', objectives: 'Objectives', history: 'Operations history', design: 'Design' };
  requireEl('#panel-title').textContent = titles[name] || 'Map';
  if (name === 'history') objectives.refreshHistory();
  for (const id of ['layers', 'comms', 'waypoints', 'objectives', 'history', 'design']) {
    const section = document.getElementById(`panel-${id}`);
    if (section) section.hidden = id !== name;
  }
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-panel]')) {
    const matches = button.dataset.panel === name && (button.dataset.group || '') === (group || '');
    button.setAttribute('aria-expanded', String(matches || (button.dataset.panel === name && !button.dataset.group && !group)));
  }
  if (group) {
    const block = document.querySelector<HTMLElement>(`[data-group="${group}"]`);
    block?.classList.remove('collapsed');
    block?.querySelector('.group-toggle')?.setAttribute('aria-expanded', 'true');
    block?.scrollIntoView({ block: 'nearest' });
  }
}

function closePanel(): void {
  panel = '';
  panelEl.hidden = true;
  exportMenu.hidden = true;
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-panel], [data-action="export"]')) {
    button.setAttribute('aria-expanded', 'false');
  }
}

function buildViews(): void {
  for (const view of VIEWS) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = view.label;
    button.setAttribute('aria-pressed', String(view.id === 'michigan'));
    button.addEventListener('click', () => {
      for (const other of viewsEl.querySelectorAll('button')) other.setAttribute('aria-pressed', String(other === button));
      showView(view.id);
    });
    viewsEl.append(button);
  }
}

function buildLegend(): void {
  for (const item of LINE_LEGEND) {
    const row = document.createElement('li');
    const swatch = document.createElement('span');
    swatch.className = `swatch ${item.swatch}`;
    swatch.setAttribute('aria-hidden', 'true');
    row.append(swatch, document.createTextNode(item.label));
    legendEl.append(row);
  }
  for (const symbol of SYMBOLS) {
    const row = document.createElement('li');
    const icon = document.createElement('img');
    icon.className = 'symbol';
    icon.alt = '';
    icon.src = symbolUrl(symbol.id);
    row.append(icon, document.createTextNode(symbol.label));
    legendEl.append(row);
  }
}

function showView(id: string): void {
  if (!map) return;
  const view = VIEWS.find((item) => item.id === id);
  if (!view) return;
  if (view.id === 'michigan' && michiganBBox) {
    const [west, south, east, north] = michiganBBox;
    map.fitBounds([[west, south], [east, north]], { padding: 28, pitch: 0, bearing: 0, linear: true });
    return;
  }
  if (view.center && view.zoom !== undefined) map.jumpTo({ center: view.center, zoom: view.zoom, pitch: 0, bearing: 0 });
}

interface HomebaseFragment { getOwnSource(id: string): GeoJSONSource | undefined }

function homebaseFragment(instance: MapboxMap): HomebaseFragment | undefined {
  const style = (instance as unknown as { style?: { getFragmentStyle?: (id: string) => HomebaseFragment } }).style;
  return style?.getFragmentStyle?.(STYLE_IMPORT);
}

async function refreshLocal(): Promise<void> {
  if (!map || !styleDoc) return;
  const sources = previewSources(styleDoc);
  if (!sources.length) return;
  const gen = ++refreshGen;
  const bounds = map.getBounds();
  if (!bounds) return;
  const bbox = [bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()].join(',');
  const zoom = map.getZoom();
  await Promise.all(sources.map(async (source) => {
    const response = await fetch(`/data/${source.kind}/${source.layer}?bbox=${bbox}&zoom=${zoom}`);
    const data = await response.json() as { features?: FeatureCollection['features']; warning?: string; truncated?: boolean };
    const geo = map ? homebaseFragment(map)?.getOwnSource(source.id) : undefined;
    if (gen !== refreshGen || !geo) return;
    geo.setData({ type: 'FeatureCollection', features: Array.isArray(data.features) ? data.features : [] });
    if (data.warning && !data.warning.includes('has not been generated')) report(data.warning);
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

function showStyle(style: StyleSpecification): void {
  if (!map) return;
  const camera = { center: map.getCenter(), zoom: map.getZoom(), pitch: 0, bearing: 0 };
  styleDoc = style;
  syncControls(style);
  map.setStyle(style);
  map.once('style.load', () => {
    map?.jumpTo(camera);
    applyConfig();
    applyRuntime();
    scheduleRefresh();
    coverage.onStyleLoad();
    services.onStyleLoad();
    waypoints.onStyleLoad();
    advisories.onStyleLoad();
    objectives.onStyleLoad();
  });
}

function lockNorthUp(instance: MapboxMap): void {
  instance.dragRotate.disable();
  instance.touchZoomRotate.disableRotation();
  instance.keyboard.disableRotation();
  instance.touchPitch.disable();
}

function exportImage(): void {
  if (!map) return;
  exportMenu.hidden = true;
  const link = document.createElement('a');
  link.href = map.getCanvas().toDataURL('image/png');
  link.download = 'openops-map.png';
  link.click();
}

function printMap(): void {
  exportMenu.hidden = true;
  document.body.classList.add('map-only');
  window.addEventListener('afterprint', () => {
    document.body.classList.remove('map-only');
    map?.resize();
  }, { once: true });
  window.print();
}

function movePointer(x: number, y: number, longitude: number, latitude: number): void {
  pointer = { longitude, latitude };
  paintReadout();
  crosshair.move(x, y, longitude, latitude, format);
}

async function boot(): Promise<void> {
  const [session, status] = await Promise.all([
    fetch('/session.json').then((response) => response.json() as Promise<{ publicToken?: string }>),
    fetch('/status').then((response) => response.json() as Promise<PreviewStatus>),
  ]);
  const bbox = status.michigan?.bbox ?? [];
  if (bbox.length === 4 && bbox.every((value) => Number.isFinite(value))) michiganBBox = bbox as [number, number, number, number];
  if (!status.publicToken || !status.style) report('The map style is not ready. Check the local token and run npm run check.');
  mountSources(requireEl('#data-sources-body'), status).catch((error: unknown) => report(errorText(error)));
  const token = session.publicToken ?? '';
  if (!token.startsWith('pk.') || !status.style) return;
  styleDoc = await loadStyle();
  syncControls(styleDoc);
  mapboxgl.accessToken = token;
  map = new mapboxgl.Map({
    container: 'map',
    style: styleDoc,
    center: michiganBBox ? [(michiganBBox[0] + michiganBBox[2]) / 2, (michiganBBox[1] + michiganBBox[3]) / 2] : [-84.5, 44.3],
    zoom: 5.6,
    bearing: 0,
    pitch: 0,
    maxPitch: 0,
    minPitch: 0,
    projection: 'mercator',
    dragRotate: false,
    pitchWithRotate: false,
    touchPitch: false,
    attributionControl: true,
    preserveDrawingBuffer: true,
  });
  lockNorthUp(map);
  map.addControl(new mapboxgl.NavigationControl({ showCompass: false, visualizePitch: false }), 'top-left');
  map.addControl(new mapboxgl.ScaleControl({ unit: 'imperial', maxWidth: 100 }), 'bottom-left');
  map.on('error', (event) => report(event.error?.message || 'Map error'));
  map.on('load', () => {
    applyConfig();
    applyRuntime();
    showView('michigan');
    scheduleRefresh();
    coverage.onStyleLoad();
    services.onStyleLoad();
    waypoints.onStyleLoad();
    advisories.onStyleLoad();
    objectives.onStyleLoad();
    paintReadout();
  });
  map.on('mousemove', (event) => movePointer(event.point.x, event.point.y, event.lngLat.lng, event.lngLat.lat));
  map.on('mouseout', () => {
    pointer = null;
    crosshair.hide();
    paintReadout();
  });
  map.on('move', paintReadout);
  map.on('moveend', scheduleRefresh);
  map.on('click', (event) => {
    const present = [...OBJECTIVE_LAYERS, ...COVERAGE_LAYERS, ...SERVICE_LAYERS, ...WAYPOINT_LAYERS, ...ADVISORY_LAYERS].filter((id) => map?.getLayer(id));
    const features = present.length ? map?.queryRenderedFeatures(event.point, { layers: present }) ?? [] : [];
    if (objectives.handleMapClick(event.lngLat.lng, event.lngLat.lat, features)) return;
    if (waypoints.handleMapClick(event.lngLat.lng, event.lngLat.lat, features)) return;
    if (coverage.handleMapClick(event.lngLat.lng, event.lngLat.lat, features)) return;
    if (services.handleMapClick(features)) return;
    advisories.handleMapClick(features);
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
    loadStyle().then(showStyle).catch((error: unknown) => report(errorText(error)));
  });
}

boot().catch((error: unknown) => report(safe(errorText(error))));

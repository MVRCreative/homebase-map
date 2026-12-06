import type { Feature, FeatureCollection } from 'geojson';
import type { GeoJSONFeature, GeoJSONSource, Map as MapboxMap } from 'mapbox-gl';
import { SERVICE_CATEGORIES } from '../../places/services.mjs';

const SOURCE = 'hb-svc';
export const SERVICE_LAYERS = ['hb-svc-cluster', 'hb-svc-count', 'hb-svc-point', 'hb-svc-glyph', 'hb-svc-name'];
const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };

interface ServiceProperties {
  id?: string;
  name?: string;
  category?: string;
  city?: string;
  address?: string;
  source?: string;
  facility?: string;
  glyph?: string;
}

export function mountServices(options: {
  root: HTMLElement;
  inspector: HTMLElement;
  getMap: () => MapboxMap | undefined;
  essentialOn: () => boolean;
  report: (message: string) => void;
}): { onStyleLoad: () => void; handleMapClick: (features: GeoJSONFeature[]) => boolean; syncBasemap: () => void } {
  const { root, inspector, getMap, essentialOn, report } = options;
  let features: Feature[] = [];
  let query = '';
  const visible: Record<string, boolean> = Object.fromEntries(SERVICE_CATEGORIES.map((item) => [item.id, true]));
  let poiLayer = '';
  let airportLayer = '';
  let basePoiFilter: unknown;
  let reported = false;

  root.replaceChildren();
  const note = document.createElement('p');
  note.className = 'editor-note';
  note.textContent = 'Imported places replace the matching basemap symbols while they are on, so a place is not drawn twice. Parks and trailheads stay on the basemap.';
  const search = document.createElement('input');
  search.type = 'search';
  search.placeholder = 'Search name or city';
  search.addEventListener('input', () => {
    query = search.value.trim().toLowerCase();
    paintList();
    syncMap();
  });
  const toggles = document.createElement('div');
  const list = document.createElement('ul');
  list.className = 'station-list';
  root.append(note, search, toggles, list);
  paintToggles();
  load().catch((error: unknown) => report(error instanceof Error ? error.message : String(error)));

  function paintToggles(): void {
    toggles.replaceChildren();
    const missing = SERVICE_CATEGORIES.filter((category) => features.filter((feature) => feature.properties?.category === category.id).length === 0);
    if (missing.length) {
      const gap = document.createElement('p');
      gap.className = 'editor-note';
      gap.textContent = `${missing.map((item) => item.label).join(', ')} are not in the imported file. Their basemap symbols stay on.`;
      toggles.append(gap);
    }
    for (const category of SERVICE_CATEGORIES) {
      const count = features.filter((feature) => feature.properties?.category === category.id).length;
      if (!count) continue;
      const row = document.createElement('label');
      row.className = 'check';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = visible[category.id] !== false;
      input.addEventListener('change', () => {
        visible[category.id] = input.checked;
        paintList();
        syncMap();
        syncBasemap();
      });
      const swatch = document.createElement('span');
      swatch.className = 'dot';
      swatch.style.background = category.color;
      row.append(input, document.createTextNode(`${category.label} (${count})`), swatch);
      toggles.append(row);
    }
  }

  function shown(): Feature[] {
    return features.filter((feature) => {
      const properties = feature.properties as ServiceProperties | null;
      if (!properties || visible[properties.category || ''] === false) return false;
      if (!query) return true;
      const hay = `${properties.name || ''} ${properties.city || ''}`.toLowerCase();
      return hay.includes(query);
    });
  }

  function paintList(): void {
    list.replaceChildren();
    const matches = shown();
    const item = document.createElement('li');
    item.textContent = query ? `${matches.length} matches` : '';
    if (query) list.append(item);
    for (const feature of matches.slice(0, 12)) {
      const properties = feature.properties as ServiceProperties;
      const row = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = properties.name || serviceLabel(properties.category);
      button.addEventListener('click', () => focus(feature));
      row.append(button);
      list.append(row);
    }
  }

  function focus(feature: Feature): void {
    const coordinates = feature.geometry?.type === 'Point' ? feature.geometry.coordinates : [];
    const lng = coordinates[0];
    const lat = coordinates[1];
    const map = getMap();
    if (map && lng != null && lat != null) map.flyTo({ center: [lng, lat], zoom: Math.max(map.getZoom(), 13) });
    paintInspector(feature.properties as ServiceProperties);
  }

  function paintInspector(properties: ServiceProperties): void {
    inspector.dataset.owner = 'services';
    inspector.hidden = false;
    inspector.replaceChildren();
    const lines = [
      properties.name || serviceLabel(properties.category),
      serviceLabel(properties.category),
      properties.facility || '',
      properties.address || '',
      properties.city || '',
      properties.source ? `Source ${properties.source}` : '',
    ].filter(Boolean);
    for (const line of lines) {
      const p = document.createElement('p');
      p.textContent = line;
      inspector.append(p);
    }
  }

  async function load(): Promise<void> {
    const response = await fetch('/api/data/services');
    const body = await response.json() as FeatureCollection;
    features = Array.isArray(body.features) ? body.features : [];
    paintToggles();
    paintList();
    syncMap();
    syncBasemap();
  }

  function syncMap(): void {
    const map = getMap();
    const source = map?.getSource(SOURCE) as GeoJSONSource | undefined;
    if (!source) return;
    const data = shown().map((feature) => {
      const category = SERVICE_CATEGORIES.find((item) => item.id === feature.properties?.category);
      return { ...feature, properties: { ...feature.properties, glyph: category?.glyph || '•' } };
    });
    source.setData({ type: 'FeatureCollection', features: data });
  }

  function onStyleLoad(): void {
    const map = getMap();
    if (!map) return;
    rememberBasemap(map);
    if (!map.getSource(SOURCE)) {
      map.addSource(SOURCE, { type: 'geojson', data: EMPTY, cluster: true, clusterRadius: 48, clusterMaxZoom: 8 });
    }
    const color = ['match', ['get', 'category'], ...SERVICE_CATEGORIES.flatMap((item) => [item.id, item.color]), '#626860'] as unknown as string;
    if (!map.getLayer('hb-svc-cluster')) {
      map.addLayer({ id: 'hb-svc-cluster', type: 'circle', source: SOURCE, filter: ['has', 'point_count'], paint: { 'circle-color': '#626860', 'circle-radius': ['step', ['get', 'point_count'], 12, 20, 16, 80, 20], 'circle-opacity': 0.85 } });
      map.addLayer({ id: 'hb-svc-count', type: 'symbol', source: SOURCE, filter: ['has', 'point_count'], layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-size': 11, 'text-font': ['DIN Pro Medium', 'Arial Unicode MS Regular'] }, paint: { 'text-color': '#F3F0E5' } });
      map.addLayer({ id: 'hb-svc-point', type: 'circle', source: SOURCE, filter: ['!', ['has', 'point_count']], paint: { 'circle-radius': 6, 'circle-color': color, 'circle-stroke-color': '#F3F0E5', 'circle-stroke-width': 1.4 } });
      map.addLayer({ id: 'hb-svc-glyph', type: 'symbol', source: SOURCE, filter: ['!', ['has', 'point_count']], layout: { 'text-field': ['get', 'glyph'], 'text-size': 10, 'text-font': ['DIN Pro Bold', 'Arial Unicode MS Bold'] }, paint: { 'text-color': '#F3F0E5' } });
      map.addLayer({ id: 'hb-svc-name', type: 'symbol', source: SOURCE, filter: ['!', ['has', 'point_count']], minzoom: 13, layout: { 'text-field': ['coalesce', ['get', 'name'], ['get', 'category']], 'text-size': 11, 'text-font': ['DIN Pro Medium', 'Arial Unicode MS Regular'], 'text-offset': [0, 1.1], 'text-anchor': 'top', 'text-optional': true }, paint: { 'text-color': '#252B2A', 'text-halo-color': '#F3F0E5', 'text-halo-width': 1.2 } });
    }
    syncMap();
    syncBasemap();
  }

  function rememberBasemap(map: MapboxMap): void {
    poiLayer = resolveLayer(map, 'poi-label');
    airportLayer = resolveLayer(map, 'airport-label');
    if (poiLayer) basePoiFilter = map.getFilter(poiLayer);
  }

  function syncBasemap(): void {
    const map = getMap();
    if (!map) return;
    if (!poiLayer) rememberBasemap(map);
    const loaded = new Set(features.map((feature) => String(feature.properties?.category || '')));
    const hidden = SERVICE_CATEGORIES.filter((item) => item.maki && loaded.has(item.id) && visible[item.id] !== false).map((item) => item.maki);
    try {
      if (poiLayer && basePoiFilter) {
        const filter = hidden.length
          ? ['all', basePoiFilter, ['!', ['match', ['get', 'maki'], hidden, true, false]]]
          : basePoiFilter;
        map.setFilter(poiLayer, filter as never);
      }
      if (airportLayer) {
        const show = essentialOn() && !(loaded.has('airport') && visible.airport !== false);
        map.setLayoutProperty(airportLayer, 'visibility', show ? 'visible' : 'none');
      }
    } catch (error) {
      if (!reported) {
        reported = true;
        report(error instanceof Error ? error.message : String(error));
      }
    }
  }

  function handleMapClick(clicked: GeoJSONFeature[]): boolean {
    const cluster = clicked.find((feature) => feature.layer?.id === 'hb-svc-cluster' || feature.layer?.id === 'hb-svc-count');
    if (cluster && cluster.geometry?.type === 'Point') {
      const map = getMap();
      const source = map?.getSource(SOURCE) as GeoJSONSource | undefined;
      const clusterId = Number(cluster.properties?.cluster_id);
      if (map && source && Number.isFinite(clusterId)) {
        const lng = cluster.geometry.coordinates[0];
        const lat = cluster.geometry.coordinates[1];
        if (lng == null || lat == null) return true;
        source.getClusterExpansionZoom(clusterId, (error, zoom) => {
          if (!error && zoom != null) map.easeTo({ center: [lng, lat], zoom });
        });
      }
      return true;
    }
    const hit = clicked.find((feature) => feature.layer?.id === 'hb-svc-point' || feature.layer?.id === 'hb-svc-glyph');
    if (!hit?.properties) return false;
    paintInspector(hit.properties as ServiceProperties);
    return true;
  }

  return { onStyleLoad, handleMapClick, syncBasemap };
}

function serviceLabel(id: string | undefined): string {
  return SERVICE_CATEGORIES.find((item) => item.id === id)?.label || 'Place';
}

function resolveLayer(map: MapboxMap, id: string): string {
  if (map.getLayer(id)) return id;
  if (map.getLayer(`basemap/${id}`)) return `basemap/${id}`;
  return '';
}

import type { Feature, FeatureCollection } from 'geojson';
import type { GeoJSONFeature, GeoJSONSource, Map as MapboxMap } from 'mapbox-gl';
import { labelAt, shownAt, symbolById, symbolUrl } from '../../cartography/symbols.mjs';
import { SERVICE_CATEGORIES } from '../../places/services.mjs';
import { installSymbols } from './symbols';

const SOURCE = 'hb-svc';
export const SERVICE_LAYERS = ['hb-svc-symbol'];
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
}): { onStyleLoad: () => void; handleMapClick: (features: GeoJSONFeature[]) => boolean; syncBasemap: () => void; setAll: (on: boolean) => void } {
  const { root, inspector, getMap, essentialOn, report } = options;
  let features: Feature[] = [];
  let query = '';
  const visible: Record<string, boolean> = Object.fromEntries(SERVICE_CATEGORIES.map((item) => [item.id, true]));
  let poiLayer = '';
  let airportLayer = '';
  let basePoiFilter: unknown;
  let reported = false;
  let signature = '';
  let zoomBound = false;
  let suspended: Record<string, boolean> | null = null;

  root.replaceChildren();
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
  root.append(search, toggles, list);
  paintToggles();
  load().catch((error: unknown) => report(error instanceof Error ? error.message : String(error)));

  function paintToggles(): void {
    toggles.replaceChildren();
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
        syncMap(true);
        syncBasemap();
      });
      const icon = document.createElement('img');
      icon.className = 'symbol';
      icon.alt = '';
      icon.src = symbolUrl(category.id);
      row.append(input, icon, document.createTextNode(`${category.label} (${count})`));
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
    if (!query) return;
    const matches = shown();
    const item = document.createElement('li');
    item.textContent = `${matches.length} matches`;
    list.append(item);
    for (const feature of matches.slice(0, 8)) {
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

  function featureSignature(zoom: number): string {
    return SERVICE_CATEGORIES.map((item) => `${item.id}${shownAt(item.id, zoom) ? '1' : '0'}${labelAt(item.id, zoom) ? 'L' : ''}`).join('');
  }

  function syncMap(force = true): void {
    const map = getMap();
    const source = map?.getSource(SOURCE) as GeoJSONSource | undefined;
    if (!map || !source) return;
    const zoom = map.getZoom();
    const next = featureSignature(zoom);
    if (!force && next === signature) return;
    signature = next;
    const data = features.flatMap((feature) => {
      const id = String(feature.properties?.category || '');
      const symbol = symbolById(id);
      if (!symbol || visible[id] === false || !shownAt(id, zoom)) return [];
      return [{
        ...feature,
        properties: {
          ...feature.properties,
          symbol: id,
          priority: symbol.priority,
          label: labelAt(id, zoom) ? String(feature.properties?.name || '') : '',
        },
      }];
    });
    source.setData({ type: 'FeatureCollection', features: data });
  }

  function setAll(on: boolean): void {
    if (!on) {
      if (!suspended) suspended = { ...visible };
      for (const key of Object.keys(visible)) visible[key] = false;
    } else if (suspended) {
      Object.assign(visible, suspended);
      suspended = null;
    } else {
      for (const key of Object.keys(visible)) visible[key] = true;
    }
    paintToggles();
    paintList();
    syncMap(true);
    syncBasemap();
  }

  function onStyleLoad(): void {
    const map = getMap();
    if (!map) return;
    rememberBasemap(map);
    void installSymbols(map).then(() => {
      if (!map.getSource(SOURCE)) map.addSource(SOURCE, { type: 'geojson', data: EMPTY });
      if (!map.getLayer('hb-svc-symbol')) {
        map.addLayer({
          id: 'hb-svc-symbol',
          type: 'symbol',
          source: SOURCE,
          minzoom: 8,
          layout: {
            'icon-image': ['get', 'symbol'],
            'icon-size': ['interpolate', ['linear'], ['zoom'], 8, 0.62, 13, 0.78, 16, 0.9],
            'icon-allow-overlap': false,
            'icon-padding': 2,
            'symbol-sort-key': ['coalesce', ['get', 'priority'], 100],
            'text-field': ['get', 'label'],
            'text-font': ['DIN Pro Medium', 'Arial Unicode MS Regular'],
            'text-size': 11,
            'text-offset': [0, 1.15],
            'text-anchor': 'top',
            'text-optional': true,
            'text-allow-overlap': false,
          },
          paint: { 'text-color': '#252B2A', 'text-halo-color': '#F3F0E5', 'text-halo-width': 1.3 },
        });
      }
      if (!zoomBound) {
        zoomBound = true;
        map.on('zoom', () => {
          const next = featureSignature(map.getZoom());
          if (next !== signature) syncMap(false);
        });
      }
      syncMap(true);
      syncBasemap();
    }).catch((error: unknown) => report(error instanceof Error ? error.message : String(error)));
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
    const hit = clicked.find((feature) => feature.layer?.id === 'hb-svc-symbol');
    if (!hit?.properties) return false;
    paintInspector(hit.properties as ServiceProperties);
    return true;
  }

  return { onStyleLoad, handleMapClick, syncBasemap, setAll };
}

function serviceLabel(id: string | undefined): string {
  return SERVICE_CATEGORIES.find((item) => item.id === id)?.label || 'Place';
}

function resolveLayer(map: MapboxMap, id: string): string {
  if (map.getLayer(id)) return id;
  if (map.getLayer(`basemap/${id}`)) return `basemap/${id}`;
  return '';
}

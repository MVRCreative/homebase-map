// Homebase design system → Mapbox GL style.
//
// applyHomebase(base, { tokens, provider, zoom, mode }) takes an unmodified Mapbox Outdoors v12
// style (vendor/) and returns the Homebase Topographic style. Nothing here hard-codes a place:
// all geography comes from sources, and all colors and fonts come from design/tokens.json.
//
// mode: 'config'  → toggles and grid spacing are style `schema` options (Mapbox GL JS v3+).
//       'static'  → every ["config", …] is replaced by its default (MapLibre / older SDKs).

const clone = (o) => JSON.parse(JSON.stringify(o));

export const SCHEMA = {
  showHillshade:          { default: true,  type: 'boolean', metadata: { group: 'Topography', label: 'Hillshade' } },
  showContours:           { default: true,  type: 'boolean', metadata: { group: 'Topography', label: 'Contours and elevation labels' } },
  showElevationPoints:    { default: true,  type: 'boolean', metadata: { group: 'Topography', label: 'Elevation points' } },
  showCountyLines:        { default: true,  type: 'boolean', metadata: { group: 'Boundaries', label: 'County boundaries' } },
  showCountyLabels:       { default: true,  type: 'boolean', metadata: { group: 'Boundaries', label: 'County labels' } },
  showMunicipalLines:     { default: true,  type: 'boolean', metadata: { group: 'Boundaries', label: 'Municipal and township boundaries' } },
  showTownshipLabels:     { default: false, type: 'boolean', metadata: { group: 'Boundaries', label: 'Township labels (Census)' } },
  showEssentialServices:  { default: true,  type: 'boolean', metadata: { group: 'Essential services', label: 'Basemap essential-service POIs' } },
  showGridImperial:       { default: false, type: 'boolean', metadata: { group: 'Coordinate grids', label: 'Imperial mile grid (UTM)' } },
  gridImperialSpacing:    { default: 0, type: 'number', values: [0, 0.25, 0.5, 1, 5, 10, 25, 50],
                            metadata: { group: 'Coordinate grids', label: 'Mile grid spacing (0 = automatic by zoom)' } },
  showGridUSNG:           { default: false, type: 'boolean', metadata: { group: 'Coordinate grids', label: 'USNG / MGRS grid' } },
  gridUSNGSpacing:        { default: 0, type: 'number', values: [0, 1000, 10000, 100000],
                            metadata: { group: 'Coordinate grids', label: 'USNG spacing in metres (0 = automatic)' } },
  gridUSNGLabelFormat:    { default: 'usng', type: 'string', values: ['usng', 'mgrs'],
                            metadata: { group: 'Coordinate grids', label: '100 km square label format' } },
  showGridLatLon:         { default: false, type: 'boolean', metadata: { group: 'Coordinate grids', label: 'Latitude / longitude graticule' } },
  gridLatLonSpacing:      { default: 0, type: 'number', values: [0, 1, 2.5, 7.5, 15, 30, 60, 300, 600],
                            metadata: { group: 'Coordinate grids', label: 'Graticule spacing in arc-minutes (0 = automatic)' } },
};

// Automatic spacing by zoom: [zoom, spacing] pairs; the first entry applies below the second zoom.
const AUTO = {
  imperial: [[0, 50], [6, 25], [7, 10], [8, 5], [10, 1], [12, 0.5], [13, 0.25]],
  usng:     [[0, 100000], [8, 10000], [11, 1000]],
  latlon:   [[0, 600], [3, 300], [4, 60], [6, 30], [7, 15], [8, 7.5], [10, 2.5], [12, 1]],
};
// Major line interval for each spacing.
const MAJOR = {
  imperial: [[0.25, 1], [0.5, 5], [1, 5], [5, 25], [10, 50], [25, 100], [50, 100]],
  usng:     [[1000, 10000], [10000, 100000], [100000, 100000]],
  latlon:   [[1, 5], [2.5, 7.5], [7.5, 30], [15, 60], [30, 60], [60, 300], [300, 600], [600, 600]],
};

export function applyHomebase(base, { tokens: T, provider, zoom: zoomCfg, mode = 'config' }) {
  const style = clone(base);
  const C = T.color, F = T.font, R = C.road;
  const cfg = (k) => ['config', k];
  const visibleIf = (k) => ['case', cfg(k), 'visible', 'none'];
  const byId = new Map(style.layers.map((l) => [l.id, l]));
  const L = (id) => { const l = byId.get(id); if (!l) throw new Error(`base layer missing: ${id}`); return l; };
  const has = (id) => byId.has(id);
  const paint = (ids, prop, value) => { for (const id of [].concat(ids)) if (has(id)) (L(id).paint ||= {})[prop] = value; };
  const layout = (ids, prop, value) => { for (const id of [].concat(ids)) if (has(id)) (L(id).layout ||= {})[prop] = value; };
  const andFilter = (id, extra) => { const l = L(id); l.filter = l.filter ? ['all', l.filter, extra] : extra; };
  const index = (id) => style.layers.findIndex((l) => l.id === id);
  const insertAbove = (refId, ...layers) => { style.layers.splice(index(refId) + 1, 0, ...layers); layers.forEach((l) => byId.set(l.id, l)); };
  const insertBelow = (refId, ...layers) => { style.layers.splice(index(refId), 0, ...layers); layers.forEach((l) => byId.set(l.id, l)); };
  const group = (name) => ({ 'mapbox:group': name, 'homebase:added': true });

  // ---------- Root ----------
  style.name = provider.styleName || 'Homebase Topographic';
  style.projection = { name: 'mercator' };
  style.center = provider.center || [-84.5, 44.3];
  style.zoom = provider.zoom ?? 6;
  style.pitch = 0;
  style.bearing = 0;
  delete style.fog;            // no atmosphere/perspective styling; print-oriented 2D map
  delete style.terrain;
  style.sprite = provider.sprite;
  style.glyphs = provider.glyphs;
  style.metadata = { ...(style.metadata || {}), 'homebase:version': provider.version, 'homebase:generated': 'scripts/build.mjs — do not edit in Studio' };
  if (mode === 'config') style.schema = SCHEMA;

  // ---------- Sources (ids are abstract; URLs come from the provider file) ----------
  for (const [id, def] of Object.entries(provider.sources)) style.sources[id] = def;

  // ---------- Land, water, buildings ----------
  paint('land', 'background-color', C.land);
  paint('land-structure-polygon', 'fill-color', C.land);
  paint('landcover', 'fill-color', ['match', ['get', 'class'], 'wood', C.forest, 'scrub', C.scrub, 'crop', C.crop, 'grass', C.grassland, 'snow', '#F7F7F3', C.grassland]);
  paint('landcover', 'fill-opacity', ['interpolate', ['linear'], ['zoom'], 6, 1, 11, 0.7, 13, 0]);
  paint('landuse', 'fill-color', ['match', ['get', 'class'], 'wood', C.forest, 'scrub', C.scrub, 'agriculture', C.crop, 'park', C.park, 'grass', C.grassland,
    'airport', '#E4E1D9', 'cemetery', '#DCE2CE', 'glacier', '#F7F7F3', 'hospital', '#E9DDD6', 'pitch', C.scrub, 'sand', '#ECE6D0', 'rock', '#E2DFD6',
    'school', '#E8E2D4', 'commercial_area', '#E4E0D7', 'residential', C.urban, ['facility', 'industrial'], C.urban, '#E7E4D8']);
  paint('national-park', 'fill-color', C.park);
  paint('national-park', 'fill-opacity', ['interpolate', ['linear'], ['zoom'], 5, 0, 6, 0.55, 12, 0.35]);
  paint('national-park_tint-band', 'line-color', C.parkEdge);
  paint(['wetland', 'wetland-pattern'], 'fill-color', C.wetland);
  paint('wetland', 'fill-opacity', ['interpolate', ['linear'], ['zoom'], 5, 0.5, 10, 0.7, 14, 0.6]);
  paint('wetland-pattern', 'fill-opacity', ['interpolate', ['linear'], ['zoom'], 10, 0, 11, 0.6]);
  paint('water', 'fill-color', C.water);
  paint('water-depth', 'fill-color', ['interpolate', ['linear'], ['zoom'], 6,
    ['interpolate', ['linear'], ['get', 'min_depth'], 0, 'rgba(180,206,216,0)', 200, 'rgba(150,186,200,0.35)', 7000, 'rgba(130,170,188,0.45)'], 8, 'rgba(180,206,216,0)']);
  paint('waterway', 'line-color', C.waterLine);
  paint('waterway', 'line-width', ['interpolate', ['exponential', 1.3], ['zoom'],
    8, ['match', ['get', 'class'], ['canal', 'river'], 0.6, 0], 10, ['match', ['get', 'class'], ['canal', 'river'], 1, 0.4],
    14, ['match', ['get', 'class'], ['canal', 'river'], 2.5, 1], 20, ['match', ['get', 'class'], ['canal', 'river'], 8, 3]]);
  // Decorative drop-shadows are hidden, not deleted.
  layout(['water-shadow', 'waterway-shadow'], 'visibility', 'none');
  paint('building', 'fill-color', C.building);
  paint('building', 'fill-outline-color', C.buildingLine);
  paint('building-underground', 'fill-color', C.urban);

  // ---------- Topography ----------
  // Raster-DEM hillshade replaces Outdoors' vector hillshade bands (kept in the style, hidden).
  layout('hillshade', 'visibility', 'none');
  insertAbove('hillshade', {
    id: 'hb-hillshade', type: 'hillshade', source: 'hb-dem', metadata: group('Terrain, land'),
    layout: { visibility: visibleIf('showHillshade') },
    paint: {
      // Strong enough to read Michigan's low relief and the Rockies, then eased back
      // where roads and labels take over.
      'hillshade-exaggeration': ['interpolate', ['linear'], ['zoom'], 0, 0.48, 6, 0.42, 11, 0.32, 15, 0.22],
      'hillshade-shadow-color': C.hillshadeShadow,
      'hillshade-highlight-color': C.hillshadeHighlight,
      'hillshade-accent-color': C.hillshadeAccent,
      'hillshade-illumination-anchor': 'map',
      'hillshade-illumination-direction': 315,
    },
  });
  // Contours: terrain-v2 `index` marks every 5th (5) and 10th (10) contour; others are intermediate.
  const isIndex = ['match', ['get', 'index'], [5, 10], true, false];
  L('contour-line').filter = ['all', ['!=', ['get', 'index'], -1], ['!', isIndex]];
  layout('contour-line', 'visibility', visibleIf('showContours'));
  paint('contour-line', 'line-color', C.contour);
  paint('contour-line', 'line-opacity', ['interpolate', ['linear'], ['zoom'], 13, 0.45, 15, 0.62]);
  paint('contour-line', 'line-width', ['interpolate', ['linear'], ['zoom'], 13, 0.4, 16, 0.7]);
  insertAbove('contour-line', {
    id: 'hb-contour-index', type: 'line', source: L('contour-line').source, 'source-layer': 'contour', metadata: group('Terrain, land'),
    // Regional view (z10–11) shows only 10th contours; local views show every index contour.
    filter: ['step', ['zoom'], ['==', ['get', 'index'], 10], 11.5, isIndex],
    layout: { visibility: visibleIf('showContours'), 'line-join': 'round' },
    paint: { 'line-color': C.contourIndex,
      'line-opacity': ['interpolate', ['linear'], ['zoom'], 10, 0.7, 13, 0.85, 16, 0.95],
      'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.9, 13, 1.25, 16, 1.8] },
  });
  // Elevation labels in feet, converted from the source's metres (no interval is invented:
  // each label is the converted elevation of a contour that exists in terrain-v2).
  const feet = ['round', ['*', ['to-number', ['get', 'ele']], T.units.metersToFeet]];
  layout('contour-label', 'text-field', ['concat', ['number-format', feet, { locale: 'en-US' }], ' ft']);
  layout('contour-label', 'visibility', visibleIf('showContours'));
  L('contour-label').filter = ['step', ['zoom'], ['==', ['get', 'index'], 10], 14, isIndex];
  layout('contour-label', 'text-font', F.regular);
  layout('contour-label', 'text-size', ['interpolate', ['linear'], ['zoom'], 11, T.size.contour, 16, T.size.contour + 2]);
  layout('contour-label', 'symbol-spacing', 360);
  paint('contour-label', 'text-color', C.contourText);
  paint('contour-label', 'text-halo-color', C.halo);
  paint('contour-label', 'text-halo-width', 1.5);
  paint('contour-label', 'text-halo-blur', 0);
  // Elevation points (peaks, etc.) from natural_label: append height in feet where the data has it.
  if (has('natural-point-label')) {
    const nl = L('natural-point-label');
    const nameExpr = nl.layout['text-field'];
    // The layer stays visible either way: it also labels peaks, ranges and other
    // geographic features. The toggle only adds the height.
    layout('natural-point-label', 'text-field', ['case', ['all', cfg('showElevationPoints'), ['has', 'elevation_ft']],
      ['format', nameExpr, {}, '\n', {}, ['concat', ['number-format', ['get', 'elevation_ft'], { locale: 'en-US' }], ' ft'], { 'font-scale': 0.85 }],
      nameExpr]);
  }

  // ---------- Roads ----------
  const shield = ['coalesce', ['get', 'shield'], ''];
  const shieldBeta = ['coalesce', ['get', 'shield_beta'], ''];
  const unpaved = ['any', ['==', ['get', 'surface'], 'unpaved'], ['==', ['get', 'class'], 'track']];
  const route = ['case',
    ['match', shield, ['us-interstate', 'us-interstate-duplex', 'us-interstate-truck'], true, false], R.interstate,
    ['match', shield, ['us-highway', 'us-highway-duplex', 'us-highway-alternate', 'us-highway-bypass', 'us-highway-truck'], true, false], R.usHighway,
    ['in', 'us-state', shieldBeta], R.stateHighway,
    ['any', ['in', 'business', shield], ['in', 'business', shieldBeta]], R.primary,
    ['match', ['get', 'class'], ['motorway', 'motorway_link'], R.interstate, ['trunk', 'trunk_link'], R.usHighway, ['primary', 'primary_link'], R.primary, R.secondary]];
  const minor = (lowTint, from, to) => ['interpolate', ['linear'], ['zoom'], from, ['case', unpaved, R.unpaved, lowTint], to, ['case', unpaved, R.unpaved, R.secondary]];
  const majorIds = ['road-motorway-trunk', 'road-primary', 'road-major-link', 'bridge-motorway-trunk', 'bridge-motorway-trunk-2', 'bridge-primary',
    'bridge-major-link', 'bridge-major-link-2', 'tunnel-motorway-trunk', 'tunnel-primary', 'tunnel-major-link'];
  const secIds = ['road-secondary-tertiary', 'bridge-secondary-tertiary', 'tunnel-secondary-tertiary'];
  const streetIds = ['road-street', 'road-street-low', 'road-minor', 'road-minor-link', 'road-construction', 'bridge-street', 'bridge-street-low', 'bridge-minor',
    'bridge-minor-link', 'bridge-construction', 'tunnel-street', 'tunnel-street-low', 'tunnel-minor', 'tunnel-minor-link', 'tunnel-construction'];
  const caseIds = style.layers.filter((l) => /^(road|bridge|tunnel)-.*-case$/.test(l.id) && !/pedestrian/.test(l.id)).map((l) => l.id);
  paint(majorIds, 'line-color', route);
  paint(secIds, 'line-color', minor(R.lowZoomMinor, 9, 12));
  paint(streetIds.filter((i) => !/construction/.test(i)), 'line-color', minor(R.lowZoomStreet, 11, 14));
  paint(caseIds, 'line-color', ['case', unpaved, 'rgba(0,0,0,0)',
    ['match', ['get', 'class'], ['motorway', 'trunk', 'motorway_link', 'trunk_link'], R.caseMajor, ['primary', 'primary_link'], R.casePrimary, R.caseMinor]]);
  paint(['tunnel-motorway-trunk', 'tunnel-primary', 'tunnel-major-link', 'tunnel-secondary-tertiary'], 'line-opacity', 0.55);
  // Linear stops, not an exponential run from 0 px to a street-scale width. The Outdoors
  // exponential keeps secondary and local roads under a pixel until nearly zoom 18.
  const w = (stops) => ['interpolate', ['linear'], ['zoom'], ...stops];
  // `zoom` is only legal as the input of a top-level interpolate, so the class choice sits inside each stop.
  const highwayW = w([4, ['match', ['get', 'class'], ['motorway', 'motorway_link'], 1.15, 0.75],
    6, ['match', ['get', 'class'], ['motorway', 'motorway_link'], 1.9, 1.25],
    8, ['match', ['get', 'class'], ['motorway', 'motorway_link'], 2.7, 1.9],
    10, ['match', ['get', 'class'], ['motorway', 'motorway_link'], 3.7, 2.7],
    12, ['match', ['get', 'class'], ['motorway', 'motorway_link'], 5.1, 3.8],
    14, ['match', ['get', 'class'], ['motorway', 'motorway_link'], 7.4, 5.4],
    16, ['match', ['get', 'class'], ['motorway', 'motorway_link'], 11, 8],
    18, ['match', ['get', 'class'], ['motorway', 'motorway_link'], 18, 14]]);
  const primaryW = w([6, 0.85, 8, 1.35, 10, 2, 12, 3, 14, 4.4, 16, 6.6, 18, 11]);
  const linkW = w([12, 1.3, 14, 2.4, 16, 4, 18, 8]);
  const arterialW = w([9, 0.7, 11, 1.15, 13, 1.9, 15, 3.1, 18, 7]);
  const streetW = w([13, 0.45, 14, 0.95, 16, 1.9, 18, 4.2]);
  const serviceW = w([14, 0.45, 16, 1.15, 18, 2.8]);
  const withCase = (ids, width) => {
    for (const id of ids) {
      if (!has(id)) continue;
      paint(id, 'line-width', width);
      if (has(`${id}-case`)) paint(`${id}-case`, 'line-gap-width', width);
    }
  };
  withCase(['road-motorway-trunk', 'bridge-motorway-trunk', 'bridge-motorway-trunk-2', 'tunnel-motorway-trunk'], highwayW);
  withCase(['road-primary', 'bridge-primary', 'tunnel-primary'], primaryW);
  withCase(['road-major-link', 'bridge-major-link', 'bridge-major-link-2', 'tunnel-major-link'], linkW);
  withCase(['road-secondary-tertiary', 'bridge-secondary-tertiary', 'tunnel-secondary-tertiary'], arterialW);
  withCase(['road-street', 'road-street-low', 'bridge-street', 'bridge-street-low', 'tunnel-street', 'tunnel-street-low'], streetW);
  withCase(['road-minor', 'road-minor-link', 'bridge-minor', 'bridge-minor-link', 'tunnel-minor', 'tunnel-minor-link'], serviceW);
  paint(caseIds, 'line-width', w([6, 0.4, 10, 0.65, 14, 1, 18, 1.4]));
  // Residential streets stay off through regional scales. street-low would otherwise appear at z11.
  for (const id of ['road-street-low', 'road-street-low-case', 'bridge-street-low', 'tunnel-street-low']) if (has(id)) L(id).minzoom = 13;
  paint(['road-street-low', 'bridge-street-low', 'tunnel-street-low', 'road-street-low-case'], 'line-opacity', ['step', ['zoom'], 0, 14, 1]);
  if (has('road-primary-case')) L('road-primary-case').minzoom = 6;
  if (has('road-secondary-tertiary-case')) L('road-secondary-tertiary-case').minzoom = 9;
  // Unpaved roads get a dedicated dashed layer; the solid surface layers skip them from z12.
  // (A data-driven line-dasharray is spec-valid but crashes some GL JS builds, so it is avoided.)
  const notUnpavedHighZoom = ['step', ['zoom'], true, 12, ['!', unpaved]];
  for (const id of ['road-secondary-tertiary', 'road-street', 'road-street-low', 'road-minor']) andFilter(id, notUnpavedHighZoom);
  insertAbove('road-minor', {
    id: 'hb-road-unpaved', type: 'line', source: L('road-minor').source, 'source-layer': 'road', metadata: group('Road network, surface'),
    filter: ['all', unpaved, ['match', ['get', 'class'], ['track', 'secondary', 'tertiary', 'street', 'street_limited', 'service'], true, false],
      ['match', ['get', 'structure'], ['none', 'ford'], true, false], ['==', ['geometry-type'], 'LineString']],
    layout: { 'line-join': 'round' },
    paint: { 'line-color': R.unpaved, 'line-dasharray': ['literal', [3, 1.5]],
      'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 12, 0.8, 14, 1.5, 16, 2.5, 18, 5, 22, 40] },
  });
  // Rail, trails, ferries
  paint(['road-rail', 'bridge-rail', 'road-rail-tracks', 'bridge-rail-tracks'], 'line-color', C.rail);
  paint(['road-rail', 'bridge-rail'], 'line-width', ['interpolate', ['exponential', 1.5], ['zoom'], 11, 0.6, 13, 0.8, 20, 2]);
  paint(['road-rail-tracks', 'bridge-rail-tracks'], 'line-width', ['interpolate', ['exponential', 1.5], ['zoom'], 13, 3.5, 20, 8]);
  paint(['road-rail-tracks', 'bridge-rail-tracks'], 'line-dasharray', ['literal', [0.12, 8]]);
  paint(['road-path-trail', 'bridge-path-trail', 'tunnel-path-trail'], 'line-color', C.trail);
  paint(['road-path-trail', 'bridge-path-trail', 'tunnel-path-trail'], 'line-width', w([12, 0.7, 14, 1.05, 16, 1.6, 18, 2.4]));
  paint(['road-path', 'road-path-cycleway-piste', 'road-pedestrian', 'road-steps', 'bridge-path', 'bridge-path-cycleway-piste', 'bridge-pedestrian', 'bridge-steps',
    'tunnel-path', 'tunnel-path-cycleway-piste', 'tunnel-pedestrian', 'tunnel-steps'], 'line-color', C.path);
  paint(['road-path', 'road-path-cycleway-piste', 'bridge-path', 'bridge-path-cycleway-piste', 'tunnel-path', 'tunnel-path-cycleway-piste'], 'line-width', w([14, 0.55, 16, 0.95, 18, 1.7]));
  paint(['road-path-bg', 'bridge-path-bg', 'road-steps-bg', 'bridge-steps-bg'], 'line-color', C.pathBg);
  paint(['ferry', 'ferry-auto'], 'line-color', C.ferry);
  layout(['golf-hole-line', 'golf-hole-label', 'building-entrance'], 'visibility', 'none');
  // Road labels
  const majorClass = ['motorway', 'trunk', 'primary'];
  const namedClass = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary'];
  paint('road-label', 'text-color', ['match', ['get', 'class'], majorClass, C.text1, C.text2]);
  paint('road-label', 'text-halo-color', C.halo);
  paint('road-label', 'text-halo-width', 1.5);
  paint('road-label', 'text-halo-blur', 0);
  // Highway and arterial names from the layer's own minzoom (10). Residential names wait until street scale.
  paint('road-label', 'text-opacity', ['step', ['zoom'],
    ['match', ['get', 'class'], namedClass, 1, 0],
    14, 1]);
  layout('road-label', 'text-font', ['match', ['get', 'class'], [...majorClass, 'secondary', 'tertiary'], ['literal', F.medium], ['literal', F.regular]]);
  layout('road-label', 'symbol-spacing', 320);
  layout('road-label', 'text-size', ['interpolate', ['linear'], ['zoom'],
    10, ['match', ['get', 'class'], namedClass, T.size.highway, T.size.localRoad - 1],
    14, ['match', ['get', 'class'], namedClass, T.size.highway + 1, T.size.localRoad],
    18, ['match', ['get', 'class'], namedClass, T.size.highway + 3, T.size.localRoad + 2]]);
  layout('road-number-shield', 'text-font', F.bold);
  layout('road-number-shield', 'text-size', 10);
  L('road-number-shield').minzoom = 5;
  paint(['path-pedestrian-label', 'ferry-aerialway-label'], 'text-color', C.text2);
  paint(['path-pedestrian-label', 'ferry-aerialway-label'], 'text-halo-color', C.halo);
  paint(['path-pedestrian-label', 'ferry-aerialway-label'], 'text-halo-width', 1.4);
  paint(['path-pedestrian-label', 'ferry-aerialway-label'], 'text-halo-blur', 0);

  // ---------- Administrative boundaries (basemap: international, state) ----------
  paint(['admin-0-boundary', 'admin-0-boundary-disputed'], 'line-color', C.adminStrong);
  paint('admin-0-boundary', 'line-width', ['interpolate', ['linear'], ['zoom'], 3, 1.1, 8, 2, 14, 3]);
  paint('admin-0-boundary', 'line-dasharray', ['literal', [8, 2, 1.5, 2]]);
  paint(['admin-0-boundary-bg', 'admin-1-boundary-bg'], 'line-color', C.adminHalo);
  paint('admin-1-boundary', 'line-color', C.adminStrong);
  paint('admin-1-boundary', 'line-width', ['interpolate', ['linear'], ['zoom'], 3, 0.8, 7, 1.5, 12, 2.1]);
  paint('admin-1-boundary', 'line-dasharray', ['literal', [7, 2.5]]);
  // County and municipal boundaries: dedicated layers on the Census boundaries tileset.
  insertBelow('admin-1-boundary-bg',
    { id: 'hb-municipal-line', type: 'line', source: 'hb-boundaries', 'source-layer': 'municipal_lines', metadata: group('Administrative boundaries, admin'),
      layout: { visibility: visibleIf('showMunicipalLines'), 'line-join': 'round' },
      paint: { 'line-color': C.admin, 'line-dasharray': ['literal', [0.6, 1.6]],
        'line-width': ['interpolate', ['linear'], ['zoom'], 11, 0.55, 14, 0.9],
        'line-opacity': ['interpolate', ['linear'], ['zoom'], 10, 0.65, 14, 0.85] } },
    { id: 'hb-county-line', type: 'line', source: 'hb-boundaries', 'source-layer': 'county_lines', metadata: group('Administrative boundaries, admin'),
      layout: { visibility: visibleIf('showCountyLines'), 'line-join': 'round' },
      paint: { 'line-color': C.admin, 'line-dasharray': ['literal', [2.2, 1.6]],
        'line-width': ['interpolate', ['linear'], ['zoom'], 6, 0.55, 10, 0.85, 14, 1.15],
        'line-opacity': ['interpolate', ['linear'], ['zoom'], 6, 0, 6.6, 0.8, 12, 0.9] } });

  // ---------- Place & natural labels ----------
  const sr = ['coalesce', ['get', 'symbolrank'], 16];
  paint(['continent-label', 'country-label'], 'text-color', C.text1);
  layout('country-label', 'text-font', F.medium);
  paint('state-label', 'text-color', C.stateText);
  paint('state-label', 'text-opacity', ['interpolate', ['linear'], ['zoom'], 3, 0.92, 7, 0.82, 8.6, 0]);
  layout('state-label', 'text-font', F.bold);
  layout('state-label', 'text-transform', 'uppercase');
  layout('state-label', 'text-size', ['interpolate', ['linear'], ['zoom'], 3, 11, 5, 15, 7, 19, 8.5, T.size.state]);
  layout('state-label', 'text-letter-spacing', 0.14);
  // Outdoors drops city labels at z15 and towns at z13. Keep them through street scale.
  L('settlement-major-label').maxzoom = 22;
  L('settlement-minor-label').maxzoom = 18;
  L('settlement-subdivision-label').maxzoom = 17;
  layout('settlement-major-label', 'text-font', ['step', sr, ['literal', F.bold], 8, ['literal', F.medium]]);
  layout('settlement-major-label', 'text-size', ['interpolate', ['linear'], ['zoom'],
    4, ['step', sr, 13, 8, 11], 8, ['step', sr, T.size.majorCity, 8, T.size.city, 11, T.size.town],
    12, ['step', sr, 20, 8, 16, 11, 14], 16, ['step', sr, 22, 8, 18, 11, 16]]);
  layout('settlement-minor-label', 'text-font', ['step', sr, ['literal', F.medium], 13, ['literal', F.regular]]);
  layout('settlement-minor-label', 'text-size', ['interpolate', ['linear'], ['zoom'],
    6, ['step', sr, T.size.town, 11, T.size.village, 13, 10], 10, ['step', sr, 13, 11, T.size.town, 13, T.size.village],
    14, ['step', sr, 16, 11, 14, 13, 13]]);
  paint('settlement-major-label', 'text-color', C.text1);
  paint('settlement-minor-label', 'text-color', ['step', sr, C.text1, 13, C.text2]);
  paint('settlement-subdivision-label', 'text-color', C.text2);
  const secondaryLabels = ['airport-label', 'transit-label', 'natural-point-label', 'natural-line-label', 'block-number-label', 'building-number-label'];
  paint(secondaryLabels, 'text-color', C.text2);
  paint(['continent-label', 'country-label', 'state-label', 'settlement-major-label', 'settlement-minor-label', 'settlement-subdivision-label', ...secondaryLabels], 'text-halo-color', C.halo);
  paint(['state-label', 'settlement-major-label', 'settlement-minor-label', 'settlement-subdivision-label', 'airport-label', 'natural-point-label', 'natural-line-label', 'country-label'], 'text-halo-width', 1.5);
  paint(['continent-label', 'country-label', 'state-label', 'settlement-major-label', 'settlement-minor-label', 'settlement-subdivision-label', 'natural-point-label', 'natural-line-label'], 'text-halo-blur', 0);
  paint(['water-point-label', 'water-line-label', 'waterway-label'], 'text-color', C.waterText);
  paint(['water-point-label', 'water-line-label', 'waterway-label'], 'text-halo-color', C.waterHalo);
  paint(['water-point-label', 'water-line-label', 'waterway-label'], 'text-halo-width', 1.5);
  paint(['water-point-label', 'water-line-label', 'waterway-label'], 'text-halo-blur', 0);
  layout(['water-point-label', 'water-line-label', 'waterway-label'], 'text-font', F.italic);
  layout('water-point-label', 'text-size', ['interpolate', ['linear'], ['zoom'], 3, 12, 6, 14, 10, 15, 14, 17]);
  layout('water-line-label', 'text-size', ['interpolate', ['linear'], ['zoom'], 4, 11, 8, 13, 12, 15]);
  layout('waterway-label', 'text-size', ['interpolate', ['linear'], ['zoom'], 13, T.size.water, 18, T.size.water + 2]);
  layout('natural-line-label', 'text-font', F.italic);
  layout('natural-point-label', 'text-font', F.medium);
  layout('natural-line-label', 'text-size', ['interpolate', ['linear'], ['zoom'], 5, 11, 10, 13, 14, 15]);
  // County and township labels (Census), below settlement labels in collision priority.
  insertBelow('settlement-subdivision-label',
    { id: 'hb-township-label', type: 'symbol', source: 'hb-boundaries', 'source-layer': 'township_labels', metadata: group('Place labels, place-labels'),
      layout: { visibility: visibleIf('showTownshipLabels'), 'text-field': ['get', 'name'], 'text-font': F.regular,
        'text-size': ['interpolate', ['linear'], ['zoom'], 11, 10, 14, 12], 'text-transform': 'uppercase', 'text-letter-spacing': 0.08, 'text-max-width': 8, 'text-padding': 8 },
      paint: { 'text-color': C.text2, 'text-opacity': 0.8, 'text-halo-color': C.halo, 'text-halo-width': 1.2 } },
    { id: 'hb-county-label', type: 'symbol', source: 'hb-boundaries', 'source-layer': 'county_labels', metadata: group('Place labels, place-labels'),
      filter: ['step', ['zoom'], ['>', ['get', 'area_km2'], 1500], 8, true],
      layout: { visibility: visibleIf('showCountyLabels'), 'text-field': ['concat', ['get', 'name'], ' County'], 'text-font': F.medium,
        'text-size': ['interpolate', ['linear'], ['zoom'], 7, T.size.county - 2, 9, T.size.county, 11, T.size.county + 1],
        'text-transform': 'uppercase', 'text-letter-spacing': 0.15, 'text-max-width': 7, 'text-padding': 10,
        'symbol-sort-key': ['-', ['get', 'area_km2']] },
      paint: { 'text-color': C.text2, 'text-opacity': 0.9, 'text-halo-color': C.halo, 'text-halo-width': 1.6, 'text-halo-blur': 0 } });

  // ---------- Points of interest: essential services only ----------
  // Airports use airport-label (icon + name). poi-label keeps the other essential services.
  // The Outdoors filter hides low filterrank until z16+, and its icon-opacity hides the
  // most important sizeranks, so both are replaced.
  const emergencyMaki = ['hospital', 'police', 'fire-station', 'shelter'];
  L('poi-label').minzoom = 12;
  L('poi-label').filter = ['any',
    ['match', ['get', 'maki'], emergencyMaki, true, false],
    ['all', ['>=', ['zoom'], 13], ['match', ['get', 'maki'], ['doctor', 'pharmacy', 'fuel', 'charging-station', 'drinking-water', 'water', 'campsite', 'grocery', 'town-hall'], true, false]],
    ['all', ['>=', ['zoom'], 14], ['any',
      ['match', ['get', 'maki'], ['park', 'picnic-site', 'toilet', 'information'], true, false],
      ['match', ['get', 'type'], ['Trailhead', 'Trail Head', 'Ranger Station'], true, false]]]];
  const emergency = ['match', ['get', 'maki'], emergencyMaki, true, false];
  layout('poi-label', 'visibility', visibleIf('showEssentialServices'));
  layout('poi-label', 'icon-size', ['interpolate', ['linear'], ['zoom'], 12, 0.9, 16, 1.05]);
  layout('poi-label', 'text-optional', true);
  layout('poi-label', 'text-font', ['case', emergency, ['literal', F.bold], ['literal', F.medium]]);
  layout('poi-label', 'text-size', ['interpolate', ['linear'], ['zoom'], 12, 11, 16, 12, 18, 13]);
  paint('poi-label', 'icon-opacity', 1);
  paint('poi-label', 'text-color', ['case', emergency, C.emergency, C.text2]);
  paint('poi-label', 'text-halo-color', C.halo);
  paint('poi-label', 'text-halo-width', 1.5);
  paint('poi-label', 'text-halo-blur', 0);
  if (has('airport-label')) {
    layout('airport-label', 'visibility', visibleIf('showEssentialServices'));
    layout('airport-label', 'text-font', F.medium);
    layout('airport-label', 'icon-size', 1);
    paint('airport-label', 'text-color', C.text1);
    paint('airport-label', 'icon-opacity', 1);
    paint('airport-label', 'text-halo-color', C.halo);
    paint('airport-label', 'text-halo-width', 1.5);
    paint('airport-label', 'text-halo-blur', 0);
  }

  // ---------- Coordinate grids ----------
  // Spacing filters use an exact modulo on each line's coordinate value, because the interval
  // sets are not nested (e.g. 25 mi is not a multiple of 10 mi; 2.5′ is not a multiple of 1′).
  const stepFilter = (kind, cfgKey, pred) => {
    const auto = AUTO[kind];
    const s = (a) => ['case', ['==', cfg(cfgKey), 0], a, cfg(cfgKey)];
    // `match` only allows integer labels, but mile and arc-minute spacings include 0.25, 0.5, 2.5 and 7.5.
    const major = (spacing) => {
      const pairs = MAJOR[kind];
      const expr = ['case'];
      for (const [input, output] of pairs) expr.push(['==', spacing, input], output);
      expr.push(pairs[pairs.length - 1][1]);
      return expr;
    };
    const out = ['step', ['zoom'], pred(s(auto[0][1]), major(s(auto[0][1])))];
    for (const [z, a] of auto.slice(1)) out.push(z, pred(s(a), major(s(a))));
    return out;
  };
  const mult = (valueProp, n) => ['==', ['%', ['abs', ['get', valueProp]], n], 0];
  const gridLine = (id, kind, layer, valueProp, cfgShow, cfgSpacing, color, isMajor, extraFilter) => ({
    id, type: 'line', source: 'hb-grid', 'source-layer': layer, metadata: group('Coordinate grids'),
    filter: ['all', extraFilter || true, stepFilter(kind, cfgSpacing, (s, m) => isMajor ? mult(valueProp, m) : ['all', mult(valueProp, s), ['!', mult(valueProp, m)]])],
    layout: { visibility: visibleIf(cfgShow), 'line-join': 'round' },
    paint: { 'line-color': color, 'line-opacity': isMajor ? 0.62 : 0.32,
      'line-width': isMajor ? ['interpolate', ['linear'], ['zoom'], 4, 0.7, 14, 1.15] : ['interpolate', ['linear'], ['zoom'], 4, 0.35, 14, 0.6] },
  });
  const gridLabel = (id, kind, layer, valueProp, cfgShow, cfgSpacing, color, extraFilter) => ({
    id, type: 'symbol', source: 'hb-grid', 'source-layer': layer, metadata: group('Coordinate grids'),
    filter: ['all', extraFilter || true, stepFilter(kind, cfgSpacing, (s, m) => mult(valueProp, m))],
    layout: { visibility: visibleIf(cfgShow), 'symbol-placement': 'line', 'symbol-spacing': 480, 'text-field': ['get', 'label'],
      'text-font': F.medium, 'text-size': 11, 'text-keep-upright': true, 'text-max-angle': 25, 'text-padding': 6 },
    paint: { 'text-color': color, 'text-halo-color': C.grid.labelHalo, 'text-halo-width': 1.75, 'text-halo-blur': 0 },
  });
  const notGzd = ['!=', ['get', 'axis'], 'gzd'];
  insertAbove('admin-0-boundary-disputed',
    gridLine('hb-grid-latlon-minor', 'latlon', 'graticule_lines', 'minutes', 'showGridLatLon', 'gridLatLonSpacing', C.grid.latlon, false),
    gridLine('hb-grid-latlon-major', 'latlon', 'graticule_lines', 'minutes', 'showGridLatLon', 'gridLatLonSpacing', C.grid.latlon, true),
    gridLine('hb-grid-imperial-minor', 'imperial', 'imperial_lines', 'value_mi', 'showGridImperial', 'gridImperialSpacing', C.grid.imperial, false),
    gridLine('hb-grid-imperial-major', 'imperial', 'imperial_lines', 'value_mi', 'showGridImperial', 'gridImperialSpacing', C.grid.imperial, true),
    gridLine('hb-grid-usng-minor', 'usng', 'usng_lines', 'value_m', 'showGridUSNG', 'gridUSNGSpacing', C.grid.usng, false, notGzd),
    gridLine('hb-grid-usng-major', 'usng', 'usng_lines', 'value_m', 'showGridUSNG', 'gridUSNGSpacing', C.grid.usng, true, notGzd),
    { id: 'hb-grid-gzd', type: 'line', source: 'hb-grid', 'source-layer': 'usng_lines', metadata: group('Coordinate grids'),
      filter: ['==', ['get', 'axis'], 'gzd'], layout: { visibility: visibleIf('showGridUSNG') },
      paint: { 'line-color': C.grid.gzd, 'line-width': ['interpolate', ['linear'], ['zoom'], 3, 1.2, 12, 2.2], 'line-opacity': 0.85 } });
  insertBelow('poi-label',
    gridLabel('hb-grid-latlon-label', 'latlon', 'graticule_lines', 'minutes', 'showGridLatLon', 'gridLatLonSpacing', C.grid.latlon),
    gridLabel('hb-grid-imperial-label', 'imperial', 'imperial_lines', 'value_mi', 'showGridImperial', 'gridImperialSpacing', C.grid.imperial),
    gridLabel('hb-grid-usng-label', 'usng', 'usng_lines', 'value_m', 'showGridUSNG', 'gridUSNGSpacing', C.grid.usng, notGzd),
    { id: 'hb-grid-usng-square-label', type: 'symbol', source: 'hb-grid', 'source-layer': 'usng_squares', metadata: group('Coordinate grids'),
      layout: { visibility: visibleIf('showGridUSNG'), 'text-field': ['match', cfg('gridUSNGLabelFormat'), 'mgrs', ['get', 'mgrs'], ['get', 'usng']],
        'text-font': F.bold, 'text-size': ['interpolate', ['linear'], ['zoom'], 6, 11, 10, 16], 'text-letter-spacing': 0.1, 'text-allow-overlap': false },
      paint: { 'text-color': C.grid.gzd, 'text-opacity': 0.75, 'text-halo-color': C.grid.labelHalo, 'text-halo-width': 1.5 } });

  // ---------- Overlay slots ----------
  // Invisible anchors for runtime overlays (overlays/overlays.mjs). They use a real source-layer
  // and a filter that matches nothing, so GL JS does not error on a missing source-layer.
  const slot = (id) => ({ id, type: 'line', source: L('road-minor').source, 'source-layer': 'road', metadata: group('Overlay slots'),
    filter: ['==', ['literal', 'homebase-slot'], ''],
    layout: { visibility: 'none' }, paint: {} });
  insertBelow(style.layers.find((l) => /^(tunnel|road)-/.test(l.id) && l.type === 'line').id, slot('hb-slot-areas'));
  insertBelow('contour-label', slot('hb-slot-lines'));   // contour-label is the lowest of the label stack
  style.layers.push(slot('hb-slot-symbols'));

  // ---------- Zoom ranges (config/zoom.json) ----------
  for (const [id, [minz, maxz]] of Object.entries(zoomCfg)) {
    if (id.startsWith('$')) continue;
    const l = L(id);
    if (minz !== null && minz !== undefined) l.minzoom = minz;
    if (maxz !== null && maxz !== undefined) l.maxzoom = maxz;
  }

  if (mode === 'static') return resolveConfig(style, SCHEMA);
  return style;
}

// Replace every ["config", key] with the schema default (for renderers without style config).
export function resolveConfig(style, schema) {
  const walk = (v) => {
    if (Array.isArray(v)) {
      if (v[0] === 'config' && typeof v[1] === 'string' && schema[v[1]]) return schema[v[1]].default;
      return v.map(walk);
    }
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  const out = walk(style);
  delete out.schema;
  // MapLibre does not accept expressions for `visibility`; collapse ["case", <bool>, "visible", "none"].
  for (const l of out.layers) {
    const v = l.layout?.visibility;
    if (Array.isArray(v) && v[0] === 'case' && typeof v[1] === 'boolean') l.layout.visibility = v[1] ? v[2] : v[3];
  }
  return out;
}

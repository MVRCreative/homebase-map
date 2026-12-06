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
  const B = C.boundary || {};
  const num = (value, fallback) => { const n = Number(value); return Number.isFinite(n) ? n : fallback; };
  const px = (n) => +n.toFixed(2);
  const lineSpec = (id) => T.line?.[id] || {};
  const scaleOf = (id, key = 'width') => { const n = num(lineSpec(id)[key], 1); return n > 0 ? n : 1; };
  const opacityOf = (id) => { const n = num(lineSpec(id).opacity, 1); return n < 0 ? 0 : Math.min(n, 1); };
  const labelOf = (id) => T.label?.[id] || {};
  const fontStack = (id, fallback) => F[labelOf(id).font] || F[fallback];
  const schema = clone(SCHEMA);
  const gridToken = T.grid || {};
  if (gridToken.imperial?.spacing != null) schema.gridImperialSpacing.default = gridToken.imperial.spacing;
  if (gridToken.usng?.spacing != null) schema.gridUSNGSpacing.default = gridToken.usng.spacing;
  if (gridToken.usng?.labelFormat) schema.gridUSNGLabelFormat.default = gridToken.usng.labelFormat;
  if (gridToken.latlon?.spacing != null) schema.gridLatLonSpacing.default = gridToken.latlon.spacing;
  if (T.boundary?.township) schema.showTownshipLabels.default = T.boundary.township.visible === true;
  if (T.boundary?.county) schema.showCountyLines.default = T.boundary.county.visible !== false;
  if (T.boundary?.municipal) schema.showMunicipalLines.default = T.boundary.municipal.visible !== false;
  if (T.label?.elevation && T.label.elevation.visible != null) schema.showElevationPoints.default = T.label.elevation.visible !== false;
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
  if (mode === 'config') style.schema = schema;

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
  const buildingOpacity = num(T.terrain?.buildingOpacity, 1);
  if (buildingOpacity !== 1 && has('building')) {
    paint('building', 'fill-opacity', ['*', L('building').paint['fill-opacity'], buildingOpacity]);
  }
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
      'hillshade-exaggeration': ['interpolate', ['linear'], ['zoom'], 0, +(0.48 * num(T.terrain?.hillshade, 1)).toFixed(3), 6, +(0.42 * num(T.terrain?.hillshade, 1)).toFixed(3), 11, +(0.32 * num(T.terrain?.hillshade, 1)).toFixed(3), 15, +(0.22 * num(T.terrain?.hillshade, 1)).toFixed(3)],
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
  const minorContour = num(T.contour?.minorWidth, 1) > 0 ? num(T.contour?.minorWidth, 1) : 1;
  const majorContour = num(T.contour?.majorWidth, 1) > 0 ? num(T.contour?.majorWidth, 1) : 1;
  const contourOpacity = num(T.contour?.opacity, 1);
  paint('contour-line', 'line-color', C.contour);
  paint('contour-line', 'line-opacity', ['interpolate', ['linear'], ['zoom'], 13, +(0.45 * contourOpacity).toFixed(3), 15, +(0.62 * contourOpacity).toFixed(3)]);
  paint('contour-line', 'line-width', ['interpolate', ['linear'], ['zoom'], 13, +(0.4 * minorContour).toFixed(3), 16, +(0.7 * minorContour).toFixed(3)]);
  insertAbove('contour-line', {
    id: 'hb-contour-index', type: 'line', source: L('contour-line').source, 'source-layer': 'contour', metadata: group('Terrain, land'),
    // Regional view (z10–11) shows only 10th contours; local views show every index contour.
    filter: ['step', ['zoom'], ['==', ['get', 'index'], 10], 11.5, isIndex],
    layout: { visibility: visibleIf('showContours'), 'line-join': 'round' },
    paint: { 'line-color': C.contourIndex,
      'line-opacity': ['interpolate', ['linear'], ['zoom'], 10, +(0.7 * contourOpacity).toFixed(3), 13, +(0.85 * contourOpacity).toFixed(3), 16, +(0.95 * contourOpacity).toFixed(3)],
      'line-width': ['interpolate', ['linear'], ['zoom'], 10, +(0.9 * majorContour).toFixed(3), 13, +(1.25 * majorContour).toFixed(3), 16, +(1.8 * majorContour).toFixed(3)] },
  });
  // Elevation labels in feet, converted from the source's metres (no interval is invented:
  // each label is the converted elevation of a contour that exists in terrain-v2).
  const feet = ['round', ['*', ['to-number', ['get', 'ele']], T.units.metersToFeet]];
  layout('contour-label', 'text-field', ['concat', ['number-format', feet, { locale: 'en-US' }], ' ft']);
  layout('contour-label', 'visibility', T.contour?.labels === false ? 'none' : visibleIf('showContours'));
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
  const fadeTo = (lowTint, from, to, high) => ['interpolate', ['linear'], ['zoom'], from, ['case', unpaved, R.unpaved, lowTint], to, ['case', unpaved, R.unpaved, high]];
  const majorIds = ['road-motorway-trunk', 'road-primary', 'road-major-link', 'bridge-motorway-trunk', 'bridge-motorway-trunk-2', 'bridge-primary',
    'bridge-major-link', 'bridge-major-link-2', 'tunnel-motorway-trunk', 'tunnel-primary', 'tunnel-major-link'];
  const secIds = ['road-secondary-tertiary', 'bridge-secondary-tertiary', 'tunnel-secondary-tertiary'];
  const streetIds = ['road-street', 'road-street-low', 'road-minor', 'road-minor-link', 'road-construction', 'bridge-street', 'bridge-street-low', 'bridge-minor',
    'bridge-minor-link', 'bridge-construction', 'tunnel-street', 'tunnel-street-low', 'tunnel-minor', 'tunnel-minor-link', 'tunnel-construction'];
  const caseIds = style.layers.filter((l) => /^(road|bridge|tunnel)-.*-case$/.test(l.id) && !/pedestrian/.test(l.id)).map((l) => l.id);
  paint(majorIds, 'line-color', route);
  paint(secIds, 'line-color', fadeTo(R.lowZoomMinor, 9, 12, R.county || R.secondary));
  paint(streetIds.filter((i) => !/construction/.test(i)), 'line-color', fadeTo(R.lowZoomStreet, 11, 14, R.residential));
  paint(caseIds, 'line-color', ['case', unpaved, 'rgba(0,0,0,0)',
    ['match', ['get', 'class'], ['motorway', 'motorway_link'], R.caseInterstate || R.caseMajor, ['trunk', 'trunk_link'], R.caseUs || R.caseMajor,
      ['primary', 'primary_link'], ['case', ['in', 'us-state', shieldBeta], R.caseState || R.casePrimary, R.casePrimary],
      ['secondary', 'tertiary'], R.caseCounty || R.caseMinor, R.caseResidential || R.caseMinor]]);
  paint(['tunnel-motorway-trunk', 'tunnel-primary', 'tunnel-major-link', 'tunnel-secondary-tertiary'], 'line-opacity', 0.55);
  // Linear stops, not an exponential run from 0 px to a street-scale width. The Outdoors
  // exponential keeps secondary and local roads under a pixel until nearly zoom 18.
  const w = (stops) => ['interpolate', ['linear'], ['zoom'], ...stops];
  // `zoom` is only legal as the input of a top-level interpolate, so the class choice sits inside each stop.
  const iw = scaleOf('interstate'), uw = scaleOf('usHighway');
  const highwayStop = (motorwayPx, trunkPx) => ['match', ['get', 'class'], ['motorway', 'motorway_link'], +(motorwayPx * iw).toFixed(3), +(trunkPx * uw).toFixed(3)];
  const highwayW = w([4, highwayStop(1.15, 0.75), 6, highwayStop(1.9, 1.25), 8, highwayStop(2.7, 1.9), 10, highwayStop(3.7, 2.7),
    12, highwayStop(5.1, 3.8), 14, highwayStop(7.4, 5.4), 16, highwayStop(11, 8), 18, highwayStop(18, 14)]);
  const sw = scaleOf('stateHighway'), pw = scaleOf('primary');
  const primaryStop = (px) => ['case', ['in', 'us-state', shieldBeta], +(px * sw).toFixed(3), +(px * pw).toFixed(3)];
  const primaryW = w([6, primaryStop(0.85), 8, primaryStop(1.35), 10, primaryStop(2), 12, primaryStop(3), 14, primaryStop(4.4), 16, primaryStop(6.6), 18, primaryStop(11)]);
  const linkW = w([12, primaryStop(1.3), 14, primaryStop(2.4), 16, primaryStop(4), 18, primaryStop(8)]);
  const cw = scaleOf('county');
  const arterialW = w([9, +(0.7 * cw).toFixed(3), 11, +(1.15 * cw).toFixed(3), 13, +(1.9 * cw).toFixed(3), 15, +(3.1 * cw).toFixed(3), 18, +(7 * cw).toFixed(3)]);
  const rw = scaleOf('residential');
  const streetW = w([13, +(0.45 * rw).toFixed(3), 14, +(0.95 * rw).toFixed(3), 16, +(1.9 * rw).toFixed(3), 18, +(4.2 * rw).toFixed(3)]);
  const serviceW = w([14, +(0.45 * rw).toFixed(3), 16, +(1.15 * rw).toFixed(3), 18, +(2.8 * rw).toFixed(3)]);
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
  const caseStop = (px) => ['case',
    ['match', ['get', 'class'], ['motorway', 'motorway_link'], true, false], +(px * scaleOf('interstate', 'casingWidth')).toFixed(3),
    ['match', ['get', 'class'], ['trunk', 'trunk_link'], true, false], +(px * scaleOf('usHighway', 'casingWidth')).toFixed(3),
    ['in', 'us-state', shieldBeta], +(px * scaleOf('stateHighway', 'casingWidth')).toFixed(3),
    ['match', ['get', 'class'], ['primary', 'primary_link'], true, false], +(px * scaleOf('primary', 'casingWidth')).toFixed(3),
    ['match', ['get', 'class'], ['secondary', 'tertiary'], true, false], +(px * scaleOf('county', 'casingWidth')).toFixed(3),
    +(px * scaleOf('residential', 'casingWidth')).toFixed(3)];
  paint(caseIds, 'line-width', w([6, caseStop(0.4), 10, caseStop(0.65), 14, caseStop(1), 18, caseStop(1.4)]));
  // Residential streets stay off through regional scales. street-low would otherwise appear at z11.
  for (const id of ['road-street-low', 'road-street-low-case', 'bridge-street-low', 'tunnel-street-low']) if (has(id)) L(id).minzoom = 13;
  const streetZoom = num(lineSpec('residential').minzoom, 14);
  paint(['road-street-low', 'bridge-street-low', 'tunnel-street-low', 'road-street-low-case'], 'line-opacity', ['step', ['zoom'], 0, streetZoom, opacityOf('residential')]);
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
    paint: { 'line-color': R.unpaved, 'line-dasharray': ['literal', [3, 1.5]], 'line-opacity': opacityOf('unpaved'),
      'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 12, +(0.8 * scaleOf('unpaved')).toFixed(3), 14, +(1.5 * scaleOf('unpaved')).toFixed(3), 16, +(2.5 * scaleOf('unpaved')).toFixed(3), 18, +(5 * scaleOf('unpaved')).toFixed(3), 22, +(40 * scaleOf('unpaved')).toFixed(3)] },
  });
  // Rail, trails, ferries
  paint(['road-rail', 'bridge-rail', 'road-rail-tracks', 'bridge-rail-tracks'], 'line-color', C.rail);
  paint(['road-rail', 'bridge-rail'], 'line-width', ['interpolate', ['exponential', 1.5], ['zoom'], 11, +(0.6 * scaleOf('rail')).toFixed(3), 13, +(0.8 * scaleOf('rail')).toFixed(3), 20, +(2 * scaleOf('rail')).toFixed(3)]);
  paint(['road-rail', 'bridge-rail', 'road-rail-tracks', 'bridge-rail-tracks'], 'line-opacity', opacityOf('rail'));
  paint(['road-rail-tracks', 'bridge-rail-tracks'], 'line-width', ['interpolate', ['exponential', 1.5], ['zoom'], 13, +(3.5 * scaleOf('rail')).toFixed(3), 20, +(8 * scaleOf('rail')).toFixed(3)]);
  paint(['road-rail-tracks', 'bridge-rail-tracks'], 'line-dasharray', ['literal', [0.12, 8]]);
  paint(['road-path-trail', 'bridge-path-trail', 'tunnel-path-trail'], 'line-color', C.trail);
  paint(['road-path-trail', 'bridge-path-trail', 'tunnel-path-trail'], 'line-width', w([12, +(0.7 * scaleOf('trail')).toFixed(3), 14, +(1.05 * scaleOf('trail')).toFixed(3), 16, +(1.6 * scaleOf('trail')).toFixed(3), 18, +(2.4 * scaleOf('trail')).toFixed(3)]));
  paint(['road-path-trail', 'bridge-path-trail', 'tunnel-path-trail'], 'line-opacity', opacityOf('trail'));
  const gate = (id, classes) => {
    const spec = lineSpec(id);
    const clause = ['all',
      spec.visible === false ? false : true,
      ['>=', ['zoom'], num(spec.minzoom, 0)],
      ['<', ['zoom'], num(spec.maxzoom, 24)]];
    if (classes) clause.splice(1, 0, ['match', ['get', 'class'], classes, true, false]);
    return clause;
  };
  const highwayGate = ['any', gate('interstate', ['motorway', 'motorway_link']), gate('usHighway', ['trunk', 'trunk_link'])];
  const primaryGate = ['any',
    ['all', ['in', 'us-state', shieldBeta], gate('stateHighway')],
    ['all', ['!', ['in', 'us-state', shieldBeta]], gate('primary')]];
  const countyGate = gate('county');
  const streetGate = gate('residential');
  const gateLayers = (ids, expression) => { for (const id of ids) if (has(id)) andFilter(id, expression); };
  gateLayers(['road-motorway-trunk', 'road-motorway-trunk-case', 'bridge-motorway-trunk', 'bridge-motorway-trunk-case', 'bridge-motorway-trunk-2', 'bridge-motorway-trunk-2-case', 'tunnel-motorway-trunk', 'tunnel-motorway-trunk-case'], highwayGate);
  gateLayers(['road-primary', 'road-primary-case', 'bridge-primary', 'bridge-primary-case', 'tunnel-primary', 'tunnel-primary-case', 'road-major-link', 'road-major-link-case', 'bridge-major-link', 'bridge-major-link-case', 'bridge-major-link-2', 'tunnel-major-link', 'tunnel-major-link-case'], primaryGate);
  gateLayers(['road-secondary-tertiary', 'road-secondary-tertiary-case', 'bridge-secondary-tertiary', 'bridge-secondary-tertiary-case', 'tunnel-secondary-tertiary', 'tunnel-secondary-tertiary-case'], countyGate);
  gateLayers(['road-street', 'road-street-case', 'road-street-low', 'road-street-low-case', 'bridge-street', 'bridge-street-case', 'bridge-street-low', 'tunnel-street', 'tunnel-street-case', 'tunnel-street-low', 'road-minor', 'road-minor-case', 'road-minor-link', 'bridge-minor', 'bridge-minor-link', 'tunnel-minor', 'tunnel-minor-link'], streetGate);
  const hwOpacity = (tunnel) => {
    const expr = ['case', ['match', ['get', 'class'], ['motorway', 'motorway_link'], true, false], opacityOf('interstate'), opacityOf('usHighway')];
    return tunnel ? ['*', expr, 0.55] : expr;
  };
  const primaryOpacity = (tunnel) => {
    const expr = ['case', ['in', 'us-state', shieldBeta], opacityOf('stateHighway'), opacityOf('primary')];
    return tunnel ? ['*', expr, 0.55] : expr;
  };
  paint(['road-motorway-trunk', 'bridge-motorway-trunk', 'bridge-motorway-trunk-2'], 'line-opacity', hwOpacity(false));
  paint(['tunnel-motorway-trunk'], 'line-opacity', hwOpacity(true));
  paint(['road-primary', 'bridge-primary', 'road-major-link', 'bridge-major-link', 'bridge-major-link-2'], 'line-opacity', primaryOpacity(false));
  paint(['tunnel-primary', 'tunnel-major-link'], 'line-opacity', primaryOpacity(true));
  paint(['road-secondary-tertiary', 'bridge-secondary-tertiary'], 'line-opacity', opacityOf('county'));
  paint('tunnel-secondary-tertiary', 'line-opacity', ['*', opacityOf('county'), 0.55]);
  paint(['road-street', 'bridge-street', 'tunnel-street', 'road-minor', 'road-minor-link', 'bridge-minor', 'bridge-minor-link', 'tunnel-minor', 'tunnel-minor-link'], 'line-opacity', opacityOf('residential'));
  paint(['road-path', 'road-path-cycleway-piste', 'road-pedestrian', 'road-steps', 'bridge-path', 'bridge-path-cycleway-piste', 'bridge-pedestrian', 'bridge-steps',
    'tunnel-path', 'tunnel-path-cycleway-piste', 'tunnel-pedestrian', 'tunnel-steps'], 'line-color', C.path);
  paint(['road-path', 'road-path-cycleway-piste', 'bridge-path', 'bridge-path-cycleway-piste', 'tunnel-path', 'tunnel-path-cycleway-piste'], 'line-width', w([14, 0.55, 16, 0.95, 18, 1.7]));
  paint(['road-path-bg', 'bridge-path-bg', 'road-steps-bg', 'bridge-steps-bg'], 'line-color', C.pathBg);
  paint(['ferry', 'ferry-auto'], 'line-color', C.ferry);
  layout(['golf-hole-line', 'golf-hole-label', 'building-entrance'], 'visibility', 'none');
  // Road labels
  const majorClass = ['motorway', 'trunk', 'primary'];
  const namedClass = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary'];
  paint('road-label', 'text-color', ['match', ['get', 'class'], namedClass, labelOf('highway').color || C.text1, labelOf('street').color || C.text2]);
  paint('road-label', 'text-halo-color', labelOf('highway').halo || C.halo);
  paint('road-label', 'text-halo-width', num(labelOf('highway').haloWidth, 1.5));
  paint('road-label', 'text-halo-blur', 0);
  // Highway and arterial names from the layer's own minzoom (10). Residential names wait until street scale.
  paint('road-label', 'text-opacity', ['step', ['zoom'],
    ['match', ['get', 'class'], namedClass, 1, 0],
    num(labelOf('street').minzoom, 14), 1]);
  layout('road-label', 'text-font', ['match', ['get', 'class'], [...majorClass, 'secondary', 'tertiary'], ['literal', fontStack('highway', 'medium')], ['literal', fontStack('street', 'regular')]]);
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
  const boundaryWidth = (id) => { const n = num(T.boundary?.[id]?.width, 1); return n > 0 ? n : 1; };
  const boundaryOpacity = (id) => { const n = num(T.boundary?.[id]?.opacity, 1); return n < 0 ? 0 : Math.min(n, 1); };
  paint(['admin-0-boundary', 'admin-0-boundary-disputed'], 'line-color', B.international || C.adminStrong);
  paint('admin-0-boundary', 'line-width', ['interpolate', ['linear'], ['zoom'], 3, +(1.1 * boundaryWidth('international')).toFixed(3), 8, +(2 * boundaryWidth('international')).toFixed(3), 14, +(3 * boundaryWidth('international')).toFixed(3)]);
  paint('admin-0-boundary', 'line-opacity', boundaryOpacity('international'));
  paint('admin-0-boundary', 'line-dasharray', ['literal', [8, 2, 1.5, 2]]);
  paint(['admin-0-boundary-bg', 'admin-1-boundary-bg'], 'line-color', C.adminHalo);
  paint('admin-1-boundary', 'line-color', B.state || C.adminStrong);
  paint('admin-1-boundary', 'line-width', ['interpolate', ['linear'], ['zoom'], 3, +(0.8 * boundaryWidth('state')).toFixed(3), 7, +(1.5 * boundaryWidth('state')).toFixed(3), 12, +(2.1 * boundaryWidth('state')).toFixed(3)]);
  paint('admin-1-boundary', 'line-opacity', boundaryOpacity('state'));
  paint('admin-1-boundary', 'line-dasharray', ['literal', [7, 2.5]]);
  // County and municipal boundaries: dedicated layers on the Census boundaries tileset.
  insertBelow('admin-1-boundary-bg',
    { id: 'hb-municipal-line', type: 'line', source: 'hb-boundaries', 'source-layer': 'municipal_lines', metadata: group('Administrative boundaries, admin'),
      layout: { visibility: visibleIf('showMunicipalLines'), 'line-join': 'round' },
      paint: { 'line-color': B.municipal || C.admin, 'line-dasharray': ['literal', [0.6, 1.6]],
        'line-width': ['interpolate', ['linear'], ['zoom'], 11, +(0.55 * boundaryWidth('municipal')).toFixed(3), 14, +(0.9 * boundaryWidth('municipal')).toFixed(3)],
        'line-opacity': ['interpolate', ['linear'], ['zoom'], 10, +(0.65 * boundaryOpacity('municipal')).toFixed(3), 14, +(0.85 * boundaryOpacity('municipal')).toFixed(3)] } },
    { id: 'hb-county-line', type: 'line', source: 'hb-boundaries', 'source-layer': 'county_lines', metadata: group('Administrative boundaries, admin'),
      layout: { visibility: visibleIf('showCountyLines'), 'line-join': 'round' },
      paint: { 'line-color': B.county || C.admin, 'line-dasharray': ['literal', [2.2, 1.6]],
        'line-width': ['interpolate', ['linear'], ['zoom'], 6, +(0.55 * boundaryWidth('county')).toFixed(3), 10, +(0.85 * boundaryWidth('county')).toFixed(3), 14, +(1.15 * boundaryWidth('county')).toFixed(3)],
        'line-opacity': ['interpolate', ['linear'], ['zoom'], 6, 0, 6.6, +(0.8 * boundaryOpacity('county')).toFixed(3), 12, +(0.9 * boundaryOpacity('county')).toFixed(3)] } });

  // ---------- Place & natural labels ----------
  const sr = ['coalesce', ['get', 'symbolrank'], 16];
  paint(['continent-label', 'country-label'], 'text-color', C.text1);
  layout('country-label', 'text-font', F.medium);
  const stateScale = num(T.size.state, 24) / 24;
  paint('state-label', 'text-color', labelOf('state').color || C.stateText);
  paint('state-label', 'text-opacity', ['interpolate', ['linear'], ['zoom'], 3, 0.92, 7, 0.82, 8.6, 0]);
  layout('state-label', 'text-font', fontStack('state', 'bold'));
  layout('state-label', 'text-transform', 'uppercase');
  layout('state-label', 'text-size', ['interpolate', ['linear'], ['zoom'], 3, px(11 * stateScale), 5, px(15 * stateScale), 7, px(19 * stateScale), 8.5, px(24 * stateScale)]);
  layout('state-label', 'text-letter-spacing', 0.14);
  // Outdoors drops city labels at z15 and towns at z13. Keep them through street scale.
  L('settlement-major-label').maxzoom = 22;
  L('settlement-minor-label').maxzoom = 18;
  L('settlement-subdivision-label').maxzoom = 17;
  const cityScale = num(T.size.city, 14) / 14;
  const townScale = num(T.size.town, 12) / 12;
  const villageScale = num(T.size.village, 11) / 11;
  layout('settlement-major-label', 'text-font', ['step', sr, ['literal', fontStack('city', 'bold')], 11, ['literal', fontStack('town', 'medium')]]);
  layout('settlement-major-label', 'text-size', ['interpolate', ['linear'], ['zoom'],
    4, ['step', sr, px(13 * cityScale), 8, px(11 * cityScale)],
    8, ['step', sr, px(18 * cityScale), 8, px(14 * cityScale), 11, px(12 * townScale)],
    12, ['step', sr, px(20 * cityScale), 8, px(16 * cityScale), 11, px(14 * townScale)],
    16, ['step', sr, px(22 * cityScale), 8, px(18 * cityScale), 11, px(16 * townScale)]]);
  layout('settlement-minor-label', 'text-font', ['step', sr, ['literal', fontStack('town', 'medium')], 13, ['literal', fontStack('village', 'regular')]]);
  layout('settlement-minor-label', 'text-size', ['interpolate', ['linear'], ['zoom'],
    6, ['step', sr, px(12 * townScale), 11, px(11 * villageScale), 13, px(10 * villageScale)],
    10, ['step', sr, px(13 * townScale), 11, px(12 * townScale), 13, px(11 * villageScale)],
    14, ['step', sr, px(16 * townScale), 11, px(14 * townScale), 13, px(13 * villageScale)]]);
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
  const waterScale = num(T.size.water, 12) / 12;
  const featureScale = num(T.size.feature, 12) / 12;
  layout(['water-point-label', 'water-line-label', 'waterway-label'], 'text-font', fontStack('waterway', 'italic'));
  layout('water-point-label', 'text-size', ['interpolate', ['linear'], ['zoom'], 3, px(12 * waterScale), 6, px(14 * waterScale), 10, px(15 * waterScale), 14, px(17 * waterScale)]);
  layout('water-line-label', 'text-size', ['interpolate', ['linear'], ['zoom'], 4, px(11 * waterScale), 8, px(13 * waterScale), 12, px(15 * waterScale)]);
  layout('waterway-label', 'text-size', ['interpolate', ['linear'], ['zoom'], 13, px(12 * waterScale), 18, px(14 * waterScale)]);
  layout('natural-line-label', 'text-font', fontStack('feature', 'italic'));
  layout('natural-point-label', 'text-font', fontStack('feature', 'medium'));
  layout('natural-line-label', 'text-size', ['interpolate', ['linear'], ['zoom'], 5, px(11 * featureScale), 10, px(13 * featureScale), 14, px(15 * featureScale)]);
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
  const poiOn = (key) => T.poi?.[key] !== false;
  const emergencyMaki = [
    poiOn('hospital') ? 'hospital' : null,
    poiOn('police') ? 'police' : null,
    poiOn('fire') ? 'fire-station' : null,
    poiOn('shelter') ? 'shelter' : null,
  ].filter(Boolean);
  const civicMaki = [
    poiOn('pharmacy') ? 'pharmacy' : null,
    poiOn('fuel') ? 'fuel' : null,
    poiOn('grocery') ? 'grocery' : null,
    poiOn('campground') ? 'campsite' : null,
  ].filter(Boolean);
  const parkMaki = poiOn('park') ? ['park'] : [];
  const poiFilter = ['any'];
  if (emergencyMaki.length) poiFilter.push(['match', ['get', 'maki'], emergencyMaki, true, false]);
  if (civicMaki.length) poiFilter.push(['all', ['>=', ['zoom'], 13], ['match', ['get', 'maki'], civicMaki, true, false]]);
  if (parkMaki.length || poiOn('trailhead')) {
    const late = ['any'];
    if (parkMaki.length) late.push(['match', ['get', 'maki'], parkMaki, true, false]);
    if (poiOn('trailhead')) late.push(['match', ['get', 'type'], ['Trailhead', 'Trail Head', 'Ranger Station'], true, false]);
    poiFilter.push(['all', ['>=', ['zoom'], 14], late]);
  }
  L('poi-label').minzoom = 12;
  L('poi-label').filter = poiFilter.length > 1 ? poiFilter : ['==', ['literal', 1], 0];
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
    if (!poiOn('airport')) layout('airport-label', 'visibility', 'none');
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
    paint: { 'line-color': color, 'line-opacity': (isMajor ? 0.62 : 0.32) * (num(gridToken[kind]?.opacity, 1) < 0 ? 0 : Math.min(num(gridToken[kind]?.opacity, 1), 1)),
      'line-width': isMajor
        ? ['interpolate', ['linear'], ['zoom'], 4, +(0.7 * (num(gridToken[kind]?.width, 1) || 1)).toFixed(3), 14, +(1.15 * (num(gridToken[kind]?.width, 1) || 1)).toFixed(3)]
        : ['interpolate', ['linear'], ['zoom'], 4, +(0.35 * (num(gridToken[kind]?.width, 1) || 1)).toFixed(3), 14, +(0.6 * (num(gridToken[kind]?.width, 1) || 1)).toFixed(3)] },
  });
  const gridLabel = (id, kind, layer, valueProp, cfgShow, cfgSpacing, color, extraFilter) => ({
    id, type: 'symbol', source: 'hb-grid', 'source-layer': layer, metadata: group('Coordinate grids'),
    filter: ['all', extraFilter || true, stepFilter(kind, cfgSpacing, (s, m) => mult(valueProp, m))],
    layout: { visibility: visibleIf(cfgShow), 'symbol-placement': 'line', 'symbol-spacing': 480, 'text-field': ['get', 'label'],
      'text-font': F.medium, 'text-size': num(gridToken[kind]?.labelSize, 11), 'text-keep-upright': true, 'text-max-angle': 25, 'text-padding': 6 },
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

  const roleZoom = (id, role) => {
    if (!has(id)) return;
    const spec = labelOf(role);
    if (spec.minzoom != null) L(id).minzoom = spec.minzoom;
    if (spec.maxzoom != null) L(id).maxzoom = spec.maxzoom;
  };
  const roleInk = (ids, role) => {
    const spec = labelOf(role);
    if (spec.font) layout(ids, 'text-font', fontStack(role, 'regular'));
    if (spec.color) paint(ids, 'text-color', spec.color);
    if (spec.halo) paint(ids, 'text-halo-color', spec.halo);
    if (spec.haloWidth != null) paint(ids, 'text-halo-width', spec.haloWidth);
  };
  roleZoom('country-label', 'country');
  roleInk('country-label', 'country');
  roleZoom('state-label', 'state');
  roleInk('state-label', 'state');
  roleZoom('settlement-major-label', 'city');
  roleZoom('settlement-minor-label', 'town');
  roleZoom('settlement-subdivision-label', 'village');
  roleInk('settlement-subdivision-label', 'village');
  roleZoom('hb-county-label', 'county');
  roleInk('hb-county-label', 'county');
  roleZoom('waterway-label', 'waterway');
  roleInk(['water-point-label', 'water-line-label', 'waterway-label'], 'waterway');
  roleZoom('natural-point-label', 'feature');
  roleInk(['natural-point-label', 'natural-line-label'], 'feature');
  roleZoom('contour-label', 'elevation');
  roleInk('contour-label', 'elevation');
  layout('contour-label', 'text-font', fontStack('elevation', 'regular'));
  if (labelOf('highway').minzoom != null && has('road-label')) L('road-label').minzoom = labelOf('highway').minzoom;
  if (labelOf('highway').maxzoom != null && has('road-label')) L('road-label').maxzoom = labelOf('highway').maxzoom;
  const lineZoom = (ids, key) => {
    const spec = lineSpec(key);
    for (const id of ids) {
      if (!has(id)) continue;
      if (spec.minzoom != null) L(id).minzoom = spec.minzoom;
      if (spec.maxzoom != null) L(id).maxzoom = spec.maxzoom;
      if (spec.visible === false) layout(id, 'visibility', 'none');
    }
  };
  lineZoom(['hb-road-unpaved'], 'unpaved');
  lineZoom(['road-rail', 'bridge-rail'], 'rail');
  lineZoom(['road-rail-tracks', 'bridge-rail-tracks'], 'rail');
  if (has('road-rail-tracks') && lineSpec('rail').minzoom != null) L('road-rail-tracks').minzoom = Math.max(num(lineSpec('rail').minzoom, 11), 13);
  if (has('bridge-rail-tracks') && lineSpec('rail').minzoom != null) L('bridge-rail-tracks').minzoom = Math.max(num(lineSpec('rail').minzoom, 11), 13);
  lineZoom(['road-path-trail', 'bridge-path-trail', 'tunnel-path-trail'], 'trail');
  const boundaryZoom = (ids, key, bakeVisibility = true) => {
    const spec = T.boundary?.[key] || {};
    for (const id of ids) {
      if (!has(id)) continue;
      if (spec.minzoom != null) L(id).minzoom = spec.minzoom;
      if (spec.maxzoom != null) L(id).maxzoom = spec.maxzoom;
      if (bakeVisibility && spec.visible === false) layout(id, 'visibility', 'none');
    }
  };
  boundaryZoom(['admin-0-boundary', 'admin-0-boundary-disputed'], 'international');
  boundaryZoom(['admin-1-boundary'], 'state');
  boundaryZoom(['hb-county-line'], 'county', false);
  boundaryZoom(['hb-municipal-line'], 'municipal', false);
  if (has('hb-township-label')) paint('hb-township-label', 'text-color', B.township || labelOf('county').color || C.text2);

  if (mode === 'static') return resolveConfig(style, schema);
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

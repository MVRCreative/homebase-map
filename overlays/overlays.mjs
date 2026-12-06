// Homebase overlay kit.
//
// Live and user data never goes into the hosted basemap style. The app adds these sources and
// layers at runtime (map.addSource / map.addLayer(layer, beforeId)), inserting each layer just
// below the basemap slot named in its metadata. Every overlay starts hidden and empty: data is
// supplied by the app from vetted feeds — nothing here is fabricated or pre-loaded.
//
// Slots (empty anchor layers in the basemap, see design/homebase.mjs):
//   hb-slot-areas    above land/water fills, below roads      (coverage, advisory areas)
//   hb-slot-lines    above roads, grids and boundaries        (routes, advisory lines)
//   hb-slot-symbols  above all basemap labels                 (repeaters, nodes, waypoints)

export const SLOTS = ['hb-slot-areas', 'hb-slot-lines', 'hb-slot-symbols'];

export const GROUPS = {
  'essential-services': {
    label: 'Essential services', slot: 'hb-slot-symbols',
    schema: { required: ['name', 'category'], optional: ['address', 'phone', 'hours', 'source', 'verified_at'],
      categories: ['hospital', 'emergency_department', 'police', 'fire_station', 'shelter', 'pharmacy', 'grocery', 'fuel', 'water', 'airport', 'campground', 'park', 'trailhead'] },
    sourceNote: 'Publicly documented facilities only (e.g. HIFLD open data, state/county EM shelter lists). Basemap POIs remain toggled by config showEssentialServices.',
  },
  repeaters: {
    label: 'Civilian radio repeaters', slot: 'hb-slot-symbols',
    schema: { required: ['callsign', 'output_mhz'], optional: ['input_mhz', 'offset', 'tone_hz', 'mode', 'status', 'source', 'verified_at'] },
    sourceNote: 'Publicly published repeater directories only, with licence terms recorded per source. Not imported yet.',
  },
  coverage: {
    label: 'Radio coverage estimates', slot: 'hb-slot-areas',
    schema: { required: ['repeater_id', 'confidence'], optional: ['method', 'measured_at', 'signal_dbm'] },
    sourceNote: 'Polygons from verified measurements or labelled model estimates; `confidence` must be set (measured | modelled).',
  },
  'mesh-nodes': {
    label: 'Authorized community mesh nodes', slot: 'hb-slot-symbols',
    schema: { required: ['node_id', 'authorized', 'public'], optional: ['name', 'network', 'last_seen'] },
    sourceNote: 'Only nodes whose operators opted in. The layer filter shows a node only when authorized == true AND public == true; locations should be generalized before publishing.',
  },
  waypoints: {
    label: 'User-defined waypoints', slot: 'hb-slot-symbols',
    schema: { required: ['name'], optional: ['kind', 'notes', 'created_at'] },
    sourceNote: 'Device-local by default; never synced into shared tilesets.',
  },
  advisories: {
    label: 'Official emergency advisories', slot: 'hb-slot-areas',
    schema: { required: ['event', 'severity', 'issuer', 'expires'], optional: ['headline', 'url', 'onset'], severity: ['Extreme', 'Severe', 'Moderate', 'Minor', 'Unknown'] },
    sourceNote: 'Official issuers only (e.g. NWS CAP alerts, state DOT closures). Expired items must be dropped by the app.',
  },
};

const empty = () => ({ type: 'geojson', data: { type: 'FeatureCollection', features: [] } });

export function overlayDefinitions(T) {
  const C = T.color, O = C.overlay, F = T.font;
  const meta = (group, slot) => ({ 'homebase:overlay': group, 'homebase:slot': slot });
  const hidden = { visibility: 'none' };
  const sev = ['match', ['get', 'severity'], 'Extreme', O.advisoryExtreme, 'Severe', O.advisorySevere, 'Moderate', O.advisoryModerate, O.advisoryMinor];
  const sources = Object.fromEntries(Object.keys(GROUPS).map((g) => [`hb-ov-${g}`, empty()]));
  const label = (field, color, extra = {}) => ({
    'text-field': ['get', field], 'text-font': F.medium, 'text-size': 11, 'text-offset': [0, 1.1], 'text-anchor': 'top', 'text-optional': true, ...extra,
  });
  const halo = (color) => ({ 'text-color': color, 'text-halo-color': C.halo, 'text-halo-width': 1.3 });
  const layers = [
    // areas
    { id: 'hb-ov-coverage-fill', type: 'fill', source: 'hb-ov-coverage', metadata: meta('coverage', 'hb-slot-areas'), layout: hidden,
      paint: { 'fill-color': O.coverage, 'fill-opacity': ['match', ['get', 'confidence'], 'measured', 0.22, 0.12] } },
    { id: 'hb-ov-coverage-edge', type: 'line', source: 'hb-ov-coverage', metadata: meta('coverage', 'hb-slot-areas'), layout: hidden,
      paint: { 'line-color': O.coverage, 'line-width': 1, 'line-dasharray': ['literal', [2, 2]] } },
    { id: 'hb-ov-advisories-fill', type: 'fill', source: 'hb-ov-advisories', metadata: meta('advisories', 'hb-slot-areas'), layout: hidden,
      filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': sev, 'fill-opacity': 0.18 } },
    { id: 'hb-ov-advisories-edge', type: 'line', source: 'hb-ov-advisories', metadata: meta('advisories', 'hb-slot-lines'), layout: hidden,
      paint: { 'line-color': sev, 'line-width': ['match', ['geometry-type'], 'LineString', 4, 1.6] } },
    // symbols (circles keep the kit sprite-independent; swap for SDF icons once the icon set exists)
    { id: 'hb-ov-essential-services', type: 'circle', source: 'hb-ov-essential-services', metadata: meta('essential-services', 'hb-slot-symbols'), layout: hidden,
      paint: { 'circle-radius': 4.5, 'circle-color': ['match', ['get', 'category'], ['hospital', 'emergency_department', 'police', 'fire_station', 'shelter'], C.emergency, C.text2],
        'circle-stroke-color': C.halo, 'circle-stroke-width': 1.5 } },
    { id: 'hb-ov-essential-services-label', type: 'symbol', source: 'hb-ov-essential-services', metadata: meta('essential-services', 'hb-slot-symbols'),
      layout: { ...hidden, ...label('name') }, paint: halo(C.text1) },
    { id: 'hb-ov-repeaters', type: 'circle', source: 'hb-ov-repeaters', metadata: meta('repeaters', 'hb-slot-symbols'), layout: hidden,
      paint: { 'circle-radius': 5, 'circle-color': O.repeater, 'circle-stroke-color': C.halo, 'circle-stroke-width': 1.5,
        'circle-opacity': ['match', ['get', 'status'], 'offline', 0.4, 1] } },
    { id: 'hb-ov-repeaters-label', type: 'symbol', source: 'hb-ov-repeaters', metadata: meta('repeaters', 'hb-slot-symbols'),
      layout: { ...hidden, ...label('callsign'), 'text-field': ['concat', ['get', 'callsign'], '\n', ['to-string', ['get', 'output_mhz']]] }, paint: halo(O.repeater) },
    { id: 'hb-ov-mesh-nodes', type: 'circle', source: 'hb-ov-mesh-nodes', metadata: meta('mesh-nodes', 'hb-slot-symbols'), layout: hidden,
      filter: ['all', ['==', ['get', 'authorized'], true], ['==', ['get', 'public'], true]],
      paint: { 'circle-radius': 4, 'circle-color': O.mesh, 'circle-stroke-color': C.halo, 'circle-stroke-width': 1.2 } },
    { id: 'hb-ov-waypoints', type: 'circle', source: 'hb-ov-waypoints', metadata: meta('waypoints', 'hb-slot-symbols'), layout: hidden,
      paint: { 'circle-radius': 5, 'circle-color': O.waypoint, 'circle-stroke-color': C.halo, 'circle-stroke-width': 2 } },
    { id: 'hb-ov-waypoints-label', type: 'symbol', source: 'hb-ov-waypoints', metadata: meta('waypoints', 'hb-slot-symbols'),
      layout: { ...hidden, ...label('name') }, paint: halo(O.waypoint) },
    { id: 'hb-ov-advisories-label', type: 'symbol', source: 'hb-ov-advisories', metadata: meta('advisories', 'hb-slot-symbols'),
      layout: { ...hidden, ...label('event'), 'text-font': F.bold }, paint: halo(C.emergency) },
  ];
  return { groups: GROUPS, slots: SLOTS, sources, layers };
}

// Insert overlay layers into a style below their slots (used for validation and by the app).
export function attachOverlays(style, defs) {
  const s = JSON.parse(JSON.stringify(style));
  Object.assign(s.sources, defs.sources);
  for (const l of defs.layers) {
    const i = s.layers.findIndex((x) => x.id === l.metadata['homebase:slot']);
    if (i < 0) throw new Error(`slot ${l.metadata['homebase:slot']} missing`);
    s.layers.splice(i, 0, l);
  }
  return s;
}

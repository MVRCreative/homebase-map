// Homebase Topographic — edit set for Mapbox Studio (applied via the editor's WebMCP tools).
// Base: Mapbox Outdoors (composite = streets-v8 + terrain-v2 + bathymetry-v2).
// Run in the Studio editor page. Each group is one atomic, validated undo step.
(async () => {
  const tools = await document.modelContext.getTools();
  const x = async (n, a = {}) => { const t = tools.find(v => v.name === n); let r;
    try { r = await document.modelContext.executeTool(t, a); } catch (e) { r = await document.modelContext.executeTool(t, JSON.stringify(a)); }
    return typeof r === 'string' ? r : JSON.stringify(r); };

  // ---------- Design tokens ----------
  const T = {
    land: '#F3F0E5', water: '#B4CED8', waterLine: '#9FBFCC', waterText: '#3E6474',
    forest: '#D3DFC4', scrub: '#DCE3CA', grass: '#E5E8D3', crop: '#EAE9D8', urban: '#DDD9D0',
    building: '#C6C1B6', buildingLine: '#B1AB9E', wetland: '#C8D8CE', park: '#C9D8B8', parkEdge: '#B7CBA3',
    contour: '#A69A7D', contourText: '#857959', admin: '#8A8E82', adminStrong: '#6C7066',
    text1: '#252B2A', text2: '#626860', halo: '#F3F0E5', emergency: '#A33A2E',
    interstate: '#C18A42', usHwy: '#D5AD65', stateHwy: '#E4CA91', primary: '#BDB6A5',
    secondary: '#FFFFFF', residential: '#FFFFFF', unpaved: '#A69B85', rail: '#646963',
    caseMajor: '#8F7650', caseMinor: '#B8B1A0', trail: '#7E6E52', path: '#9A8F78', ferry: '#6F95A6'
  };
  const F = { reg: ['DIN Pro Regular', 'Arial Unicode MS Regular'], med: ['DIN Pro Medium', 'Arial Unicode MS Regular'],
              bold: ['DIN Pro Bold', 'Arial Unicode MS Bold'], ital: ['DIN Pro Italic', 'Arial Unicode MS Regular'] };

  // ---------- Shared expressions ----------
  const shield = ['coalesce', ['get', 'shield'], ''];
  const shieldBeta = ['coalesce', ['get', 'shield_beta'], ''];
  const unpaved = ['==', ['get', 'surface'], 'unpaved'];
  // Route-network color: uses shield where the tiles carry it (z12+), else falls back to road class.
  // Business loops/spurs (e.g. BL I-94, BUS US-23 on city streets) are excluded from the trunk colors.
  const route = (fallbackMinor) => ['case',
    ['match', shield, ['us-interstate', 'us-interstate-duplex', 'us-interstate-truck'], true, false], T.interstate,
    ['match', shield, ['us-highway', 'us-highway-duplex', 'us-highway-alternate', 'us-highway-bypass', 'us-highway-truck'], true, false], T.usHwy,
    ['in', 'us-state', shieldBeta], T.stateHwy,
    ['any', ['in', 'business', shield], ['in', 'business', shieldBeta]], T.primary,
    ['match', ['get', 'class'], ['motorway', 'motorway_link'], T.interstate, ['trunk', 'trunk_link'], T.usHwy,
      ['primary', 'primary_link'], T.primary, fallbackMinor]];
  const minorRoad = (lowZoomTint, from, to) => ['interpolate', ['linear'], ['zoom'],
    from, ['case', unpaved, T.unpaved, lowZoomTint], to, ['case', unpaved, T.unpaved, T.secondary]];
  const caseColor = ['case', unpaved, 'rgba(0,0,0,0)',
    ['match', ['get', 'class'], ['motorway', 'trunk', 'motorway_link', 'trunk_link'], T.caseMajor, ['primary', 'primary_link'], '#9C9584', T.caseMinor]];

  const groups = {};

  groups.landWater = [
    { layerIds: ['land'], property: 'background-color', value: T.land },
    { layerIds: ['land-structure-polygon'], property: 'fill-color', value: T.land },
    { layerIds: ['landcover'], property: 'fill-color', value: ['match', ['get', 'class'], 'wood', T.forest, 'scrub', T.scrub, 'crop', T.crop, 'grass', T.grass, 'snow', '#F7F7F3', T.grass] },
    { layerIds: ['landcover'], property: 'fill-opacity', value: ['interpolate', ['linear'], ['zoom'], 6, 1, 11, 0.7, 13, 0] },
    { layerIds: ['landuse'], property: 'fill-color', value: ['match', ['get', 'class'], 'wood', T.forest, 'scrub', T.scrub, 'agriculture', T.crop, 'park', T.park, 'grass', T.grass,
        'airport', '#E4E1D9', 'cemetery', '#DCE2CE', 'glacier', '#F7F7F3', 'hospital', '#E9DDD6', 'pitch', T.scrub, 'sand', '#ECE6D0', 'rock', '#E2DFD6',
        'school', '#E8E2D4', 'commercial_area', '#E4E0D7', 'residential', T.urban, ['facility', 'industrial'], T.urban, '#E7E4D8'] },
    { layerIds: ['national-park'], property: 'fill-color', value: T.park },
    { layerIds: ['national-park'], property: 'fill-opacity', value: ['interpolate', ['linear'], ['zoom'], 5, 0, 6, 0.55, 12, 0.35] },
    { layerIds: ['national-park_tint-band'], property: 'line-color', value: T.parkEdge },
    { layerIds: ['wetland', 'wetland-pattern'], property: 'fill-color', value: T.wetland },
    { layerIds: ['wetland'], property: 'fill-opacity', value: ['interpolate', ['linear'], ['zoom'], 5, 0.5, 10, 0.7, 14, 0.6] },
    { layerIds: ['wetland-pattern'], property: 'fill-opacity', value: ['interpolate', ['linear'], ['zoom'], 10, 0, 11, 0.6] },
    { layerIds: ['water'], property: 'fill-color', value: T.water },
    { layerIds: ['water-depth'], property: 'fill-color', value: ['interpolate', ['linear'], ['zoom'], 6,
        ['interpolate', ['linear'], ['get', 'min_depth'], 0, 'rgba(180,206,216,0)', 200, 'rgba(150,186,200,0.35)', 7000, 'rgba(130,170,188,0.45)'], 8, 'rgba(180,206,216,0)'] },
    { layerIds: ['waterway'], property: 'line-color', value: T.waterLine },
    { layerIds: ['waterway'], property: 'line-width', value: ['interpolate', ['exponential', 1.3], ['zoom'],
        8, ['match', ['get', 'class'], ['canal', 'river'], 0.6, 0], 10, ['match', ['get', 'class'], ['canal', 'river'], 1, 0.4],
        14, ['match', ['get', 'class'], ['canal', 'river'], 2.5, 1], 20, ['match', ['get', 'class'], ['canal', 'river'], 8, 3]] },
    { layerIds: ['water-shadow', 'waterway-shadow'], property: 'visibility', value: 'none' },
    { layerIds: ['building'], property: 'fill-color', value: T.building },
    { layerIds: ['building'], property: 'fill-outline-color', value: T.buildingLine },
    { layerIds: ['building-underground'], property: 'fill-color', value: T.urban },
  ];

  groups.terrain = [
    // Hillshade: stacked vector bands; per-band alpha tuned so the combined shade lands ~20–30%.
    { layerIds: ['hillshade'], property: 'fill-color', value: ['interpolate', ['linear'], ['zoom'],
        14, ['match', ['get', 'class'], 'shadow', 'hsla(45, 18%, 22%, 0.07)', 'hsla(48, 40%, 98%, 0.12)'],
        16, ['match', ['get', 'class'], 'shadow', 'hsla(45, 18%, 22%, 0)', 'hsla(48, 40%, 98%, 0)']] },
    { layerIds: ['contour-line'], property: 'line-color', value: T.contour },
    { layerIds: ['contour-line'], property: 'line-opacity', value: ['interpolate', ['linear'], ['zoom'], 11, ['match', ['get', 'index'], [5, 10], 0.6, 0.3], 14, ['match', ['get', 'index'], [5, 10], 0.9, 0.55]] },
    { layerIds: ['contour-line'], property: 'line-width', value: ['interpolate', ['linear'], ['zoom'], 11, ['match', ['get', 'index'], [5, 10], 0.8, 0.4], 16, ['match', ['get', 'index'], [5, 10], 1.6, 0.8]] },
    { layerIds: ['contour-label'], property: 'text-color', value: T.contourText },
    { layerIds: ['contour-label'], property: 'text-halo-color', value: T.halo },
    { layerIds: ['contour-label'], property: 'text-font', value: F.reg },
    { layerIds: ['contour-label'], property: 'text-size', value: ['interpolate', ['linear'], ['zoom'], 12, 9, 18, 11] },
  ];

  const majorLayers = ['road-motorway-trunk', 'road-primary', 'road-major-link', 'bridge-motorway-trunk', 'bridge-motorway-trunk-2', 'bridge-primary',
    'bridge-major-link', 'bridge-major-link-2', 'tunnel-motorway-trunk', 'tunnel-primary', 'tunnel-major-link'];
  const minorLayersAll = ['road-secondary-tertiary', 'road-street', 'road-street-low', 'road-minor', 'road-minor-link',
    'bridge-secondary-tertiary', 'bridge-street', 'bridge-street-low', 'bridge-minor', 'bridge-minor-link',
    'tunnel-secondary-tertiary', 'tunnel-street', 'tunnel-street-low', 'tunnel-minor', 'tunnel-minor-link'];
  const caseLayers = ['road-motorway-trunk-case', 'road-major-link-case', 'road-primary-case', 'road-secondary-tertiary-case', 'road-minor-link-case', 'road-street-case', 'road-minor-case',
    'bridge-motorway-trunk-case', 'bridge-motorway-trunk-2-case', 'bridge-major-link-case', 'bridge-major-link-2-case', 'bridge-primary-case', 'bridge-secondary-tertiary-case', 'bridge-minor-link-case', 'bridge-street-case', 'bridge-minor-case',
    'tunnel-motorway-trunk-case', 'tunnel-major-link-case', 'tunnel-primary-case', 'tunnel-secondary-tertiary-case', 'tunnel-minor-link-case', 'tunnel-street-case', 'tunnel-minor-case'];

  groups.roadsColor = [
    { layerIds: majorLayers, property: 'line-color', value: route(T.secondary) },
    { layerIds: ['road-secondary-tertiary', 'bridge-secondary-tertiary', 'tunnel-secondary-tertiary'], property: 'line-color', value: minorRoad('#D8D2C4', 9, 12) },
    { layerIds: ['road-street', 'road-street-low', 'road-minor', 'road-minor-link', 'bridge-street', 'bridge-street-low', 'bridge-minor', 'bridge-minor-link',
        'tunnel-street', 'tunnel-street-low', 'tunnel-minor', 'tunnel-minor-link'], property: 'line-color', value: minorRoad('#DCD7CB', 11, 14) },
    { layerIds: caseLayers, property: 'line-color', value: caseColor },
    { layerIds: ['tunnel-motorway-trunk', 'tunnel-primary', 'tunnel-major-link', 'tunnel-secondary-tertiary', 'tunnel-street', 'tunnel-street-low', 'tunnel-minor', 'tunnel-minor-link'], property: 'line-opacity', value: 0.55 },
  ];
  // Thinner trunk network at national/state zooms so places and boundaries read first.
  const majorW = ['interpolate', ['exponential', 1.5], ['zoom'], 3, ['match', ['get', 'class'], 'motorway', 0.5, 0.3], 6, ['match', ['get', 'class'], 'motorway', 0.9, 0.6],
    9, ['match', ['get', 'class'], 'motorway', 1.8, 1.3], 12, ['match', ['get', 'class'], 'motorway', 3.5, 3], 18, 30, 22, 300];
  const primaryW = ['interpolate', ['exponential', 1.5], ['zoom'], 6, 0.4, 9, 1, 12, 2.5, 18, 28, 22, 280];
  groups.roadsColor.push(
    { layerIds: ['road-motorway-trunk'], property: 'line-width', value: majorW },
    { layerIds: ['road-motorway-trunk-case'], property: 'line-gap-width', value: majorW },
    { layerIds: ['road-primary'], property: 'line-width', value: primaryW },
    { layerIds: ['road-primary-case'], property: 'line-gap-width', value: primaryW },
    // Outdoors draws a 1px casing at every zoom, which triples apparent highway weight nationally; fade it in from z5.
    { layerIds: ['road-motorway-trunk-case', 'road-primary-case', 'bridge-motorway-trunk-case', 'bridge-primary-case', 'tunnel-motorway-trunk-case', 'tunnel-primary-case'],
      property: 'line-width', value: ['interpolate', ['exponential', 1.5], ['zoom'], 5, 0, 8, 0.3, 12, 0.8, 14, 1, 22, 2] });
  // Unpaved roads: a data-driven line-dasharray passes validation but throws
  // "interpolationFactor is not a function" in Studio's GL JS, so unpaved roads get their own dashed layer instead.
  // road-minor  -> all unpaved (tracks + unpaved secondary/tertiary/street), constant dash, z13+
  // road-construction -> repurposed for service roads (z14+); construction roads are no longer drawn
  // road-secondary-tertiary / road-street -> paved only from z13 (below z13 unpaved shows as solid tan)
  const base = [['match', ['get', 'structure'], ['none', 'ford'], true, false], ['==', ['geometry-type'], 'LineString']];
  const filters = {
    'road-minor': ['all', ['any', ['==', ['get', 'class'], 'track'], ['all', ['match', ['get', 'class'], ['secondary', 'tertiary', 'street', 'street_limited'], true, false], unpaved]], ...base],
    'road-secondary-tertiary': ['all', ['match', ['get', 'class'], ['secondary', 'tertiary'], true, false], ['step', ['zoom'], true, 13, ['!', unpaved]], ...base],
    'road-street': ['all', ['match', ['get', 'class'], ['street', 'street_limited'], true, false], ['step', ['zoom'], true, 13, ['!', unpaved]], ...base],
    'road-construction': ['all', ['==', ['get', 'class'], 'service'], ...base],
    'road-minor-case': ['all', ['==', ['get', 'class'], 'service'], ['step', ['zoom'], false, 14, true], ...base],
  };
  groups.roadsUnpaved = [
    { layerIds: ['road-minor'], property: 'line-color', value: T.unpaved },
    { layerIds: ['road-minor'], property: 'line-width', value: ['interpolate', ['exponential', 1.5], ['zoom'], 13, 1, 16, 2.5, 18, 5, 22, 40] },
    { layerIds: ['road-minor'], property: 'line-dasharray', value: ['literal', [3, 1.5]] },
    { layerIds: ['road-construction'], property: 'line-dasharray', value: null },
    { layerIds: ['road-construction'], property: 'line-color', value: T.residential },
    { layerIds: ['road-construction'], property: 'line-width', value: ['interpolate', ['exponential', 1.5], ['zoom'], 14, 1, 18, 10, 22, 100] },
  ];

  groups.railTrails = [
    { layerIds: ['road-rail', 'bridge-rail', 'road-rail-tracks', 'bridge-rail-tracks'], property: 'line-color', value: T.rail },
    { layerIds: ['road-rail', 'bridge-rail'], property: 'line-width', value: ['interpolate', ['exponential', 1.5], ['zoom'], 13, 0.8, 20, 2] },
    { layerIds: ['road-rail-tracks', 'bridge-rail-tracks'], property: 'line-width', value: ['interpolate', ['exponential', 1.5], ['zoom'], 13, 3.5, 20, 8] },
    { layerIds: ['road-rail-tracks', 'bridge-rail-tracks'], property: 'line-dasharray', value: ['literal', [0.12, 8]] },
    { layerIds: ['road-path-trail', 'bridge-path-trail', 'tunnel-path-trail'], property: 'line-color', value: T.trail },
    { layerIds: ['road-path', 'road-path-cycleway-piste', 'road-pedestrian', 'road-steps', 'bridge-path', 'bridge-path-cycleway-piste', 'bridge-pedestrian', 'bridge-steps',
        'tunnel-path', 'tunnel-path-cycleway-piste', 'tunnel-pedestrian', 'tunnel-steps'], property: 'line-color', value: T.path },
    { layerIds: ['road-path-bg', 'bridge-path-bg', 'road-steps-bg', 'bridge-steps-bg'], property: 'line-color', value: 'rgba(255,255,255,0.55)' },
    { layerIds: ['ferry', 'ferry-auto'], property: 'line-color', value: T.ferry },
    { layerIds: ['golf-hole-line', 'golf-hole-label', 'building-entrance'], property: 'visibility', value: 'none' },
  ];

  groups.roadLabels = [
    { layerIds: ['road-label'], property: 'text-color', value: ['match', ['get', 'class'], ['motorway', 'trunk', 'primary'], T.text1, T.text2] },
    { layerIds: ['road-label'], property: 'text-halo-color', value: ['match', ['get', 'class'], ['motorway', 'trunk', 'primary'], T.halo, '#FFFFFF'] },
    { layerIds: ['road-label'], property: 'text-halo-width', value: 1.2 },
    { layerIds: ['road-label'], property: 'text-halo-blur', value: 0 },
    { layerIds: ['road-label'], property: 'text-font', value: ['match', ['get', 'class'], ['motorway', 'trunk', 'primary', 'secondary'], ['literal', F.med], ['literal', F.reg]] },
    { layerIds: ['road-label'], property: 'text-size', value: ['interpolate', ['linear'], ['zoom'],
        10, ['match', ['get', 'class'], ['motorway', 'trunk', 'primary', 'secondary', 'tertiary'], 9.5, 8.5],
        14, ['match', ['get', 'class'], ['motorway', 'trunk', 'primary', 'secondary', 'tertiary'], 11, 10],
        18, ['match', ['get', 'class'], ['motorway', 'trunk', 'primary', 'secondary', 'tertiary'], 14, 13]] },
    { layerIds: ['road-number-shield'], property: 'text-font', value: F.bold },
    { layerIds: ['path-pedestrian-label', 'ferry-aerialway-label'], property: 'text-color', value: T.text2 },
    { layerIds: ['path-pedestrian-label', 'ferry-aerialway-label'], property: 'text-halo-color', value: T.halo },
  ];

  groups.admin = [
    { layerIds: ['admin-0-boundary', 'admin-0-boundary-disputed'], property: 'line-color', value: T.adminStrong },
    { layerIds: ['admin-0-boundary'], property: 'line-width', value: ['interpolate', ['linear'], ['zoom'], 3, 0.8, 8, 1.8, 14, 3] },
    { layerIds: ['admin-0-boundary'], property: 'line-dasharray', value: ['literal', [6, 2, 1, 2]] },
    { layerIds: ['admin-0-boundary-bg'], property: 'line-color', value: 'rgba(138,142,130,0.18)' },
    { layerIds: ['admin-1-boundary'], property: 'line-color', value: T.admin },
    { layerIds: ['admin-1-boundary'], property: 'line-width', value: ['interpolate', ['linear'], ['zoom'], 3, 0.6, 8, 1.4, 14, 2.2] },
    { layerIds: ['admin-1-boundary'], property: 'line-dasharray', value: ['literal', [5, 2]] },
    // admin-1-boundary-bg (a decorative halo in Outdoors, minzoom 7) is repurposed below as the county line.
    { layerIds: ['admin-1-boundary-bg'], property: 'line-color', value: T.admin },
    { layerIds: ['admin-1-boundary-bg'], property: 'line-width', value: ['interpolate', ['linear'], ['zoom'], 7, 0.6, 10, 0.9, 14, 1.4] },
    { layerIds: ['admin-1-boundary-bg'], property: 'line-opacity', value: ['interpolate', ['linear'], ['zoom'], 7, 0, 7.5, 0.75, 12, 0.85] },
    { layerIds: ['admin-1-boundary-bg'], property: 'line-blur', value: 0 },
    { layerIds: ['admin-1-boundary-bg'], property: 'line-dasharray', value: ['literal', [3, 2]] },
  ];
  const countyFilter = ['all', ['==', ['get', 'admin_level'], 2], ['==', ['get', 'maritime'], 'false'], ['match', ['get', 'worldview'], ['all', 'US'], true, false]];

  const majorRank = 8; // symbolrank below this = major city
  groups.placeLabels = [
    { layerIds: ['continent-label', 'country-label'], property: 'text-color', value: T.text1 },
    { layerIds: ['state-label'], property: 'text-color', value: '#4A504C' },
    { layerIds: ['state-label'], property: 'text-opacity', value: 0.85 },
    { layerIds: ['state-label'], property: 'text-size', value: ['interpolate', ['linear'], ['zoom'], 3, 10, 5, 15, 7, 20, 9, 24] },
    { layerIds: ['state-label'], property: 'text-letter-spacing', value: 0.12 },
    { layerIds: ['settlement-major-label'], property: 'text-font', value: ['step', ['get', 'symbolrank'], ['literal', F.bold], majorRank, ['literal', F.med]] },
    { layerIds: ['settlement-major-label'], property: 'text-size', value: ['interpolate', ['linear'], ['zoom'],
        4, ['step', ['get', 'symbolrank'], 13, majorRank, 11], 8, ['step', ['get', 'symbolrank'], 18, majorRank, 14, 11, 12],
        12, ['step', ['get', 'symbolrank'], 20, majorRank, 16, 11, 14], 16, ['step', ['get', 'symbolrank'], 22, majorRank, 18, 11, 16]] },
    { layerIds: ['settlement-minor-label'], property: 'text-font', value: ['step', ['get', 'symbolrank'], ['literal', F.med], 13, ['literal', F.reg]] },
    { layerIds: ['settlement-minor-label'], property: 'text-size', value: ['interpolate', ['linear'], ['zoom'],
        6, ['step', ['get', 'symbolrank'], 12, 11, 11, 13, 10], 10, ['step', ['get', 'symbolrank'], 13, 11, 12, 13, 11],
        14, ['step', ['get', 'symbolrank'], 16, 11, 14, 13, 13]] },
    { layerIds: ['settlement-major-label'], property: 'text-color', value: T.text1 },
    { layerIds: ['settlement-minor-label'], property: 'text-color', value: ['step', ['get', 'symbolrank'], T.text1, 13, T.text2] },
    { layerIds: ['settlement-subdivision-label'], property: 'text-color', value: T.text2 },
    { layerIds: ['airport-label', 'transit-label', 'natural-point-label', 'natural-line-label', 'block-number-label', 'building-number-label'], property: 'text-color', value: T.text2 },
    { layerIds: ['continent-label', 'country-label', 'state-label', 'settlement-major-label', 'settlement-minor-label', 'settlement-subdivision-label',
        'airport-label', 'transit-label', 'natural-point-label', 'natural-line-label', 'block-number-label', 'building-number-label'], property: 'text-halo-color', value: T.halo },
    { layerIds: ['state-label', 'settlement-major-label', 'settlement-minor-label', 'settlement-subdivision-label', 'airport-label', 'natural-point-label', 'natural-line-label'], property: 'text-halo-width', value: 1.4 },
    { layerIds: ['settlement-major-label', 'settlement-minor-label', 'settlement-subdivision-label', 'natural-point-label'], property: 'text-halo-blur', value: 0.3 },
    { layerIds: ['water-point-label', 'water-line-label', 'waterway-label'], property: 'text-color', value: T.waterText },
    { layerIds: ['water-point-label', 'water-line-label', 'waterway-label'], property: 'text-halo-color', value: 'rgba(180,206,216,0.7)' },
    { layerIds: ['water-point-label', 'water-line-label', 'waterway-label'], property: 'text-font', value: F.ital },
    { layerIds: ['waterway-label'], property: 'text-size', value: ['interpolate', ['linear'], ['zoom'], 13, 11, 18, 14] },
  ];

  const keepMaki = ['hospital', 'doctor', 'police', 'fire-station', 'shelter', 'pharmacy', 'grocery', 'fuel', 'charging-station', 'drinking-water',
    'water', 'airport', 'airfield', 'heliport', 'campsite', 'park', 'picnic-site', 'toilet', 'town-hall', 'information'];
  const poiKeep = ['any', ['match', ['get', 'maki'], keepMaki, true, false], ['match', ['get', 'type'], ['Trailhead', 'Trail Head', 'Ranger Station'], true, false]];
  const poiDensity = ['<=', ['get', 'filterrank'], ['+', ['step', ['zoom'], 0, 16, 1, 17, 2],
    ['match', ['get', 'class'], 'food_and_drink_stores', 3, 'historic', 3, 'landmark', 3, 'medical', 3, 'motorist', 3, 'park_like', 4, 'sport_and_leisure', 4, 'visitor_amenities', 4, 2]]];
  const emergency = ['match', ['get', 'maki'], ['hospital', 'police', 'fire-station', 'shelter'], true, false];
  groups.poi = [
    { layerIds: ['poi-label'], property: 'text-color', value: ['case', emergency, T.emergency, T.text2] },
    { layerIds: ['poi-label'], property: 'text-halo-color', value: T.halo },
    { layerIds: ['poi-label'], property: 'text-halo-width', value: 1.2 },
    { layerIds: ['poi-label'], property: 'text-font', value: ['case', emergency, ['literal', F.bold], ['literal', F.med]] },
    { layerIds: ['poi-label'], property: 'text-size', value: ['interpolate', ['linear'], ['zoom'], 12, 10, 16, 11.5, 18, 12.5] },
  ];

  const log = [];
  const set = async (name, updates) => { const r = await x('set_layer_properties', { updates }); log.push(name + ': ' + r.slice(0, 220)); return r; };
  for (const name of ['landWater', 'terrain', 'roadsColor', 'roadsUnpaved', 'railTrails', 'roadLabels', 'admin', 'placeLabels', 'poi']) await set(name, groups[name]);
  for (const [id, f] of Object.entries(filters)) log.push(id + ' filter: ' + (await x('set_layer_filter', { layerIds: [id], filter: f })).slice(0, 120));
  log.push('countyFilter: ' + (await x('set_layer_filter', { layerIds: ['admin-1-boundary-bg'], filter: countyFilter })).slice(0, 200));
  log.push('poiFilter: ' + (await x('set_layer_filter', { layerIds: ['poi-label'], filter: ['all', poiDensity, poiKeep] })).slice(0, 200));
  log.push('fog: ' + (await x('set_root_property', { property: 'fog', values: { range: [1, 20], color: T.land, 'high-color': '#E3E6E1', 'space-color': '#ECEAE2', 'horizon-blend': 0.02, 'star-intensity': 0 } })).slice(0, 120));
  return log.join('\n');
})()

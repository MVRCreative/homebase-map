// Controls for the local design editor. Every path is a key in design/tokens.json.
// design/homebase.mjs reads those keys when it builds the style. The editor does not
// keep a second style.

export const FONT_WEIGHTS = [
  { value: 'regular', label: 'Regular' },
  { value: 'medium', label: 'Medium' },
  { value: 'bold', label: 'Bold' },
  { value: 'italic', label: 'Italic' },
];

const width = (id) => ({
  type: 'number', label: 'Line width', path: `line.${id}.width`, min: 0.25, max: 4, step: 0.05,
  title: '1 keeps the approved width at every zoom. Higher values thicken the whole curve.',
});
const casingWidth = (id) => ({
  type: 'number', label: 'Casing width', path: `line.${id}.casingWidth`, min: 0.25, max: 4, step: 0.05,
  title: '1 keeps the approved casing.',
});
const opacity = (id) => ({ type: 'number', label: 'Opacity', path: `line.${id}.opacity`, min: 0, max: 1, step: 0.05 });
const zooms = (group, id) => [
  { type: 'number', label: 'Minimum zoom', path: `${group}.${id}.minzoom`, min: 0, max: 22, step: 0.5 },
  { type: 'number', label: 'Maximum zoom', path: `${group}.${id}.maxzoom`, min: 1, max: 24, step: 0.5 },
];

function road(id, title, color, casing) {
  const controls = [
    { type: 'boolean', label: 'Visible', path: `line.${id}.visible` },
    { type: 'color', label: 'Color', path: color },
    width(id),
  ];
  if (casing) controls.push({ type: 'color', label: 'Casing color', path: casing }, casingWidth(id));
  controls.push(opacity(id), ...zooms('line', id));
  return { id, title, controls };
}

function typeRole(id, title, sizePath) {
  return {
    id,
    title,
    controls: [
      { type: 'select', label: 'Weight', path: `label.${id}.font`, options: FONT_WEIGHTS },
      { type: 'number', label: 'Size', path: sizePath, min: 8, max: 36, step: 0.5 },
      { type: 'color', label: 'Color', path: `label.${id}.color` },
      { type: 'text', label: 'Halo color', path: `label.${id}.halo` },
      { type: 'number', label: 'Halo width', path: `label.${id}.haloWidth`, min: 0, max: 4, step: 0.1 },
      ...zooms('label', id),
    ],
  };
}

function boundary(id, title, color) {
  return {
    id,
    title,
    controls: [
      { type: 'boolean', label: 'Visible', path: `boundary.${id}.visible` },
      { type: 'color', label: 'Color', path: color },
      { type: 'number', label: 'Line width', path: `boundary.${id}.width`, min: 0.25, max: 4, step: 0.05, title: '1 keeps the approved width.' },
      { type: 'number', label: 'Opacity', path: `boundary.${id}.opacity`, min: 0, max: 1, step: 0.05 },
      ...zooms('boundary', id),
    ],
  };
}

function grid(id, title, extra = []) {
  return {
    id,
    title,
    controls: [
      { type: 'color', label: 'Line color', path: `color.grid.${id}` },
      { type: 'number', label: 'Line width', path: `grid.${id}.width`, min: 0.25, max: 4, step: 0.05, title: '1 keeps the approved width.' },
      { type: 'number', label: 'Opacity', path: `grid.${id}.opacity`, min: 0, max: 1, step: 0.05 },
      { type: 'number', label: 'Label size', path: `grid.${id}.labelSize`, min: 8, max: 24, step: 0.5 },
      ...extra,
    ],
  };
}

export const EDITOR_SECTIONS = [
  {
    id: 'terrain',
    title: 'Terrain',
    controls: [
      { type: 'color', label: 'Land background', path: 'color.land' },
      { type: 'color', label: 'Forest', path: 'color.forest' },
      { type: 'color', label: 'Grassland', path: 'color.grassland' },
      { type: 'color', label: 'Urban land', path: 'color.urban' },
      { type: 'color', label: 'Water', path: 'color.water' },
      { type: 'number', label: 'Hillshade intensity', path: 'terrain.hillshade', min: 0, max: 2, step: 0.05, title: '1 keeps the approved hillshade.' },
      { type: 'color', label: 'Building fill', path: 'color.building' },
      { type: 'number', label: 'Building opacity', path: 'terrain.buildingOpacity', min: 0, max: 1, step: 0.05 },
    ],
  },
  {
    id: 'transportation',
    title: 'Transportation',
    note: 'County roads use the secondary and tertiary classes. The basemap has no separate county-road attribute. Interstate and US highways share a layer; width and zoom still follow each class.',
    groups: [
      road('interstate', 'Interstate highways', 'color.road.interstate', 'color.road.caseInterstate'),
      road('usHighway', 'US highways', 'color.road.usHighway', 'color.road.caseUs'),
      road('stateHighway', 'State highways', 'color.road.stateHighway', 'color.road.caseState'),
      road('county', 'County roads', 'color.road.county', 'color.road.caseCounty'),
      road('primary', 'Primary roads', 'color.road.primary', 'color.road.casePrimary'),
      road('residential', 'Residential roads', 'color.road.residential', 'color.road.caseResidential'),
      road('unpaved', 'Unpaved roads', 'color.road.unpaved'),
      road('rail', 'Railroads', 'color.rail'),
      road('trail', 'Trails', 'color.trail'),
    ],
  },
  {
    id: 'topography',
    title: 'Topography',
    controls: [
      { type: 'color', label: 'Minor contour color', path: 'color.contour' },
      { type: 'number', label: 'Minor contour width', path: 'contour.minorWidth', min: 0.25, max: 4, step: 0.05, title: '1 keeps the approved width.' },
      { type: 'color', label: 'Major contour color', path: 'color.contourIndex' },
      { type: 'number', label: 'Major contour width', path: 'contour.majorWidth', min: 0.25, max: 4, step: 0.05, title: '1 keeps the approved width.' },
      { type: 'number', label: 'Contour opacity', path: 'contour.opacity', min: 0, max: 1, step: 0.05 },
      { type: 'boolean', label: 'Contour labels', path: 'contour.labels' },
      { type: 'boolean', label: 'Elevation labels on peaks', path: 'label.elevation.visible', title: 'Peak names stay either way. This adds the height in feet.' },
    ],
  },
  {
    id: 'typography',
    title: 'Typography',
    note: 'Labels use DIN Pro. That is the font family served with the basemap glyphs. Weight selects Regular, Medium, Bold, or Italic.',
    groups: [
      typeRole('country', 'Countries', 'size.country'),
      typeRole('state', 'States', 'size.state'),
      typeRole('county', 'Counties', 'size.county'),
      typeRole('city', 'Cities', 'size.city'),
      typeRole('town', 'Towns', 'size.town'),
      typeRole('village', 'Villages', 'size.village'),
      typeRole('street', 'Streets', 'size.localRoad'),
      typeRole('highway', 'Highways', 'size.highway'),
      typeRole('feature', 'Geographic features', 'size.feature'),
      typeRole('waterway', 'Waterways', 'size.water'),
      typeRole('elevation', 'Elevation labels', 'size.contour'),
    ],
  },
  {
    id: 'boundaries',
    title: 'Boundaries',
    note: 'Township limits share the municipal line. The township control sets the Census name labels.',
    groups: [
      boundary('international', 'International', 'color.boundary.international'),
      boundary('state', 'State', 'color.boundary.state'),
      boundary('county', 'County', 'color.boundary.county'),
      boundary('municipal', 'Municipal', 'color.boundary.municipal'),
      boundary('township', 'Township', 'color.boundary.township'),
    ],
  },
  {
    id: 'grids',
    title: 'Coordinate grids',
    note: 'Spacing 0 keeps the automatic interval for the zoom. Grids stay off until a review toggle enables them.',
    groups: [
      grid('imperial', 'Mile grid', [
        { type: 'select', label: 'Spacing', path: 'grid.imperial.spacing', options: [0, 0.25, 0.5, 1, 5, 10, 25, 50].map((value) => ({ value, label: value === 0 ? 'Automatic' : `${value} mi` })) },
      ]),
      grid('usng', 'USNG / MGRS', [
        { type: 'select', label: 'Spacing', path: 'grid.usng.spacing', options: [0, 1000, 10000, 100000].map((value) => ({ value, label: value === 0 ? 'Automatic' : `${value / 1000} km` })) },
        { type: 'select', label: 'Label format', path: 'grid.usng.labelFormat', options: [{ value: 'usng', label: 'USNG' }, { value: 'mgrs', label: 'MGRS' }] },
      ]),
      grid('latlon', 'Latitude / longitude', [
        { type: 'select', label: 'Spacing', path: 'grid.latlon.spacing', options: [0, 1, 2.5, 7.5, 15, 30, 60, 300, 600].map((value) => ({ value, label: value === 0 ? 'Automatic' : `${value}′` })) },
      ]),
    ],
  },
  {
    id: 'poi',
    title: 'Points of interest',
    note: 'Shops, restaurants, and other commercial points stay off. These switches are the designed set.',
    controls: [
      ['hospital', 'Hospitals'],
      ['police', 'Police stations'],
      ['fire', 'Fire stations'],
      ['shelter', 'Emergency shelters'],
      ['fuel', 'Fuel stations'],
      ['grocery', 'Grocery stores'],
      ['pharmacy', 'Pharmacies'],
      ['airport', 'Airports'],
      ['campground', 'Campgrounds'],
      ['park', 'Parks'],
      ['trailhead', 'Trailheads'],
    ].map(([id, label]) => ({ type: 'boolean', label, path: `poi.${id}` })),
  },
];

export function editorControls() {
  const controls = [];
  for (const section of EDITOR_SECTIONS) {
    for (const control of section.controls || []) controls.push(control);
    for (const group of section.groups || []) for (const control of group.controls) controls.push(control);
  }
  return controls;
}

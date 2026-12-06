// Essential-service categories. Symbols are letters so they do not depend on a new sprite.
// Basemap maki names are the classes hidden while the imported category is on, so the same
// place is not drawn twice.

export const SERVICE_CATEGORIES = [
  { id: 'hospital', label: 'Hospitals', color: '#A33A2E', glyph: 'H', maki: 'hospital' },
  { id: 'police', label: 'Police stations', color: '#2F5D78', glyph: 'P', maki: 'police' },
  { id: 'fire', label: 'Fire stations', color: '#C4554A', glyph: 'F', maki: 'fire-station' },
  { id: 'shelter', label: 'Emergency shelters', color: '#8A5A2A', glyph: 'S', maki: 'shelter' },
  { id: 'pharmacy', label: 'Pharmacies', color: '#3E6B4F', glyph: 'Rx', maki: 'pharmacy' },
  { id: 'grocery', label: 'Grocery stores', color: '#5C6B3E', glyph: 'G', maki: 'grocery' },
  { id: 'fuel', label: 'Fuel stations', color: '#8A6A2A', glyph: 'Fl', maki: 'fuel' },
  { id: 'airport', label: 'Airports', color: '#1F4A63', glyph: 'A', maki: '' },
  { id: 'campground', label: 'Campgrounds', color: '#6B5A3E', glyph: 'C', maki: 'campsite' },
];

const IDS = new Set(SERVICE_CATEGORIES.map((item) => item.id));

export function serviceCategory(id) {
  return SERVICE_CATEGORIES.find((item) => item.id === id);
}

export function validServiceFeature(feature) {
  const properties = feature?.properties || {};
  const coordinates = feature?.geometry?.type === 'Point' ? feature.geometry.coordinates : [];
  const longitude = Number(coordinates[0]);
  const latitude = Number(coordinates[1]);
  return IDS.has(properties.category)
    && Number.isFinite(longitude)
    && Number.isFinite(latitude)
    && longitude >= -180
    && longitude <= 180
    && latitude >= -90
    && latitude <= 90
    && typeof properties.source === 'string'
    && properties.source.length > 0
    && properties.radius_m == null;
}

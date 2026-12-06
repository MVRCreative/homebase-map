// Runtime visibility groups for basemap layers. These do not change the style document.
// Shadows stay out so a toggle cannot turn a deliberately hidden effect back on.

export function runtimeGroup(id) {
  const bare = String(id || '').replace(/^basemap\//, '');
  if (!bare || /shadow/.test(bare)) return null;
  if (['landcover', 'landuse', 'wetland', 'wetland-pattern', 'national-park', 'national-park_tint-band'].includes(bare)) return 'landcover';
  if (['water', 'water-depth', 'waterway', 'waterway-label', 'water-line-label', 'water-point-label'].includes(bare)) return 'water';
  if (/^land-structure|^building/.test(bare)) return 'buildings';
  if (/rail/.test(bare)) return 'rail';
  if (/unpaved|path|trail|steps|cycleway|piste|pedestrian/.test(bare)) return 'trails';
  if (/number-shield|exit-shield|^road-label$|^ferry/.test(bare)) return 'highways';
  if (/motorway|trunk|primary|major-link/.test(bare)) return 'highways';
  if (/secondary|tertiary/.test(bare)) return 'arterials';
  if (/^road-|^bridge-|^tunnel-|oneway/.test(bare)) return 'streets';
  return null;
}

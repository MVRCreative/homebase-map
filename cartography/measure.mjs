// Straight-line distance on the WGS84 authalic sphere. This is not a road distance
// and it is not adjusted for terrain.

const EARTH_M = 6371008.8;
const FEET_PER_METER = 3.280839895013123;
const METERS_PER_MILE = 1609.344;

export function distanceMeters(a, b) {
  const lat1 = a.latitude * Math.PI / 180;
  const lat2 = b.latitude * Math.PI / 180;
  const dLat = lat2 - lat1;
  const dLon = (b.longitude - a.longitude) * Math.PI / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function formatDistance(meters, style = 'short') {
  if (!Number.isFinite(meters) || meters < 0) return style === 'long' ? '— miles' : '—';
  const feet = meters * FEET_PER_METER;
  if (feet < 1000) {
    const rounded = Math.round(feet);
    if (style === 'long') return `${rounded} ${rounded === 1 ? 'foot' : 'feet'}`;
    return `${rounded} ft`;
  }
  const miles = meters / METERS_PER_MILE;
  const text = miles.toFixed(1);
  if (style === 'long') return `${text} miles`;
  return `${text} mi`;
}

export function midpoint(a, b) {
  return {
    longitude: (a.longitude + b.longitude) / 2,
    latitude: (a.latitude + b.latitude) / 2,
  };
}

function renumber(sequence) {
  return {
    ...sequence,
    points: sequence.points.map((point, index) => ({
      ...point,
      number: index + 1,
      name: point.autoName ? `Waypoint ${index + 1}` : point.name,
    })),
  };
}

export function createSequence(name = 'Route') {
  return { id: `seq_${crypto.randomUUID()}`, name, visible: true, points: [] };
}

export function addPoint(sequence, longitude, latitude, index = sequence.points.length) {
  const point = {
    id: `wp_${crypto.randomUUID()}`,
    name: `Waypoint ${index + 1}`,
    longitude,
    latitude,
    number: index + 1,
    autoName: true,
  };
  const points = sequence.points.slice();
  points.splice(index, 0, point);
  return renumber({ ...sequence, points });
}

export function removePoint(sequence, id) {
  return renumber({ ...sequence, points: sequence.points.filter((point) => point.id !== id) });
}

export function movePoint(sequence, id, longitude, latitude) {
  return {
    ...sequence,
    points: sequence.points.map((point) => (point.id === id ? { ...point, longitude, latitude } : point)),
  };
}

export function renamePoint(sequence, id, name) {
  const trimmed = String(name || '').trim();
  if (!trimmed) return sequence;
  return {
    ...sequence,
    points: sequence.points.map((point) => (point.id === id ? { ...point, name: trimmed, autoName: false } : point)),
  };
}

export function renameSequence(sequence, name) {
  const trimmed = String(name || '').trim();
  if (!trimmed) return sequence;
  return { ...sequence, name: trimmed };
}

export function sequenceMetrics(sequence) {
  const segments = [];
  let totalMeters = 0;
  for (let index = 1; index < sequence.points.length; index += 1) {
    const meters = distanceMeters(sequence.points[index - 1], sequence.points[index]);
    totalMeters += meters;
    segments.push({ from: index - 1, to: index, meters });
  }
  return { segments, totalMeters };
}

export function sequencesToGeoJSON(sequences) {
  const features = [];
  for (const sequence of sequences) {
    sequence.points.forEach((point, index) => {
      features.push({
        type: 'Feature',
        id: point.id,
        geometry: { type: 'Point', coordinates: [point.longitude, point.latitude] },
        properties: {
          id: point.id,
          name: point.name,
          index,
          number: point.number,
          sequence_id: sequence.id,
          sequence_name: sequence.name,
          visibility: 'private',
          feature_kind: 'waypoint',
          distance_kind: 'straight-line',
        },
      });
    });
    if (sequence.points.length >= 2) {
      const metrics = sequenceMetrics(sequence);
      features.push({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: sequence.points.map((point) => [point.longitude, point.latitude]) },
        properties: {
          sequence_id: sequence.id,
          sequence_name: sequence.name,
          feature_kind: 'waypoint-path',
          distance_m: metrics.totalMeters,
          distance_kind: 'straight-line',
          visibility: 'private',
        },
      });
    }
  }
  return { type: 'FeatureCollection', features };
}

export function sequencesFromGeoJSON(collection) {
  const groups = new Map();
  for (const feature of collection?.features || []) {
    if (feature?.geometry?.type !== 'Point') continue;
    const [longitude, latitude] = feature.geometry.coordinates || [];
    if (!Number.isFinite(Number(longitude)) || !Number.isFinite(Number(latitude))) continue;
    const properties = feature.properties || {};
    const sequenceId = String(properties.sequence_id || properties.notes?.split?.('#')?.[0] || 'imported');
    if (!groups.has(sequenceId)) {
      groups.set(sequenceId, {
        id: sequenceId,
        name: String(properties.sequence_name || properties.description || 'Imported'),
        visible: properties.visible !== false,
        points: [],
      });
    }
    const sequence = groups.get(sequenceId);
    sequence.points.push({
      id: String(properties.id || feature.id || `wp_${crypto.randomUUID()}`),
      name: String(properties.name || `Waypoint ${sequence.points.length + 1}`),
      longitude: Number(longitude),
      latitude: Number(latitude),
      number: Number.isFinite(Number(properties.index)) ? Number(properties.index) : sequence.points.length,
      autoName: false,
    });
  }
  return [...groups.values()].map((sequence) => {
    const points = sequence.points.slice().sort((a, b) => a.number - b.number)
      .map((point, index) => ({ ...point, number: index + 1 }));
    return { ...sequence, points };
  }).filter((sequence) => sequence.points.length);
}

export function waypointRecords(sequences) {
  const records = [];
  for (const sequence of sequences) {
    sequence.points.forEach((point, index) => {
      records.push({
        id: point.id,
        name: point.name,
        category: 'general',
        latitude: point.latitude,
        longitude: point.longitude,
        icon: 'flag',
        description: sequence.name,
        notes: `${sequence.id}#${index}`,
      });
    });
  }
  return records;
}

export function historyStart(present) {
  return { past: [], present, future: [] };
}

export function historyCommit(history, present) {
  return { past: [...history.past, history.present].slice(-80), present, future: [] };
}

export function historyUndo(history) {
  if (!history.past.length) return history;
  return {
    past: history.past.slice(0, -1),
    present: history.past[history.past.length - 1],
    future: [history.present, ...history.future],
  };
}

export function historyRedo(history) {
  if (!history.future.length) return history;
  return {
    past: [...history.past, history.present],
    present: history.future[0],
    future: history.future.slice(1),
  };
}

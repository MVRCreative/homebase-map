// Cursor coordinates. USNG spacing is the civilian reading of the same MGRS grid square.
// The package is CommonJS in Node and named ESM in the browser, so either shape is accepted.
import * as mgrsModule from 'mgrs';

const toGrid = mgrsModule.forward ?? mgrsModule.default?.forward;

function toDms(value, positive, negative) {
  const hemisphere = value >= 0 ? positive : negative;
  const absolute = Math.abs(value);
  const degrees = Math.floor(absolute);
  const minutesFull = (absolute - degrees) * 60;
  const minutes = Math.floor(minutesFull);
  const seconds = (minutesFull - minutes) * 60;
  return `${degrees}° ${String(minutes).padStart(2, '0')}′ ${seconds.toFixed(1).padStart(4, '0')}″ ${hemisphere}`;
}

function spaceGrid(value) {
  const match = /^(\d{1,2}[A-Z])([A-Z]{2})(\d+)$/.exec(value);
  if (!match || match[3].length % 2 !== 0) return value;
  const half = match[3].length / 2;
  return `${match[1]} ${match[2]} ${match[3].slice(0, half)} ${match[3].slice(half)}`;
}

export function formatCoordinate(longitude, latitude, format) {
  if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) {
    return { latitude: '—', longitude: '—', pair: '—' };
  }
  if (format === 'dms') {
    const latitudeText = toDms(latitude, 'N', 'S');
    const longitudeText = toDms(longitude, 'E', 'W');
    return { latitude: latitudeText, longitude: longitudeText, pair: `${latitudeText}, ${longitudeText}` };
  }
  if (format === 'usng') {
    let grid = '—';
    try {
      grid = spaceGrid(toGrid([longitude, latitude], 5));
    } catch {
      grid = '—';
    }
    return { latitude: grid, longitude: grid, pair: grid };
  }
  const latitudeText = `${Math.abs(latitude).toFixed(5)}° ${latitude >= 0 ? 'N' : 'S'}`;
  const longitudeText = `${Math.abs(longitude).toFixed(5)}° ${longitude >= 0 ? 'E' : 'W'}`;
  return { latitude: latitudeText, longitude: longitudeText, pair: `${latitudeText}, ${longitudeText}` };
}

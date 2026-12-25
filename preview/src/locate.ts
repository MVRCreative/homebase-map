export interface LocateFix {
  latitude: number;
  longitude: number;
  accuracy_m: number;
  at: number;
}

const WATCH_OPTIONS: PositionOptions = { enableHighAccuracy: true, maximumAge: 2000, timeout: 15000 };
const REFRESH_MS = 4000;

let refreshTimer = 0;

export function geolocationAvailable(): boolean {
  return typeof navigator !== 'undefined' && !!navigator.geolocation && window.isSecureContext;
}

function readFix(position: GeolocationPosition): LocateFix {
  return {
    latitude: position.coords.latitude,
    longitude: position.coords.longitude,
    accuracy_m: position.coords.accuracy,
    at: position.timestamp || Date.now(),
  };
}

export function startWatch(handlers: {
  onFix: (fix: LocateFix) => void;
  onError: (message: string) => void;
}): number | null {
  stopWatch(null);
  if (!geolocationAvailable()) {
    handlers.onError(window.isSecureContext
      ? 'This browser cannot share location.'
      : 'Location needs HTTPS or localhost.');
    return null;
  }
  const watchId = navigator.geolocation.watchPosition(
    (position) => handlers.onFix(readFix(position)),
    (error) => {
      handlers.onError(error.message || 'Location permission was denied.');
    },
    WATCH_OPTIONS,
  );
  refreshTimer = window.setInterval(() => {
    navigator.geolocation.getCurrentPosition(
      (position) => handlers.onFix(readFix(position)),
      () => {
        /* The watch reports permission and hardware errors. */
      },
      WATCH_OPTIONS,
    );
  }, REFRESH_MS);
  return watchId;
}

export function stopWatch(watchId: number | null): void {
  window.clearInterval(refreshTimer);
  refreshTimer = 0;
  if (watchId == null || !navigator.geolocation) return;
  navigator.geolocation.clearWatch(watchId);
}

export async function holdScreen(): Promise<{ release: () => void }> {
  const wake = navigator as Navigator & { wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> } };
  if (!wake.wakeLock) return { release() {} };
  try {
    const lock = await wake.wakeLock.request('screen');
    return { release() { void lock.release(); } };
  } catch {
    return { release() {} };
  }
}

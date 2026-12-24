export interface LocateFix {
  latitude: number;
  longitude: number;
  accuracy_m: number;
  at: number;
}

export function geolocationAvailable(): boolean {
  return typeof navigator !== 'undefined' && !!navigator.geolocation && window.isSecureContext;
}

export function startWatch(handlers: {
  onFix: (fix: LocateFix) => void;
  onError: (message: string) => void;
}): number | null {
  if (!geolocationAvailable()) {
    handlers.onError(window.isSecureContext
      ? 'This browser cannot share location.'
      : 'Location needs HTTPS or localhost.');
    return null;
  }
  return navigator.geolocation.watchPosition(
    (position) => {
      handlers.onFix({
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        accuracy_m: position.coords.accuracy,
        at: position.timestamp || Date.now(),
      });
    },
    (error) => {
      handlers.onError(error.message || 'Location permission was denied.');
    },
    { enableHighAccuracy: true, maximumAge: 2000, timeout: 15000 },
  );
}

export function stopWatch(watchId: number | null): void {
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

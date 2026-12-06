// National Weather Service alert normalization. No alerts are invented here.

export const STALE_AFTER_MS = 15 * 60 * 1000;

export function isStale(fetchedAt, now = Date.now()) {
  const time = Date.parse(fetchedAt || '');
  if (!Number.isFinite(time)) return true;
  return now - time > STALE_AFTER_MS;
}

export function selectAlerts(collection, now = Date.now()) {
  const alerts = [];
  for (const feature of collection?.features || []) {
    const properties = feature?.properties || {};
    const event = text(properties.event);
    if (!event) continue;
    const expires = Date.parse(properties.expires || properties.ends || '');
    if (Number.isFinite(expires) && expires <= now) continue;
    const geometry = polygon(feature.geometry);
    alerts.push({
      id: text(properties.id) || `alert_${alerts.length}`,
      event,
      severity: text(properties.severity) || 'Unknown',
      headline: text(properties.headline) || event,
      sender: text(properties.senderName) || 'National Weather Service',
      sent: text(properties.sent),
      onset: text(properties.onset) || text(properties.effective),
      expires: text(properties.expires),
      area: text(properties.areaDesc),
      geometry,
    });
  }
  return alerts;
}

export function alertCollection(alerts) {
  return {
    type: 'FeatureCollection',
    features: alerts.filter((alert) => alert.geometry).map((alert) => ({
      type: 'Feature',
      id: alert.id,
      geometry: alert.geometry,
      properties: {
        id: alert.id,
        event: alert.event,
        severity: alert.severity,
        headline: alert.headline,
        sender: alert.sender,
        sent: alert.sent,
        onset: alert.onset,
        expires: alert.expires,
      },
    })),
  };
}

function text(value) {
  if (value == null) return undefined;
  const trimmed = String(value).trim();
  return trimmed || undefined;
}

function polygon(geometry) {
  if (!geometry) return null;
  if (geometry.type === 'Polygon' || geometry.type === 'MultiPolygon') return geometry;
  return null;
}

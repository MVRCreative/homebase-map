// Shape-distinct map symbols for the preview. These are original civilian marks.
// They are not a military standard and they are not claimed as one.

const PAPER = '#F3F0E5';
const INK = '#252B2A';

export const SYMBOLS = [
  { id: 'hospital', label: 'Hospital', shape: 'square-cross', group: 'service', minzoom: 9, labelZoom: 12, priority: 10 },
  { id: 'airport', label: 'Airport', shape: 'aircraft', group: 'service', minzoom: 8, labelZoom: 11, priority: 20 },
  { id: 'shelter', label: 'Emergency shelter', shape: 'house', group: 'service', minzoom: 11, labelZoom: 13, priority: 30 },
  { id: 'police', label: 'Police station', shape: 'shield', group: 'service', minzoom: 12, labelZoom: 14, priority: 40 },
  { id: 'fire', label: 'Fire station', shape: 'flame', group: 'service', minzoom: 12, labelZoom: 14, priority: 50 },
  { id: 'campground', label: 'Campground', shape: 'tent', group: 'service', minzoom: 11, labelZoom: 13, priority: 60 },
  { id: 'fuel', label: 'Fuel station', shape: 'droplet', group: 'service', minzoom: 13, labelZoom: 15, priority: 70 },
  { id: 'pharmacy', label: 'Pharmacy', shape: 'circle-cross', group: 'service', minzoom: 14, labelZoom: 15, priority: 80 },
  { id: 'grocery', label: 'Grocery store', shape: 'basket', group: 'service', minzoom: 14, labelZoom: 15, priority: 90 },
  { id: 'noaa_weather', label: 'NOAA Weather Radio', shape: 'radio-waves', group: 'station', minzoom: 6, labelZoom: 9, priority: 25 },
  { id: 'amateur_repeater', label: 'Amateur radio repeater', shape: 'circle-antenna', group: 'station', minzoom: 9, labelZoom: 11, priority: 45 },
  { id: 'gmrs_repeater', label: 'GMRS repeater', shape: 'diamond-antenna', group: 'station', minzoom: 9, labelZoom: 11, priority: 46 },
  { id: 'home', label: 'Personal home station', shape: 'house-antenna', group: 'station', minzoom: 11, labelZoom: 13, priority: 55 },
  { id: 'personal_field', label: 'Personal field station', shape: 'double-circle', group: 'station', minzoom: 11, labelZoom: 13, priority: 56 },
  { id: 'meshtastic', label: 'Authorized mesh node', shape: 'hex-node', group: 'station', minzoom: 12, labelZoom: 14, priority: 65 },
  { id: 'waypoint', label: 'Waypoint', shape: 'diamond-point', group: 'waypoint', minzoom: 0, labelZoom: 0, priority: 1 },
];

const BODIES = {
  hospital: `
    <rect x="5" y="5" width="22" height="22" rx="1.5" fill="#A33A2E" stroke="${PAPER}" stroke-width="2"/>
    <rect x="14" y="8.5" width="4" height="15" fill="${PAPER}"/>
    <rect x="8.5" y="14" width="15" height="4" fill="${PAPER}"/>`,
  police: `
    <path d="M16 4.5 26 8.2 V16.2 C26 22 16 27.5 16 27.5 S6 22 6 16.2 V8.2 Z" fill="#2F5D78" stroke="${PAPER}" stroke-width="2" stroke-linejoin="round"/>
    <path d="M16 10.2 17.6 13.4 H21 L18.3 15.4 L19.4 18.8 16 16.8 12.6 18.8 13.7 15.4 11 13.4 H14.4 Z" fill="${PAPER}"/>`,
  fire: `
    <path d="M16 4.2 C16.4 9 21.5 11 22.2 16.2 C22.8 21.2 19.6 27.2 16 27.2 C12.4 27.2 9.2 21.2 9.8 16.2 C10.4 12.4 13 11.2 13.6 8.2 C14.2 11 15.2 10.2 16 4.2 Z" fill="#A33A2E" stroke="${PAPER}" stroke-width="2" stroke-linejoin="round"/>`,
  shelter: `
    <path d="M16 5.2 27.2 15.2 V26.8 H4.8 V15.2 Z" fill="#8A5A2A" stroke="${PAPER}" stroke-width="2" stroke-linejoin="round"/>
    <path d="M13 26.8 V18.2 H19 V26.8" fill="${PAPER}"/>`,
  pharmacy: `
    <circle cx="16" cy="16" r="11" fill="#3E6B4F" stroke="${PAPER}" stroke-width="2"/>
    <rect x="14.2" y="9" width="3.6" height="14" fill="${PAPER}"/>
    <rect x="9" y="14.2" width="14" height="3.6" fill="${PAPER}"/>`,
  grocery: `
    <path d="M8 12.5 H24 L21.6 26.5 H10.4 Z" fill="#5C6B3E" stroke="${PAPER}" stroke-width="2" stroke-linejoin="round"/>
    <path d="M12 12.5 V9.2 H20 V12.5" fill="none" stroke="${INK}" stroke-width="1.6"/>`,
  fuel: `
    <circle cx="16" cy="16" r="11" fill="${PAPER}" stroke="#8A6A2A" stroke-width="2"/>
    <path d="M16 7.8 C16 7.8 22 14.2 22 18.2 A6 6 0 1 1 10 18.2 C10 14.2 16 7.8 16 7.8 Z" fill="#8A6A2A"/>`,
  airport: `
    <path d="M16 4.2 18.2 13.2 27.2 15.2 18.4 17.4 16.6 27.2 14.6 17.4 4.8 15.2 13.8 13.2 Z" fill="#1F4A63" stroke="${PAPER}" stroke-width="2" stroke-linejoin="round"/>`,
  campground: `
    <path d="M5.5 26.5 16 6.2 26.5 26.5 Z" fill="#6B5A3E" stroke="${PAPER}" stroke-width="2" stroke-linejoin="round"/>
    <path d="M16 26.2 V15" stroke="${PAPER}" stroke-width="1.6"/>`,
  noaa_weather: `
    <rect x="5" y="5" width="22" height="22" rx="4" fill="#1F4A63" stroke="${PAPER}" stroke-width="2"/>
    <path d="M11 20.5 V14" stroke="${PAPER}" stroke-width="1.6" stroke-linecap="round"/>
    <path d="M16 20.5 V11" stroke="${PAPER}" stroke-width="1.6" stroke-linecap="round"/>
    <path d="M21 20.5 V8.5" stroke="${PAPER}" stroke-width="1.6" stroke-linecap="round"/>
    <path d="M9.2 12.2 H12.8 M14.2 9.2 H17.8 M19.2 7 H22.8" stroke="${PAPER}" stroke-width="1.4" stroke-linecap="round"/>`,
  amateur_repeater: `
    <circle cx="16" cy="18.5" r="7.2" fill="${PAPER}" stroke="#2F5D78" stroke-width="2"/>
    <path d="M16 11.2 V4.5 M11.5 7.2 H20.5" stroke="#2F5D78" stroke-width="1.8" stroke-linecap="round"/>`,
  gmrs_repeater: `
    <path d="M16 8.5 24.5 17 16 25.5 7.5 17 Z" fill="${PAPER}" stroke="#3E6B4F" stroke-width="2" stroke-linejoin="round"/>
    <path d="M16 8.5 V3.8 M12.2 6.2 H19.8" stroke="#3E6B4F" stroke-width="1.8" stroke-linecap="round"/>`,
  home: `
    <path d="M7.5 16.5 16 9.2 24.5 16.5 V26.5 H7.5 Z" fill="${PAPER}" stroke="#8A5A2A" stroke-width="2" stroke-linejoin="round"/>
    <path d="M16 9.2 V4.2 M12.4 6.4 H19.6" stroke="#8A5A2A" stroke-width="1.8" stroke-linecap="round"/>`,
  personal_field: `
    <circle cx="16" cy="16" r="10.5" fill="${PAPER}" stroke="#A33A2E" stroke-width="2"/>
    <circle cx="16" cy="16" r="3.4" fill="#A33A2E"/>`,
  meshtastic: `
    <path d="M16 4.8 26 10.4 V21.6 L16 27.2 6 21.6 V10.4 Z" fill="${PAPER}" stroke="#5A4A8A" stroke-width="2" stroke-linejoin="round"/>
    <circle cx="16" cy="16" r="2.3" fill="#5A4A8A"/>
    <circle cx="11.2" cy="13.2" r="1.3" fill="#5A4A8A"/>
    <circle cx="20.8" cy="13.2" r="1.3" fill="#5A4A8A"/>
    <circle cx="16" cy="20.6" r="1.3" fill="#5A4A8A"/>`,
  waypoint: `
    <path d="M16 3.2 28.2 16 16 28.8 3.8 16 Z" fill="${PAPER}" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>
    <circle cx="16" cy="16" r="2.3" fill="${INK}"/>`,
};

export function symbolById(id) {
  return SYMBOLS.find((item) => item.id === id);
}

export function svgMarkup(id) {
  const body = BODIES[id];
  if (!body) throw new Error(`Unknown map symbol ${id}`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">${body}</svg>`;
}

export function symbolUrl(id) {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup(id))}`;
}

export function shownAt(id, zoom) {
  const symbol = symbolById(id);
  return Boolean(symbol) && zoom >= symbol.minzoom;
}

export function labelAt(id, zoom) {
  const symbol = symbolById(id);
  return Boolean(symbol) && zoom >= symbol.labelZoom;
}

export function visibleSymbolIds(zoom, group) {
  return SYMBOLS.filter((symbol) => (group ? symbol.group === group : true) && zoom >= symbol.minzoom).map((symbol) => symbol.id);
}

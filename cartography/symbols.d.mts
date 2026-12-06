export interface MapSymbol {
  id: string;
  label: string;
  shape: string;
  group: string;
  minzoom: number;
  labelZoom: number;
  priority: number;
}

export const SYMBOLS: MapSymbol[];
export function symbolById(id: string): MapSymbol | undefined;
export function svgMarkup(id: string): string;
export function symbolUrl(id: string): string;
export function shownAt(id: string, zoom: number): boolean;
export function labelAt(id: string, zoom: number): boolean;
export function visibleSymbolIds(zoom: number, group?: string): string[];

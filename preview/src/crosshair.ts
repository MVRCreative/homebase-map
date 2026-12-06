import { formatCoordinate } from '../../cartography/coordinates.mjs';

export type CoordinateFormat = 'decimal' | 'dms' | 'usng';

export function mountCrosshair(root: HTMLElement): {
  move(x: number, y: number, longitude: number, latitude: number, format: CoordinateFormat): void;
  hide(): void;
  setEnabled(on: boolean): void;
  enabled(): boolean;
} {
  const horizontal = element(root, '.hair-x');
  const vertical = element(root, '.hair-y');
  const ring = element(root, '.ring');
  const left = element(root, '.edge.left');
  const right = element(root, '.edge.right');
  const top = element(root, '.edge.top');
  const bottom = element(root, '.edge.bottom');
  let on = false;
  root.hidden = true;

  function setEnabled(enabled: boolean): void {
    on = enabled;
    root.hidden = !enabled;
    document.body.classList.toggle('crosshair-on', enabled);
  }

  return {
    enabled: () => on,
    setEnabled,
    hide() {
      root.hidden = true;
    },
    move(x, y, longitude, latitude, format) {
      if (!on) return;
      root.hidden = false;
      horizontal.style.top = `${y}px`;
      vertical.style.left = `${x}px`;
      ring.style.left = `${x}px`;
      ring.style.top = `${y}px`;
      const formatted = formatCoordinate(longitude, latitude, format);
      const grid = format === 'usng';
      place(left, formatted.latitude, 8, y, 'y');
      place(right, grid ? '' : formatted.latitude, root.clientWidth - 8, y, 'y');
      place(top, grid ? '' : formatted.longitude, x, 8, 'x');
      place(bottom, formatted.longitude, x, root.clientHeight - 8, 'x');
      right.hidden = grid;
      top.hidden = grid;
    },
  };
}

function place(node: HTMLElement, text: string, x: number, y: number, axis: 'x' | 'y'): void {
  node.textContent = text;
  if (axis === 'y') {
    node.style.left = `${x}px`;
    node.style.top = `${y}px`;
    node.style.transform = x < 40 ? 'translateY(-50%)' : 'translate(-100%, -50%)';
  } else {
    node.style.left = `${x}px`;
    node.style.top = `${y}px`;
    node.style.transform = y < 40 ? 'translateX(-50%)' : 'translate(-50%, -100%)';
  }
}

function element(root: HTMLElement, selector: string): HTMLElement {
  const node = root.querySelector<HTMLElement>(selector);
  if (!node) throw new Error(`Missing ${selector}`);
  return node;
}

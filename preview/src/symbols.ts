import type { Map as MapboxMap } from 'mapbox-gl';
import { SYMBOLS, svgMarkup } from '../../cartography/symbols.mjs';

let chain: Promise<void> = Promise.resolve();

export function installSymbols(map: MapboxMap): Promise<void> {
  const run = chain.then(() => addMissing(map));
  chain = run.then(() => undefined, () => undefined);
  return run;
}

async function addMissing(map: MapboxMap): Promise<void> {
  for (const symbol of SYMBOLS) {
    if (map.hasImage(symbol.id)) continue;
    const image = await rasterize(svgMarkup(symbol.id));
    if (!map.hasImage(symbol.id)) map.addImage(symbol.id, image, { pixelRatio: 2 });
  }
}

function rasterize(svg: string): Promise<ImageData> {
  const size = 64;
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const context = canvas.getContext('2d');
      if (!context) {
        URL.revokeObjectURL(url);
        reject(new Error('Could not draw a map symbol.'));
        return;
      }
      context.clearRect(0, 0, size, size);
      context.drawImage(image, 0, 0, size, size);
      const data = context.getImageData(0, 0, size, size);
      URL.revokeObjectURL(url);
      resolve(data);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not draw a map symbol.'));
    };
    image.src = url;
  });
}

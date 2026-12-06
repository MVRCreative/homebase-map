import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { homebasePreview } from '../scripts/preview-vite.mjs';

const previewRoot = fileURLToPath(new URL('.', import.meta.url));

// envDir is this folder, which has no env file. Vite therefore does not load the
// repository env file, so the secret token cannot be injected into client code.
export default defineConfig({
  root: previewRoot,
  envDir: previewRoot,
  plugins: [homebasePreview()],
  server: {
    host: '127.0.0.1',
    port: 4173,
    strictPort: true,
    fs: {
      deny: ['.env', '.env.*'],
    },
  },
});

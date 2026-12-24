import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { homebasePreview } from '../scripts/preview-vite.mjs';

const previewRoot = fileURLToPath(new URL('.', import.meta.url));
const certFile = fileURLToPath(new URL('../.certs/cert.pem', import.meta.url));
const keyFile = fileURLToPath(new URL('../.certs/key.pem', import.meta.url));
const phone = process.env.OPENOPS_PHONE === '1';
const https = phone && fs.existsSync(certFile) && fs.existsSync(keyFile)
  ? { cert: fs.readFileSync(certFile), key: fs.readFileSync(keyFile) }
  : undefined;

// envDir is this folder, which has no env file. Vite therefore does not load the
// repository env file, so the secret token cannot be injected into client code.
export default defineConfig({
  root: previewRoot,
  envDir: previewRoot,
  plugins: [homebasePreview()],
  build: {
    outDir: path.resolve(previewRoot, '../dist'),
    emptyOutDir: true,
  },
  server: {
    host: phone ? true : '127.0.0.1',
    port: 4173,
    strictPort: true,
    https,
    fs: {
      deny: ['.env', '.env.*'],
    },
  },
});

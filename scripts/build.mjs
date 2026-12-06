#!/usr/bin/env node
// Build the Homebase style from the pinned base + design system + provider.
//   node scripts/build.mjs [--provider mapbox] [--mode config|static]
// Output: build/homebase-topographic.<provider>.json
import fs from 'node:fs';
import { loadEnv } from './lib/mapbox.mjs';
import { applyHomebase } from '../design/homebase.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const providerName = arg('provider', 'mapbox');
const mode = arg('mode', 'config');
const env = loadEnv();
const username = env.username || 'USERNAME';

const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const basePath = 'vendor/mapbox-outdoors-v12.json';
if (!fs.existsSync(basePath)) { console.error(`${basePath} missing — run: npm run fetch`); process.exit(2); }
const provider = JSON.parse(fs.readFileSync(`providers/${providerName}.json`, 'utf8').replaceAll('${MAPBOX_USERNAME}', username));
const style = applyHomebase(read(basePath), { tokens: read('design/tokens.json'), provider, zoom: read('config/zoom.json'), mode });

fs.mkdirSync('build', { recursive: true });
const out = `build/homebase-topographic.${providerName}${mode === 'static' ? '.static' : ''}.json`;
fs.writeFileSync(out, JSON.stringify(style, null, 2) + '\n');
console.log(`${out}  (${style.layers.length} layers, ${Object.keys(style.sources).length} sources)`);

#!/usr/bin/env node
// Pin the upstream base style and back up the Studio style this project started from.
//
//   vendor/mapbox-outdoors-v12.json            – unmodified Mapbox Outdoors v12 (the build input)
//   backups/<date>-<style id>-draft.json        – current Studio draft of HB_SOURCE_STYLE_ID
//   backups/<date>-<style id>-published.json    – its last published version
//
// Backups are read-only snapshots; nothing is ever written back to the source style.
import fs from 'node:fs';
import { loadEnv, api } from './lib/mapbox.mjs';

const env = loadEnv();
const readToken = env.token?.startsWith('sk.') ? env.token : env.publicToken?.startsWith('pk.') ? env.publicToken : null;
if (!readToken) {
  console.error('Need MAPBOX_SECRET_TOKEN (sk.…) or MAPBOX_PUBLIC_TOKEN (pk.…) in .env — see .env.example');
  process.exit(2);
}
const readEnv = { ...env, token: readToken };
fs.mkdirSync('vendor', { recursive: true });
fs.mkdirSync('backups', { recursive: true });
const stamp = new Date().toISOString().slice(0, 10);
const strip = (s) => { delete s.created; delete s.modified; return s; };

const base = await api(readEnv, 'GET', '/styles/v1/mapbox/outdoors-v12');
fs.writeFileSync('vendor/mapbox-outdoors-v12.json', JSON.stringify(strip(base), null, 2) + '\n');
console.log(`vendor/mapbox-outdoors-v12.json  (${base.layers.length} layers)`);

if (env.sourceStyleId && !env.token?.startsWith('sk.')) {
  console.warn('MAPBOX_SECRET_TOKEN missing — skipped backup of HB_SOURCE_STYLE_ID');
} else if (env.sourceStyleId) {
  for (const [kind, path] of [['draft', `/styles/v1/${env.username}/${env.sourceStyleId}/draft`], ['published', `/styles/v1/${env.username}/${env.sourceStyleId}`]]) {
    const file = `backups/${stamp}-${env.sourceStyleId}-${kind}.json`;
    if (fs.existsSync(file) && !process.argv.includes('--force')) { console.log(`${file} exists (use --force to overwrite)`); continue; }
    try {
      const s = await api(env, 'GET', path);
      fs.writeFileSync(file, JSON.stringify(s, null, 2) + '\n');
      console.log(`${file}  (${s.layers.length} layers, "${s.name}")`);
    } catch (e) { console.warn(`could not fetch ${kind}: ${e.message}`); }
  }
}

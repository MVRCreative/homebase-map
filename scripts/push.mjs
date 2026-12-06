#!/usr/bin/env node
// Deploy the built style to the Homebase DEVELOPMENT style in Mapbox.
//   node scripts/push.mjs            → update HB_DEV_STYLE_ID (or create it once and print its id)
//
// Safety: refuses to write to HB_SOURCE_STYLE_ID (the original/production Studio style).
// The Mapbox style is a deployment artifact; edit the repo, never the style in Studio.
import fs from 'node:fs';
import { loadEnv, requireToken, api } from './lib/mapbox.mjs';

const env = loadEnv();
requireToken(env);
const style = JSON.parse(fs.readFileSync('build/homebase-topographic.mapbox.json', 'utf8'));
delete style.created; delete style.modified; delete style.id; delete style.owner;

if (env.devStyleId && env.devStyleId === env.sourceStyleId) {
  console.error('HB_DEV_STYLE_ID equals HB_SOURCE_STYLE_ID — refusing to overwrite the source style.');
  process.exit(3);
}

let res;
if (!env.devStyleId) {
  res = await api(env, 'POST', `/styles/v1/${env.username}`, style);
  console.log(`created development style ${res.id}\n→ add HB_DEV_STYLE_ID=${res.id} to .env`);
} else {
  res = await api(env, 'PATCH', `/styles/v1/${env.username}/${env.devStyleId}`, style);
  console.log(`updated development style ${res.id} (${res.layers.length} layers)`);
}
fs.writeFileSync('build/deployed.json', JSON.stringify({ id: res.id, modified: res.modified, at: new Date().toISOString() }, null, 2));
console.log(`Studio: https://console.mapbox.com/studio/styles/${env.username}/${res.id}/edit/`);

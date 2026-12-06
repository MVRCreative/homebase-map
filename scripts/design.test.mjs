import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { editorControls } from '../design/editor-schema.mjs';
import { handleLocalApi } from './local-api.mjs';

function readPath(source, path) {
  return path.split('.').reduce((current, key) => current?.[key], source);
}

test('every editor control addresses a design token', () => {
  const tokens = JSON.parse(fs.readFileSync('design/tokens.json', 'utf8'));
  for (const control of editorControls()) {
    assert.notEqual(readPath(tokens, control.path), undefined, control.path);
  }
});

test('commercial points of interest stay out of the basemap filter', () => {
  const style = JSON.parse(fs.readFileSync('build/homebase-topographic.mapbox.json', 'utf8'));
  const poi = style.layers.find((layer) => layer.id === 'poi-label');
  const text = JSON.stringify(poi.filter);
  assert.equal(text.includes('restaurant'), false);
  assert.equal(text.includes('shop'), false);
  assert.equal(text.includes('"hospital"'), true);
  assert.equal(text.includes('"fire-station"'), true);
});

test('a design preview does not write tokens or call Mapbox', () => {
  const before = fs.statSync('design/tokens.json').mtimeMs;
  const tokens = JSON.parse(fs.readFileSync('design/tokens.json', 'utf8'));
  const result = handleLocalApi('POST', '/api/design/preview', { tokens });
  assert.equal(result.status, 200);
  assert.ok(result.body.style.layers.length > 100);
  assert.equal(JSON.stringify(result.body).includes('sk.'), false);
  assert.equal(fs.statSync('design/tokens.json').mtimeMs, before);
});

test('preset names cannot escape the presets directory', () => {
  const tokens = JSON.parse(fs.readFileSync('design/tokens.json', 'utf8'));
  const result = handleLocalApi('POST', '/api/design/presets', { name: '../..', tokens });
  assert.equal(result.status, 400);
  assert.equal(fs.existsSync('design/presets/.env.json'), false);
  assert.equal(fs.existsSync('.env'), true);
});

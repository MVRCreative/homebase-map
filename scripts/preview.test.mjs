import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { acceptPublicToken, dispatch } from './preview.mjs';

test('public token gate refuses secret tokens and placeholders', () => {
  assert.equal(acceptPublicToken('sk.not-a-public-token'), '');
  assert.equal(acceptPublicToken('pk.your-public-token-here'), '');
  assert.equal(acceptPublicToken(''), '');
  assert.equal(acceptPublicToken('pk.example'), 'pk.example');
});

test('preview API can read a public token from the host environment', () => {
  const previous = process.env.MAPBOX_PUBLIC_TOKEN;
  process.env.MAPBOX_PUBLIC_TOKEN = 'pk.hosted-example';
  try {
    const session = dispatch(new URL('http://127.0.0.1/session.json'));
    assert.equal(session.body.publicToken, 'pk.hosted-example');
  } finally {
    if (previous === undefined) delete process.env.MAPBOX_PUBLIC_TOKEN;
    else process.env.MAPBOX_PUBLIC_TOKEN = previous;
  }
});

test('preview API never puts a secret token in a response', () => {
  const session = dispatch(new URL('http://127.0.0.1/session.json'));
  const status = dispatch(new URL('http://127.0.0.1/status'));
  const sessionJson = JSON.stringify(session);
  const statusJson = JSON.stringify(status);
  if (sessionJson.includes('sk.')) throw new Error('session response contains a secret token');
  if (statusJson.includes('sk.') || statusJson.includes('pk.')) throw new Error('status response contains a token');
  const token = session.body.publicToken;
  if (token !== '' && !token.startsWith('pk.')) throw new Error('session token must be empty or a public token');
  assert.equal(typeof status.body.publicToken, 'boolean');
  assert.equal(status.body.secretToken === true || status.body.secretToken === false, true);
  assert.equal(status.body.overlays.every((overlay) => overlay.generated === false), true);
});

test('preview client does not reference the secret token', () => {
  const files = ['preview/src/main.ts', 'preview/index.html', 'preview/vite.config.ts'];
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    if (text.includes('MAPBOX_SECRET') || text.includes('SECRET_TOKEN')) {
      throw new Error(`${file} references the secret token`);
    }
  }
  const config = fs.readFileSync('preview/vite.config.ts', 'utf8');
  assert.match(config, /envDir/);
});

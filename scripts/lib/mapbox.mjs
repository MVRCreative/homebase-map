// Minimal Mapbox API client for the build scripts. Reads credentials from .env; never logs them.
import fs from 'node:fs';

export function loadEnv(file = '.env') {
  if (fs.existsSync(file)) {
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
    }
  }
  const env = {
    token: process.env.MAPBOX_SECRET_TOKEN,
    username: process.env.MAPBOX_USERNAME,
    sourceStyleId: process.env.HB_SOURCE_STYLE_ID,
    devStyleId: process.env.HB_DEV_STYLE_ID,
    publicToken: process.env.MAPBOX_PUBLIC_TOKEN,
  };
  return env;
}

export function requireToken(env) {
  if (!env.token || !env.token.startsWith('sk.')) {
    console.error('MAPBOX_SECRET_TOKEN (sk.…) is missing from .env — see .env.example');
    process.exit(2);
  }
  if (!env.username) { console.error('MAPBOX_USERNAME is missing from .env'); process.exit(2); }
}

const API = 'https://api.mapbox.com';

export async function api(env, method, path, body, { raw = false, headers = {} } = {}) {
  const url = `${API}${path}${path.includes('?') ? '&' : '?'}access_token=${env.token}`;
  const init = { method, headers: { ...headers } };
  if (body !== undefined && !(body instanceof FormData)) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  } else if (body) init.body = body;
  const res = await fetch(url, init);
  const text = await res.text();
  if (!res.ok) {
    const safe = text.replaceAll(env.token, '***');
    throw new Error(`${method} ${path} → ${res.status}: ${safe.slice(0, 2000)}`);
  }
  if (raw) return text;
  return text ? JSON.parse(text) : null;
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

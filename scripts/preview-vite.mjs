// Vite plugin for the local preview. Rebuilds the Homebase style when design inputs change.
// It never calls scripts/push.mjs and never sends MAPBOX_SECRET_TOKEN to the client.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { dispatch, previewStatus, repoRoot } from './preview.mjs';
import { handleAdvisories, handleLocalApi } from './local-api.mjs';

const INPUTS = [
  'design/homebase.mjs',
  'design/tokens.json',
  'config/zoom.json',
  'providers/mapbox.json',
];

function redact(value) {
  return String(value).replace(/sk\.[A-Za-z0-9._-]+/g, 'sk.***').replace(/pk\.[A-Za-z0-9._-]+/g, 'pk.***');
}

export function homebasePreview() {
  const output = path.join(repoRoot, 'build/homebase-topographic.mapbox.json');
  const vendor = path.join(repoRoot, 'vendor/mapbox-outdoors-v12.json');
  let timer;
  let building = false;
  let again = false;

  function styleStale() {
    if (!fs.existsSync(vendor)) return false;
    if (!fs.existsSync(output)) return true;
    const built = fs.statSync(output).mtimeMs;
    return INPUTS.some((file) => {
      const abs = path.join(repoRoot, file);
      return fs.existsSync(abs) && fs.statSync(abs).mtimeMs > built;
    });
  }

  function notify(server, data) {
    server.ws.send({ type: 'custom', event: 'homebase:style', data });
  }

  function build(server) {
    if (!fs.existsSync(vendor)) return;
    if (building) { again = true; return; }
    building = true;
    const child = spawn(process.execPath, ['scripts/build.mjs', '--mode', 'config'], { cwd: repoRoot });
    let err = '';
    child.stderr.on('data', (chunk) => { err += chunk; });
    child.stdout.on('data', (chunk) => { process.stdout.write(chunk); });
    child.on('close', (code) => {
      building = false;
      if (code !== 0) notify(server, { ok: false, error: redact(err).slice(0, 500) || 'Style rebuild failed' });
      else notify(server, { ok: true });
      if (again) { again = false; build(server); }
    });
  }

  return {
    name: 'homebase-preview',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = new URL(req.url || '/', 'http://127.0.0.1');
        const finish = (result) => {
          const payload = JSON.stringify(result.body);
          res.writeHead(result.status, {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store',
            'Content-Length': Buffer.byteLength(payload),
          });
          res.end(payload);
        };
        const fail = (error) => {
          const payload = JSON.stringify({ error: redact(error.message || error) });
          res.writeHead(500, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) });
          res.end(payload);
        };
        if (url.pathname === '/openops-ca.pem') {
          const cert = path.join(repoRoot, '.certs/ca.pem');
          if (!fs.existsSync(cert)) {
            res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('The local OpenOps certificate is not ready. Run npm run phone.');
            return;
          }
          const payload = fs.readFileSync(cert);
          res.writeHead(200, {
            'Content-Type': 'application/x-pem-file',
            'Content-Disposition': 'attachment; filename="openops-ca.pem"',
            'Content-Length': payload.length,
          });
          res.end(payload);
          return;
        }
        if (url.pathname.startsWith('/api/')) {
          const chunks = [];
          let size = 0;
          req.on('data', (chunk) => {
            size += chunk.length;
            if (size > 8_000_000) {
              fail(new Error('Request is too large.'));
              req.destroy();
              return;
            }
            chunks.push(chunk);
          });
          req.on('end', async () => {
            if (res.writableEnded) return;
            try {
              const raw = Buffer.concat(chunks).toString('utf8');
              const body = raw ? JSON.parse(raw) : {};
              if (url.pathname === '/api/advisories') {
                if (req.method === 'POST') {
                  const address = req.socket.remoteAddress || '';
                  if (address !== '127.0.0.1' && address !== '::1' && address !== '::ffff:127.0.0.1') {
                    finish({ status: 403, body: { error: 'Writes are allowed only from this computer.' } });
                    return;
                  }
                }
                finish(await handleAdvisories(req.method === 'POST'));
                return;
              }
              const result = handleLocalApi(req.method || 'GET', url.pathname, body, {
                remoteAddress: req.socket.remoteAddress,
              });
              if (!result) {
                res.writeHead(404, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: 'Unknown local API route.' }));
                return;
              }
              finish(result);
            } catch (error) {
              if (!res.writableEnded) fail(error);
            }
          });
          return;
        }
        try {
          const result = dispatch(url);
          if (!result) return next();
          finish(result);
        } catch (error) {
          fail(error);
        }
      });

      const status = previewStatus();
      console.log(`public token ${status.publicToken ? 'set' : 'missing'}  secret token ${status.secretToken ? 'set (not served)' : 'missing'}`);
      console.log(`style ${status.style ? 'built' : 'missing'}  vendor ${status.vendor ? 'pinned' : 'missing'}  grid ${status.grid ? 'generated' : 'not generated'}  boundaries ${status.boundaries ? 'generated' : 'not generated'}`);
      if (styleStale()) build(server);

      const watchers = ['design', 'config', 'providers'].map((dir) => fs.watch(path.join(repoRoot, dir), { recursive: true }, (_event, filename) => {
        if (!filename || !INPUTS.some((file) => file.endsWith(String(filename)))) return;
        clearTimeout(timer);
        timer = setTimeout(() => build(server), 200);
      }));
      let envMtime = fs.existsSync(path.join(repoRoot, '.env')) ? fs.statSync(path.join(repoRoot, '.env')).mtimeMs : 0;
      const envTimer = setInterval(() => {
        const file = path.join(repoRoot, '.env');
        const mtime = fs.existsSync(file) ? fs.statSync(file).mtimeMs : 0;
        if (mtime !== envMtime) {
          envMtime = mtime;
          server.ws.send({ type: 'full-reload' });
        }
      }, 1000);
      envTimer.unref?.();
      server.httpServer?.on('close', () => {
        clearInterval(envTimer);
        watchers.forEach((watcher) => watcher.close());
      });
    },
  };
}

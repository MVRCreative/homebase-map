// Vercel entry for the OpenOps preview API. Public reads only; writes stay refused.
import { dispatch } from '../scripts/preview.mjs';
import { handleAdvisories, handleLocalApi } from '../scripts/local-api.mjs';

function requestUrl(req) {
  const host = req.headers.host || 'localhost';
  const incoming = new URL(req.url || '/', `https://${host}`);
  const pathname = incoming.searchParams.get('pathname') || incoming.pathname;
  incoming.searchParams.delete('pathname');
  return new URL(`${pathname}${incoming.search}`, `https://${host}`);
}

async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string' && req.body) return JSON.parse(req.body);
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function send(res, status, body) {
  const payload = JSON.stringify(body);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(payload);
}

export default async function handler(req, res) {
  try {
    const url = requestUrl(req);
    const routed = dispatch(url);
    if (routed) return send(res, routed.status, routed.body);
    if (url.pathname === '/api/advisories') {
      return send(res, 200, (await handleAdvisories(req.method === 'POST')).body);
    }
    if (url.pathname.startsWith('/api/')) {
      const body = req.method === 'GET' || req.method === 'HEAD' ? {} : await readBody(req);
      const result = handleLocalApi(req.method || 'GET', url.pathname, body, {
        hosted: true,
        remoteAddress: req.socket?.remoteAddress,
      });
      if (!result) return send(res, 404, { error: 'Unknown local API route.' });
      return send(res, result.status, result.body);
    }
    return send(res, 404, { error: 'Not found.' });
  } catch (error) {
    return send(res, 500, { error: error instanceof Error ? error.message : 'Request failed.' });
  }
}

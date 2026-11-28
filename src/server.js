'use strict';

const http = require('node:http');

/**
 * Zero-dependency HTTP API.
 *
 * Public (evaluation) endpoints — safe for client SDKs to call:
 *   GET  /health
 *   POST /v1/evaluate        { flagKey, context?, environment? }
 *   POST /v1/evaluate-batch  { keys, context?, environment? }
 *
 * Admin endpoints — flag management and audit:
 *   GET    /v1/flags
 *   POST   /v1/flags          { flag definition }
 *   GET    /v1/flags/:key
 *   PUT    /v1/flags/:key     { partial flag }
 *   DELETE /v1/flags/:key
 *   POST   /v1/flags/:key/toggle
 *   GET    /v1/audit?limit=&key=
 *
 * Auth: if the FLAGFORGE_API_KEY environment variable is set, admin
 * endpoints require an `X-Api-Key` header matching it. Evaluation
 * endpoints stay public by design — SDKs in browsers and apps call them
 * without a secret. Without the env var, admin endpoints are open
 * (fine for local development; set the key in production).
 *
 * Errors are JSON: { error: "message" } with the right status code.
 * 400 validation, 404 unknown flag/route, 409 duplicate key, 401 bad key.
 */

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) });
  res.end(payload);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 1_000_000) reject(Object.assign(new Error('body too large'), { status: 413 }));
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw)); } catch { reject(Object.assign(new Error('invalid JSON body'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}

function createServer(service, { apiKey = process.env.FLAGFORGE_API_KEY || null } = {}) {
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      const path = url.pathname;
      const method = req.method;

      if (method === 'GET' && path === '/health') {
        return sendJson(res, 200, { status: 'ok', flags: service.list().length });
      }

      const isAdmin = path.startsWith('/v1/flags') || path.startsWith('/v1/audit');
      if (isAdmin && apiKey && req.headers['x-api-key'] !== apiKey) {
        return sendJson(res, 401, { error: 'missing or invalid X-Api-Key header' });
      }

      if (method === 'POST' && path === '/v1/evaluate') {
        const body = await readJsonBody(req);
        if (typeof body.flagKey !== 'string') return sendJson(res, 400, { error: 'flagKey is required' });
        const result = service.evaluate(body.flagKey, body.context || {}, body.environment || null);
        if (!result) return sendJson(res, 404, { error: `flag "${body.flagKey}" not found` });
        return sendJson(res, 200, result);
      }

      if (method === 'POST' && path === '/v1/evaluate-batch') {
        const body = await readJsonBody(req);
        if (!Array.isArray(body.keys)) return sendJson(res, 400, { error: 'keys must be an array' });
        return sendJson(res, 200, service.evaluateMany(body.keys, body.context || {}, body.environment || null));
      }

      if (method === 'GET' && path === '/v1/flags') {
        return sendJson(res, 200, service.list());
      }

      if (method === 'POST' && path === '/v1/flags') {
        const body = await readJsonBody(req);
        const created = service.create(body, actorOf(req));
        return sendJson(res, 201, created);
      }

      const flagMatch = path.match(/^\/v1\/flags\/([^/]+)(\/toggle)?$/);
      if (flagMatch) {
        const key = decodeURIComponent(flagMatch[1]);
        if (method === 'GET' && !flagMatch[2]) {
          const flag = service.get(key);
          if (!flag) return sendJson(res, 404, { error: `flag "${key}" not found` });
          return sendJson(res, 200, flag);
        }
        if (method === 'PUT' && !flagMatch[2]) {
          const body = await readJsonBody(req);
          return sendJson(res, 200, service.update(key, body, actorOf(req)));
        }
        if (method === 'DELETE' && !flagMatch[2]) {
          service.delete(key, actorOf(req));
          res.writeHead(204);
          return res.end();
        }
        if (method === 'POST' && flagMatch[2]) {
          return sendJson(res, 200, service.toggle(key, actorOf(req)));
        }
      }

      if (method === 'GET' && path === '/v1/audit') {
        const limit = Math.min(Math.max(parseInt(url.searchParams.get('limit') || '100', 10) || 100, 1), 1000);
        return sendJson(res, 200, service.audit.list({ key: url.searchParams.get('key'), limit }));
      }

      return sendJson(res, 404, { error: 'not found' });
    } catch (err) {
      if (err.status) return sendJson(res, err.status, { error: err.message });
      const status = err.code === 'NOT_FOUND' ? 404 : err.code === 'EXISTS' ? 409 : err.code === 'VALIDATION' ? 400 : 500;
      return sendJson(res, status, { error: err.message });
    }
  });
  return server;
}

function actorOf(req) {
  return req.headers['x-actor'] || 'api';
}

module.exports = { createServer };

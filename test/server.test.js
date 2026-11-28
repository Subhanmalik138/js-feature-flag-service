'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { FlagService } = require('../src');
const { createServer } = require('../src/server');

function sampleFlag() {
  return {
    key: 'beta-ui',
    description: 'Beta UI',
    enabled: true,
    variants: ['off', 'on'],
    defaultVariant: 'off',
    rules: [{ conditions: [{ attribute: 'plan', operator: 'eq', value: 'pro' }], variant: 'on' }],
  };
}

async function withServer(t, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flagforge-api-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const svc = new FlagService({ dataDir: dir }).load();
  const server = createServer(svc, options);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { svc, base };
}

async function call(base, method, pathName, body, headers = {}) {
  const res = await fetch(base + pathName, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* empty body (204) */ }
  return { status: res.status, json };
}

test('health reports flag count', async (t) => {
  const { base } = await withServer(t);
  const res = await call(base, 'GET', '/health');
  assert.equal(res.status, 200);
  assert.equal(res.json.status, 'ok');
  assert.equal(res.json.flags, 0);
});

test('full flag lifecycle over HTTP', async (t) => {
  const { base } = await withServer(t);
  const created = await call(base, 'POST', '/v1/flags', sampleFlag());
  assert.equal(created.status, 201);
  assert.equal(created.json.key, 'beta-ui');

  const dup = await call(base, 'POST', '/v1/flags', sampleFlag());
  assert.equal(dup.status, 409);

  const evaluated = await call(base, 'POST', '/v1/evaluate', { flagKey: 'beta-ui', context: { plan: 'pro' } });
  assert.equal(evaluated.status, 200);
  assert.equal(evaluated.json.variant, 'on');
  assert.equal(evaluated.json.reason, 'rule');

  const batch = await call(base, 'POST', '/v1/evaluate-batch', { keys: ['beta-ui', 'missing'], context: {} });
  assert.equal(batch.status, 200);
  assert.equal(batch.json['beta-ui'].variant, 'off');
  assert.equal(batch.json['missing'], null);

  const toggled = await call(base, 'POST', '/v1/flags/beta-ui/toggle');
  assert.equal(toggled.status, 200);
  assert.equal(toggled.json.enabled, false);

  const afterToggle = await call(base, 'POST', '/v1/evaluate', { flagKey: 'beta-ui', context: { plan: 'pro' } });
  assert.equal(afterToggle.json.variant, 'off');
  assert.equal(afterToggle.json.reason, 'disabled');

  const deleted = await call(base, 'DELETE', '/v1/flags/beta-ui');
  assert.equal(deleted.status, 204);
  const gone = await call(base, 'GET', '/v1/flags/beta-ui');
  assert.equal(gone.status, 404);
});

test('invalid flag and unknown routes return JSON errors', async (t) => {
  const { base } = await withServer(t);
  const bad = await call(base, 'POST', '/v1/flags', { key: 'Bad Key!' });
  assert.equal(bad.status, 400);
  assert.match(bad.json.error, /key must be a lowercase slug/);
  const unknown = await call(base, 'GET', '/nope');
  assert.equal(unknown.status, 404);
  const noFlagKey = await call(base, 'POST', '/v1/evaluate', {});
  assert.equal(noFlagKey.status, 400);
});

test('admin endpoints require the API key when configured', async (t) => {
  const { base } = await withServer(t, { apiKey: 'secret-123' });
  const denied = await call(base, 'GET', '/v1/flags');
  assert.equal(denied.status, 401);
  const allowed = await call(base, 'GET', '/v1/flags', undefined, { 'X-Api-Key': 'secret-123' });
  assert.equal(allowed.status, 200);
  // Evaluation stays public even with a key configured.
  const evaluated = await call(base, 'POST', '/v1/evaluate', { flagKey: 'missing', context: {} });
  assert.equal(evaluated.status, 404); // 404 = reached the handler, not blocked by auth
});

test('audit endpoint lists recent actions', async (t) => {
  const { base } = await withServer(t);
  await call(base, 'POST', '/v1/flags', sampleFlag());
  const audit = await call(base, 'GET', '/v1/audit?limit=5');
  assert.equal(audit.status, 200);
  assert.equal(audit.json.length, 1);
  assert.equal(audit.json[0].action, 'create');
  assert.equal(audit.json[0].key, 'beta-ui');
});

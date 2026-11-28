'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { FlagService } = require('../src');

function tmpDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flagforge-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function sampleFlag(key = 'dark-mode') {
  return {
    key,
    description: 'Dark mode UI',
    enabled: true,
    variants: ['off', 'on'],
    defaultVariant: 'off',
    rules: [{ conditions: [], variant: 'on', percentage: 100 }],
  };
}

test('mutations survive a reload via journal replay', (t) => {
  const dir = tmpDir(t);
  const svc = new FlagService({ dataDir: dir }).load();
  svc.create(sampleFlag(), 'alice');
  svc.create(sampleFlag('beta-ui'), 'alice');
  svc.toggle('dark-mode', 'bob');

  const reloaded = new FlagService({ dataDir: dir }).load();
  assert.equal(reloaded.list().length, 2);
  assert.equal(reloaded.get('dark-mode').enabled, false);
  assert.equal(reloaded.get('beta-ui').enabled, true);
});

test('delete is replayed from the journal', (t) => {
  const dir = tmpDir(t);
  const svc = new FlagService({ dataDir: dir }).load();
  svc.create(sampleFlag());
  svc.delete('dark-mode');
  const reloaded = new FlagService({ dataDir: dir }).load();
  assert.equal(reloaded.list().length, 0);
});

test('snapshot compacts the journal and keeps state', (t) => {
  const dir = tmpDir(t);
  const svc = new FlagService({ dataDir: dir }).load();
  svc.create(sampleFlag());
  svc.toggle('dark-mode');
  assert.ok(fs.statSync(path.join(dir, 'journal.jsonl')).size > 0);
  svc.snapshot();
  assert.equal(fs.statSync(path.join(dir, 'journal.jsonl')).size, 0);
  const snapshot = JSON.parse(fs.readFileSync(path.join(dir, 'flags.json'), 'utf8'));
  assert.equal(snapshot.length, 1);
  assert.equal(snapshot[0].enabled, false);
  const reloaded = new FlagService({ dataDir: dir }).load();
  assert.equal(reloaded.get('dark-mode').enabled, false);
});

test('updates after a snapshot are still recovered', (t) => {
  const dir = tmpDir(t);
  const svc = new FlagService({ dataDir: dir }).load();
  svc.create(sampleFlag());
  svc.snapshot();
  svc.update('dark-mode', { description: 'Dark mode (v2)' });
  const reloaded = new FlagService({ dataDir: dir }).load();
  assert.equal(reloaded.get('dark-mode').description, 'Dark mode (v2)');
});

test('audit trail records actor and action, newest first', (t) => {
  const dir = tmpDir(t);
  const svc = new FlagService({ dataDir: dir }).load();
  svc.create(sampleFlag(), 'alice');
  svc.toggle('dark-mode', 'bob');
  const entries = svc.audit.list({ limit: 10 });
  assert.equal(entries.length, 2);
  assert.equal(entries[0].action, 'update');
  assert.equal(entries[0].actor, 'bob');
  assert.equal(entries[1].action, 'create');
  assert.equal(entries[1].actor, 'alice');
  assert.equal(svc.audit.list({ key: 'other' }).length, 0);
});

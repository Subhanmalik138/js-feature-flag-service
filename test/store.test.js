'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { FlagStore } = require('../src/store');

function flag(overrides = {}) {
  return {
    key: 'new-checkout',
    description: 'New checkout flow',
    enabled: true,
    variants: ['control', 'treatment'],
    defaultVariant: 'control',
    rules: [],
    ...overrides,
  };
}

test('create stores a copy and get returns a copy', () => {
  const store = new FlagStore();
  const f = flag();
  store.create(f);
  f.description = 'mutated';
  assert.equal(store.get('new-checkout').description, 'New checkout flow');
  const got = store.get('new-checkout');
  got.description = 'mutated';
  assert.equal(store.get('new-checkout').description, 'New checkout flow');
});

test('create rejects a duplicate key', () => {
  const store = new FlagStore();
  store.create(flag());
  assert.throws(() => store.create(flag()), /already exists/);
});

test('validation rejects bad keys, variants and rules', () => {
  const store = new FlagStore();
  assert.throws(() => store.create(flag({ key: 'Bad Key!' })), /key must be a lowercase slug/);
  assert.throws(() => store.create(flag({ description: '' })), /description is required/);
  assert.throws(() => store.create(flag({ enabled: 'yes' })), /enabled must be a boolean/);
  assert.throws(() => store.create(flag({ variants: [] })), /variants must be a non-empty array/);
  assert.throws(() => store.create(flag({ defaultVariant: 'nope' })), /defaultVariant must be one of variants/);
  assert.throws(
    () => store.create(flag({ rules: [{ conditions: [], variant: 'treatment', percentage: 150 }] })),
    /percentage must be between 0 and 100/,
  );
  assert.throws(
    () => store.create(flag({ rules: [{ conditions: [], variant: 'nope' }] })),
    /variant must be one of variants/,
  );
});

test('update merges a patch and validates the result', () => {
  const store = new FlagStore();
  store.create(flag());
  const updated = store.update('new-checkout', { enabled: false });
  assert.equal(updated.enabled, false);
  assert.equal(updated.key, 'new-checkout');
  assert.throws(() => store.update('new-checkout', { defaultVariant: 'nope' }), /defaultVariant/);
  // A key change in the patch is ignored — the flag keeps its original key.
  assert.equal(store.update('new-checkout', { key: 'other-key' }).key, 'new-checkout');
});

test('update and delete on unknown keys throw NOT_FOUND', () => {
  const store = new FlagStore();
  assert.throws(() => store.update('missing', { enabled: false }), (e) => e.code === 'NOT_FOUND');
  assert.throws(() => store.delete('missing'), (e) => e.code === 'NOT_FOUND');
  assert.equal(store.get('missing'), null);
});

test('delete removes the flag; list returns all flags', () => {
  const store = new FlagStore();
  store.create(flag());
  store.create(flag({ key: 'dark-mode', description: 'Dark mode' }));
  assert.equal(store.list().length, 2);
  store.delete('dark-mode');
  assert.equal(store.list().length, 1);
  assert.equal(store.get('dark-mode'), null);
});

test('loadAll replaces the store and rejects invalid flags', () => {
  const store = new FlagStore();
  store.create(flag({ key: 'old', description: 'Old flag' }));
  store.loadAll([flag({ key: 'a', description: 'A' }), flag({ key: 'b', description: 'B' })]);
  assert.equal(store.get('old'), null);
  assert.equal(store.list().length, 2);
  assert.throws(() => store.loadAll([flag({ key: 'BAD' })]), /invalid flag/);
});

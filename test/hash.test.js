'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { fnv1a32, bucketFor } = require('../src/hash');

test('fnv1a32 is deterministic', () => {
  assert.equal(fnv1a32('new-checkout:alice'), fnv1a32('new-checkout:alice'));
  assert.notEqual(fnv1a32('new-checkout:alice'), fnv1a32('new-checkout:bob'));
});

test('fnv1a32 matches the known FNV-1a test vector', () => {
  // FNV-1a 32-bit of "hello" is 0x4f9f2cab.
  assert.equal(fnv1a32('hello'), 0x4f9f2cab);
});

test('bucketFor stays in [0, 100) and is stable', () => {
  for (const user of ['u1', 'u2', 'alice', 'bob', 'user-12345']) {
    const b = bucketFor('new-checkout', user);
    assert.ok(b >= 0 && b < 100, `bucket ${b} out of range`);
    assert.equal(bucketFor('new-checkout', user), b);
  }
});

test('bucketFor spreads users across buckets', () => {
  const buckets = new Set();
  for (let i = 0; i < 200; i++) buckets.add(bucketFor('new-checkout', `user-${i}`));
  assert.ok(buckets.size > 50, `only ${buckets.size} distinct buckets for 200 users`);
});

test('the same user lands in different buckets for different flags', () => {
  assert.notEqual(bucketFor('flag-a', 'alice'), bucketFor('flag-b', 'alice'));
});

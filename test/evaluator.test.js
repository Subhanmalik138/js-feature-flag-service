'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { FlagStore } = require('../src/store');
const { evaluate, evaluateMany } = require('../src/evaluator');
const { bucketFor } = require('../src/hash');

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

test('disabled flag always serves the default variant', () => {
  const f = flag({ enabled: false, rules: [{ conditions: [], variant: 'treatment' }] });
  assert.deepEqual(evaluate(f, {}), { key: 'new-checkout', variant: 'control', enabled: false, reason: 'disabled' });
});

test('no matching rule serves the default variant', () => {
  const f = flag({ rules: [{ conditions: [{ attribute: 'plan', operator: 'eq', value: 'pro' }], variant: 'treatment' }] });
  assert.equal(evaluate(f, { plan: 'free' }).variant, 'control');
  assert.equal(evaluate(f, { plan: 'free' }).reason, 'default');
});

test('first matching rule wins', () => {
  const f = flag({
    rules: [
      { conditions: [{ attribute: 'plan', operator: 'eq', value: 'pro' }], variant: 'treatment' },
      { conditions: [], variant: 'control' },
    ],
  });
  assert.equal(evaluate(f, { plan: 'pro' }).variant, 'treatment');
  assert.equal(evaluate(f, { plan: 'free' }).variant, 'control');
});

test('percentage rollout is deterministic and sticky per user', () => {
  const f = flag({
    rules: [{ conditions: [], variant: 'treatment', percentage: 50, bucketKey: 'userId' }],
  });
  const seen = { treatment: 0, control: 0 };
  for (let i = 0; i < 200; i++) {
    const userId = `user-${i}`;
    const first = evaluate(f, { userId });
    const second = evaluate(f, { userId });
    assert.deepEqual(first, second, 'same user must get the same variant every time');
    seen[first.variant]++;
  }
  // Roughly half of 200 users in each bucket; allow wide tolerance.
  assert.ok(seen.treatment > 60 && seen.treatment < 140, `treatment count ${seen.treatment} outside range`);
  assert.ok(seen.control > 60 && seen.control < 140, `control count ${seen.control} outside range`);
});

test('percentage rollout matches the bucket function exactly', () => {
  const f = flag({
    rules: [{ conditions: [], variant: 'treatment', percentage: 50, bucketKey: 'userId' }],
  });
  for (const userId of ['alice', 'bob', 'carol', 'dave']) {
    const expected = bucketFor('new-checkout', userId) < 50 ? 'treatment' : 'control';
    assert.equal(evaluate(f, { userId }).variant, expected);
  }
});

test('percentage 0 never serves the rule; 100 always serves it', () => {
  const zero = flag({ rules: [{ conditions: [], variant: 'treatment', percentage: 0 }] });
  const hundred = flag({ rules: [{ conditions: [], variant: 'treatment', percentage: 100 }] });
  assert.equal(evaluate(zero, { userId: 'u1' }).variant, 'control');
  assert.equal(evaluate(hundred, { userId: 'u1' }).variant, 'treatment');
});

test('percentage rule without a bucket subject falls through to default', () => {
  const f = flag({ rules: [{ conditions: [], variant: 'treatment', percentage: 50 }] });
  assert.equal(evaluate(f, {}).variant, 'control');
  assert.equal(evaluate(f, {}).reason, 'default');
});

test('a user outside the rollout falls through to later rules', () => {
  const f = flag({
    rules: [
      { conditions: [], variant: 'treatment', percentage: 1, bucketKey: 'userId' },
      { conditions: [], variant: 'treatment' },
    ],
  });
  // user-0's bucket for this flag is 44, outside a 1% rollout — second rule applies.
  assert.equal(bucketFor('new-checkout', 'user-0') >= 1, true);
  assert.equal(evaluate(f, { userId: 'user-0' }).variant, 'treatment');
  assert.equal(evaluate(f, { userId: 'user-0' }).reason, 'rule');
});

test('environment overrides replace base rules and enabled state', () => {
  const f = flag({
    rules: [{ conditions: [], variant: 'treatment' }],
    environments: {
      staging: { enabled: false },
      production: { rules: [{ conditions: [], variant: 'control' }] },
    },
  });
  assert.equal(evaluate(f, {}, 'staging').enabled, false);
  assert.equal(evaluate(f, {}, 'staging').variant, 'control');
  assert.equal(evaluate(f, {}, 'production').variant, 'control');
  assert.equal(evaluate(f, {}, 'production').reason, 'rule');
  assert.equal(evaluate(f, {}).variant, 'treatment'); // no environment: base flag
  assert.equal(evaluate(f, {}, 'qa').variant, 'treatment'); // unknown environment: base flag
});

test('evaluateMany resolves unknown keys to null', () => {
  const store = new FlagStore();
  store.create(flag());
  const results = evaluateMany(store, ['new-checkout', 'missing'], { plan: 'pro' });
  assert.equal(results['new-checkout'].variant, 'control');
  assert.equal(results['missing'], null);
});

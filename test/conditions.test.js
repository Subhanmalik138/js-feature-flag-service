'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { matchCondition, matchConditions } = require('../src/conditions');

const ctx = {
  plan: 'pro',
  age: 30,
  tags: ['beta', 'early'],
  email: 'alice@example.com',
  user: { plan: 'team', country: 'US' },
};

test('eq / ne', () => {
  assert.equal(matchCondition({ attribute: 'plan', operator: 'eq', value: 'pro' }, ctx), true);
  assert.equal(matchCondition({ attribute: 'plan', operator: 'eq', value: 'free' }, ctx), false);
  assert.equal(matchCondition({ attribute: 'plan', operator: 'ne', value: 'free' }, ctx), true);
});

test('in / not-in', () => {
  assert.equal(matchCondition({ attribute: 'plan', operator: 'in', value: ['pro', 'team'] }, ctx), true);
  assert.equal(matchCondition({ attribute: 'plan', operator: 'in', value: ['free'] }, ctx), false);
  assert.equal(matchCondition({ attribute: 'plan', operator: 'not-in', value: ['free'] }, ctx), true);
  assert.equal(matchCondition({ attribute: 'plan', operator: 'in', value: 'pro' }, ctx), false); // value must be a list
});

test('numeric comparisons only match numbers', () => {
  assert.equal(matchCondition({ attribute: 'age', operator: 'gt', value: 18 }, ctx), true);
  assert.equal(matchCondition({ attribute: 'age', operator: 'gte', value: 30 }, ctx), true);
  assert.equal(matchCondition({ attribute: 'age', operator: 'lt', value: 30 }, ctx), false);
  assert.equal(matchCondition({ attribute: 'age', operator: 'lte', value: 31 }, ctx), true);
  assert.equal(matchCondition({ attribute: 'plan', operator: 'gt', value: 18 }, ctx), false);
});

test('contains works for strings and arrays', () => {
  assert.equal(matchCondition({ attribute: 'email', operator: 'contains', value: '@example' }, ctx), true);
  assert.equal(matchCondition({ attribute: 'tags', operator: 'contains', value: 'beta' }, ctx), true);
  assert.equal(matchCondition({ attribute: 'tags', operator: 'contains', value: 'nope' }, ctx), false);
});

test('starts-with / ends-with / matches', () => {
  assert.equal(matchCondition({ attribute: 'email', operator: 'starts-with', value: 'alice' }, ctx), true);
  assert.equal(matchCondition({ attribute: 'email', operator: 'ends-with', value: '.com' }, ctx), true);
  assert.equal(matchCondition({ attribute: 'email', operator: 'matches', value: '^alice@.*\\.com$' }, ctx), true);
  assert.equal(matchCondition({ attribute: 'email', operator: 'matches', value: '[invalid(' }, ctx), false);
});

test('dot paths reach nested attributes', () => {
  assert.equal(matchCondition({ attribute: 'user.plan', operator: 'eq', value: 'team' }, ctx), true);
  assert.equal(matchCondition({ attribute: 'user.country', operator: 'eq', value: 'US' }, ctx), true);
});

test('missing attributes never match — rules fail closed', () => {
  assert.equal(matchCondition({ attribute: 'nope', operator: 'eq', value: 'x' }, ctx), false);
  assert.equal(matchCondition({ attribute: 'nope', operator: 'ne', value: 'x' }, ctx), false);
  assert.equal(matchCondition({ attribute: 'user.missing.deep', operator: 'eq', value: 'x' }, ctx), false);
});

test('unknown operators never match', () => {
  assert.equal(matchCondition({ attribute: 'plan', operator: 'wat', value: 'pro' }, ctx), false);
});

test('matchConditions is AND over all conditions', () => {
  const conds = [
    { attribute: 'plan', operator: 'eq', value: 'pro' },
    { attribute: 'age', operator: 'gte', value: 18 },
  ];
  assert.equal(matchConditions(conds, ctx), true);
  assert.equal(matchConditions([...conds, { attribute: 'plan', operator: 'eq', value: 'free' }], ctx), false);
  assert.equal(matchConditions([], ctx), true);
});

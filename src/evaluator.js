'use strict';

const { bucketFor } = require('./hash');
const { matchConditions } = require('./conditions');

/**
 * Flag evaluation.
 *
 * A flag:
 *   {
 *     key: "new-checkout",
 *     description: "...",
 *     enabled: true,                 // kill switch — false always serves defaultVariant
 *     variants: ["control", "treatment"],
 *     defaultVariant: "control",
 *     rules: [                        // first matching rule wins
 *       {
 *         conditions: [ { attribute, operator, value } ],
 *         variant: "treatment",
 *         percentage: 50,             // optional, 0-100; bucketed by bucketKey
 *         bucketKey: "userId"         // context attribute used for bucketing
 *       }
 *     ]
 *   }
 *
 * Environment overrides: flag.environments = { production: { enabled, rules } }
 * — an evaluation in an environment merges that environment's overrides
 * over the base flag, so a flag can roll out in staging while staying off
 * in production.
 *
 * Result: { key, variant, enabled, reason } where reason is one of
 * "disabled" | "no-rule" | "rule" | "rule-percentage" | "default".
 */

function resolveEnvironment(flag, environment) {
  if (!environment || !flag.environments) return flag;
  const override = flag.environments[environment];
  if (!override) return flag;
  return { ...flag, ...override, key: flag.key };
}

function evaluate(flag, context = {}, environment = null) {
  const resolved = resolveEnvironment(flag, environment);

  if (!resolved.enabled) {
    return { key: flag.key, variant: resolved.defaultVariant, enabled: false, reason: 'disabled' };
  }

  for (const rule of resolved.rules || []) {
    if (!matchConditions(rule.conditions || [], context)) continue;

    const percentage = rule.percentage === undefined ? 100 : rule.percentage;
    if (percentage >= 100) {
      return { key: flag.key, variant: rule.variant, enabled: true, reason: 'rule' };
    }
    if (percentage <= 0) continue;

    const bucketAttribute = rule.bucketKey || 'userId';
    const subject = context[bucketAttribute];
    // Without a subject to bucket on, a percentage rule cannot apply.
    if (subject === undefined || subject === null) continue;

    if (bucketFor(flag.key, String(subject)) < percentage) {
      return { key: flag.key, variant: rule.variant, enabled: true, reason: 'rule-percentage' };
    }
    // Subject fell outside the rollout: keep scanning later rules.
  }

  return { key: flag.key, variant: resolved.defaultVariant, enabled: true, reason: 'default' };
}

/** Evaluate many flags in one call; unknown keys resolve to null. */
function evaluateMany(store, keys, context = {}, environment = null) {
  const results = {};
  for (const key of keys) {
    const flag = store.get(key);
    results[key] = flag ? evaluate(flag, context, environment) : null;
  }
  return results;
}

module.exports = { evaluate, evaluateMany, resolveEnvironment };

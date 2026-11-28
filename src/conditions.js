'use strict';

/**
 * Targeting conditions.
 *
 * A condition tests one attribute of the evaluation context:
 *   { "attribute": "plan", "operator": "in", "value": ["pro", "team"] }
 *
 * Operators:
 *   eq, ne            — strict equality / inequality
 *   in, not-in        — membership in a list
 *   gt, gte, lt, lte  — numeric comparison (non-numbers never match)
 *   contains          — substring (string) or element (array)
 *   starts-with, ends-with — string prefix / suffix
 *   matches           — regex, given as a string pattern
 *
 * Attributes use dot paths ("user.plan") so nested context works.
 * A missing attribute never matches — rules fail closed.
 */

const OPERATORS = new Set([
  'eq', 'ne', 'in', 'not-in',
  'gt', 'gte', 'lt', 'lte',
  'contains', 'starts-with', 'ends-with', 'matches',
]);

function getAttribute(context, path) {
  let current = context;
  for (const part of String(path).split('.')) {
    if (current === null || current === undefined || typeof current !== 'object') {
      return undefined;
    }
    current = current[part];
  }
  return current;
}

function matchCondition(condition, context) {
  const { attribute, operator, value } = condition;
  if (typeof attribute !== 'string' || !OPERATORS.has(operator)) return false;
  const actual = getAttribute(context, attribute);
  if (actual === undefined) return false;

  switch (operator) {
    case 'eq': return actual === value;
    case 'ne': return actual !== value;
    case 'in': return Array.isArray(value) && value.includes(actual);
    case 'not-in': return Array.isArray(value) && !value.includes(actual);
    case 'gt': return typeof actual === 'number' && typeof value === 'number' && actual > value;
    case 'gte': return typeof actual === 'number' && typeof value === 'number' && actual >= value;
    case 'lt': return typeof actual === 'number' && typeof value === 'number' && actual < value;
    case 'lte': return typeof actual === 'number' && typeof value === 'number' && actual <= value;
    case 'contains':
      if (typeof actual === 'string' && typeof value === 'string') return actual.includes(value);
      if (Array.isArray(actual)) return actual.includes(value);
      return false;
    case 'starts-with':
      return typeof actual === 'string' && typeof value === 'string' && actual.startsWith(value);
    case 'ends-with':
      return typeof actual === 'string' && typeof value === 'string' && actual.endsWith(value);
    case 'matches': {
      if (typeof actual !== 'string' || typeof value !== 'string') return false;
      let re;
      try { re = new RegExp(value); } catch { return false; }
      return re.test(actual);
    }
    default: return false;
  }
}

/** All conditions in a rule must hold (AND semantics). */
function matchConditions(conditions, context) {
  if (!Array.isArray(conditions)) return false;
  return conditions.every((c) => matchCondition(c, context));
}

module.exports = { OPERATORS, getAttribute, matchCondition, matchConditions };

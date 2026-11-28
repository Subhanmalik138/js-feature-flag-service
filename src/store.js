'use strict';

/**
 * In-memory flag store with strict validation.
 *
 * The store owns the flag definitions only — persistence lives in
 * src/persistence.js and the audit trail in src/audit.js. Keeping the
 * store dumb makes the evaluation engine trivially testable.
 */

const KEY_PATTERN = /^[a-z0-9][a-z0-9_-]*$/;

function validateFlag(flag) {
  const errors = [];
  if (!flag || typeof flag !== 'object' || Array.isArray(flag)) {
    return ['flag must be an object'];
  }
  if (typeof flag.key !== 'string' || !KEY_PATTERN.test(flag.key)) {
    errors.push('key must be a lowercase slug (letters, digits, -, _)');
  }
  if (typeof flag.description !== 'string' || flag.description.trim() === '') {
    errors.push('description is required');
  }
  if (typeof flag.enabled !== 'boolean') {
    errors.push('enabled must be a boolean');
  }
  if (!Array.isArray(flag.variants) || flag.variants.length === 0 ||
      !flag.variants.every((v) => typeof v === 'string' && v !== '')) {
    errors.push('variants must be a non-empty array of strings');
  }
  if (typeof flag.defaultVariant !== 'string' ||
      !(flag.variants || []).includes(flag.defaultVariant)) {
    errors.push('defaultVariant must be one of variants');
  }
  for (const [i, rule] of (flag.rules || []).entries()) {
    if (!rule || typeof rule !== 'object') { errors.push(`rules[${i}] must be an object`); continue; }
    if (typeof rule.variant !== 'string' || !(flag.variants || []).includes(rule.variant)) {
      errors.push(`rules[${i}].variant must be one of variants`);
    }
    if (rule.percentage !== undefined &&
        (typeof rule.percentage !== 'number' || rule.percentage < 0 || rule.percentage > 100)) {
      errors.push(`rules[${i}].percentage must be between 0 and 100`);
    }
    if (!Array.isArray(rule.conditions)) {
      errors.push(`rules[${i}].conditions must be an array`);
    } else {
      for (const [j, c] of rule.conditions.entries()) {
        if (!c || typeof c.attribute !== 'string' || typeof c.operator !== 'string') {
          errors.push(`rules[${i}].conditions[${j}] needs attribute and operator`);
        }
      }
    }
  }
  if (flag.environments !== undefined) {
    if (typeof flag.environments !== 'object' || Array.isArray(flag.environments)) {
      errors.push('environments must be an object keyed by environment name');
    } else {
      for (const [name, override] of Object.entries(flag.environments)) {
        if (override.enabled !== undefined && typeof override.enabled !== 'boolean') {
          errors.push(`environments.${name}.enabled must be a boolean`);
        }
        if (override.rules !== undefined && !Array.isArray(override.rules)) {
          errors.push(`environments.${name}.rules must be an array`);
        }
      }
    }
  }
  return errors;
}

class FlagStore {
  constructor() {
    this.flags = new Map();
  }

  create(flag) {
    const errors = validateFlag(flag);
    if (errors.length > 0) {
      const err = new Error(`invalid flag: ${errors.join('; ')}`);
      err.code = 'VALIDATION';
      throw err;
    }
    if (this.flags.has(flag.key)) {
      const err = new Error(`flag "${flag.key}" already exists`);
      err.code = 'EXISTS';
      throw err;
    }
    const stored = structuredClone(flag);
    this.flags.set(stored.key, stored);
    return stored;
  }

  update(key, patch) {
    const existing = this.flags.get(key);
    if (!existing) {
      const err = new Error(`flag "${key}" not found`);
      err.code = 'NOT_FOUND';
      throw err;
    }
    const merged = { ...structuredClone(existing), ...patch, key };
    const errors = validateFlag(merged);
    if (errors.length > 0) {
      const err = new Error(`invalid flag: ${errors.join('; ')}`);
      err.code = 'VALIDATION';
      throw err;
    }
    this.flags.set(key, merged);
    return merged;
  }

  delete(key) {
    if (!this.flags.has(key)) {
      const err = new Error(`flag "${key}" not found`);
      err.code = 'NOT_FOUND';
      throw err;
    }
    this.flags.delete(key);
  }

  get(key) {
    const flag = this.flags.get(key);
    return flag ? structuredClone(flag) : null;
  }

  list() {
    return [...this.flags.values()].map((f) => structuredClone(f));
  }

  /** Replace the whole store — used when loading a snapshot. */
  loadAll(flags) {
    this.flags = new Map();
    for (const flag of flags) {
      const errors = validateFlag(flag);
      if (errors.length > 0) throw new Error(`invalid flag "${flag.key}": ${errors.join('; ')}`);
      this.flags.set(flag.key, structuredClone(flag));
    }
  }

  toJSON() {
    return this.list();
  }
}

module.exports = { FlagStore, validateFlag };

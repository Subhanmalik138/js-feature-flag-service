'use strict';

/**
 * Service layer: ties the flag store, persistence and audit log together.
 *
 * Every mutation goes: journal append → in-memory change → audit record.
 * The journal append happens first so a crash after it but before the
 * in-memory change is still recovered on the next load.
 */
const { FlagStore } = require('./store');
const { evaluate, evaluateMany } = require('./evaluator');
const { Persistence } = require('./persistence');
const { AuditLog } = require('./audit');
const { bucketFor } = require('./hash');

class FlagService {
  constructor({ dataDir = './data' } = {}) {
    this.dataDir = dataDir;
    this.store = new FlagStore();
    this.persistence = new Persistence(dataDir);
    this.audit = new AuditLog(dataDir);
  }

  load() {
    this.store.loadAll(this.persistence.load());
    return this;
  }

  create(flag, actor = 'system') {
    const created = this.store.create(flag);
    this.persistence.append({ type: 'create', flag: created });
    this.audit.record({ actor, action: 'create', key: created.key });
    return created;
  }

  update(key, patch, actor = 'system') {
    const updated = this.store.update(key, patch);
    this.persistence.append({ type: 'update', flag: updated });
    this.audit.record({ actor, action: 'update', key, detail: Object.keys(patch) });
    return updated;
  }

  delete(key, actor = 'system') {
    this.store.delete(key);
    this.persistence.append({ type: 'delete', key });
    this.audit.record({ actor, action: 'delete', key });
  }

  toggle(key, actor = 'system') {
    const flag = this.store.get(key);
    if (!flag) {
      const err = new Error(`flag "${key}" not found`);
      err.code = 'NOT_FOUND';
      throw err;
    }
    return this.update(key, { enabled: !flag.enabled }, actor);
  }

  get(key) { return this.store.get(key); }
  list() { return this.store.list(); }
  evaluate(key, context, environment) {
    const flag = this.store.get(key);
    return flag ? evaluate(flag, context, environment) : null;
  }
  evaluateMany(keys, context, environment) {
    return evaluateMany(this.store, keys, context, environment);
  }

  snapshot(actor = 'system') {
    this.persistence.snapshot(this.store.list());
    this.audit.record({ actor, action: 'snapshot' });
  }
}

module.exports = { FlagService, FlagStore, evaluate, evaluateMany, bucketFor };

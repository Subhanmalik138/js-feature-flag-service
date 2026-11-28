'use strict';

const fs = require('node:fs');
const path = require('node:path');

/**
 * Append-only audit trail.
 *
 * Every flag mutation is recorded with who did it (actor), what changed,
 * and when — the trail is append-only and never compacted, so the history
 * of a flag can be reconstructed after the fact. Entries are JSON lines,
 * newest last, so `tail` shows the latest activity.
 *
 * Entry: { at, actor, action, key, detail }
 *   action: create | update | delete | toggle | snapshot
 */

const AUDIT_FILE = 'audit.jsonl';

class AuditLog {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.auditPath = path.join(dataDir, AUDIT_FILE);
  }

  record({ actor = 'system', action, key = null, detail = null }) {
    fs.mkdirSync(this.dataDir, { recursive: true });
    const entry = { at: new Date().toISOString(), actor, action, key, detail };
    fs.appendFileSync(this.auditPath, JSON.stringify(entry) + '\n');
    return entry;
  }

  /** Newest-first entries, optionally filtered by flag key. */
  list({ key = null, limit = 100 } = {}) {
    if (!fs.existsSync(this.auditPath)) return [];
    const entries = fs.readFileSync(this.auditPath, 'utf8')
      .split('\n')
      .filter((l) => l.trim())
      .map((l) => JSON.parse(l));
    const filtered = key ? entries.filter((e) => e.key === key) : entries;
    return filtered.reverse().slice(0, limit);
  }
}

module.exports = { AuditLog };

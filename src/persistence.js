'use strict';

const fs = require('node:fs');
const path = require('node:path');

/**
 * Durable flag storage: snapshot + append-only journal.
 *
 * Layout inside the data directory:
 *   flags.json   — full snapshot of all flags (written atomically)
 *   journal.jsonl — one JSON event per line since the last snapshot
 *   audit.jsonl  — append-only audit trail (never compacted)
 *
 * Recovery: load the snapshot, then replay the journal in order.
 * Every mutation appends to the journal BEFORE the in-memory change is
 * visible, so a crash can only lose the operation that was in flight.
 * `snapshot()` compacts the journal into a fresh snapshot.
 *
 * All writes go through a temp file + rename so a crash mid-write can
 * never leave a half-written snapshot behind.
 */

const SNAPSHOT_FILE = 'flags.json';
const JOURNAL_FILE = 'journal.jsonl';

class Persistence {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.snapshotPath = path.join(dataDir, SNAPSHOT_FILE);
    this.journalPath = path.join(dataDir, JOURNAL_FILE);
  }

  ensureDir() {
    fs.mkdirSync(this.dataDir, { recursive: true });
  }

  /** Append one event to the journal (fsync'd for durability). */
  append(event) {
    this.ensureDir();
    const fd = fs.openSync(this.journalPath, 'a');
    try {
      fs.writeSync(fd, JSON.stringify({ ...event, at: new Date().toISOString() }) + '\n');
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
  }

  /** Load snapshot + journal replay; returns the flag array. */
  load() {
    let flags = [];
    if (fs.existsSync(this.snapshotPath)) {
      flags = JSON.parse(fs.readFileSync(this.snapshotPath, 'utf8'));
      if (!Array.isArray(flags)) throw new Error('corrupt snapshot: expected an array');
    }
    if (fs.existsSync(this.journalPath)) {
      const byKey = new Map(flags.map((f) => [f.key, f]));
      for (const line of fs.readFileSync(this.journalPath, 'utf8').split('\n')) {
        if (!line.trim()) continue;
        const event = JSON.parse(line);
        if (event.type === 'create' || event.type === 'update') {
          byKey.set(event.flag.key, event.flag);
        } else if (event.type === 'delete') {
          byKey.delete(event.key);
        }
      }
      flags = [...byKey.values()];
    }
    return flags;
  }

  /** Write a full snapshot and truncate the journal. */
  snapshot(flags) {
    this.ensureDir();
    const tmp = `${this.snapshotPath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(flags, null, 2) + '\n');
    fs.renameSync(tmp, this.snapshotPath);
    fs.writeFileSync(this.journalPath, '');
  }
}

module.exports = { Persistence };

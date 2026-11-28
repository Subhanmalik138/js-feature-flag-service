# FlagForge — Feature Flag Service

A zero-dependency feature flag service in Node.js: define flags with
targeting rules and percentage rollouts, evaluate them over HTTP or the
CLI, and keep an audit trail of every change.

## Why this exists

Shipping a feature to 100% of users on day one is a gamble. Feature flags
let you turn a feature on for a slice of users, target it by plan or
country, and kill it instantly when something goes wrong — without a
redeploy. FlagForge is a small, self-hosted version of that idea: one
process, files on disk, no database to run.

## Features

- **Targeting rules** — 12 operators (`eq`, `in`, `gt`, `contains`,
  `matches`, …) over any context attribute, including dot paths
  (`user.plan`). Rules are first-match-wins.
- **Percentage rollouts** — deterministic FNV-1a bucketing, so a user who
  sees a variant keeps seeing it across restarts. Different flags bucket
  the same user independently.
- **Environment overrides** — a flag can roll out in `staging` while
  staying off in `production`.
- **Durable storage** — append-only journal plus snapshots; a crash loses
  at most the operation in flight.
- **Audit log** — every create, update, delete and toggle is recorded
  with actor and timestamp.
- **HTTP API** — evaluation endpoints are public by design; admin
  endpoints accept an optional `X-Api-Key` (set `FLAGFORGE_API_KEY`).
- **CLI** — create, list, toggle, evaluate and serve without a running
  server.

## Design decisions

1. **Zero dependencies.** The whole service is Node's standard library.
   Fewer dependencies means fewer supply-chain surprises and a service
   that starts in milliseconds.
2. **Deterministic hashing, not randomness.** Rollouts use FNV-1a over
   `flagKey:subjectId`. A random coin flip per request would make the
   same user flip between variants on every page load.
3. **Journal + snapshot, not a database.** Flags change rarely and are
   read constantly, so an append-only log with periodic snapshots is
   the simplest durable store that still survives crashes — the same
   shape as a write-ahead log in a real database.
4. **Evaluation is pure.** The evaluator takes a flag and a context and
   returns a variant; it never touches the network or the disk. That
   makes it trivially testable and safe to embed in a hot path.
5. **Fail closed.** A missing context attribute never matches a rule,
   and a disabled flag always serves its default variant.

## Quick start

```bash
# Start the server (data lives in ./data)
node bin/flagforge.js serve --port 3000

# In another terminal, create a flag from the example
node bin/flagforge.js create --file examples/new-checkout.json

# Evaluate it for a user
node bin/flagforge.js evaluate new-checkout \
  --context '{"userId":"alice","plan":"pro","country":"US"}'
```

## Flag format

```json
{
  "key": "new-checkout",
  "description": "Redesigned checkout flow with one-click payment",
  "enabled": true,
  "variants": ["control", "treatment"],
  "defaultVariant": "control",
  "rules": [
    {
      "conditions": [
        { "attribute": "plan", "operator": "in", "value": ["pro", "team"] },
        { "attribute": "country", "operator": "not-in", "value": ["XX"] }
      ],
      "variant": "treatment",
      "percentage": 50,
      "bucketKey": "userId"
    }
  ],
  "environments": {
    "staging": {
      "enabled": true,
      "rules": [{ "conditions": [], "variant": "treatment", "percentage": 100 }]
    }
  }
}
```

Evaluation walks the rules in order. The first rule whose conditions all
match wins; if it has a `percentage` below 100, the subject (from
`bucketKey`, default `userId`) is hashed into a bucket 0–99 and only
serves the variant when the bucket is below the percentage — otherwise
evaluation falls through to later rules. With no matching rule, the
`defaultVariant` is served.

## HTTP API

| Method | Endpoint | Description |
| ------ | -------- | ----------- |
| GET | `/health` | Status and flag count |
| POST | `/v1/evaluate` | Evaluate one flag: `{ flagKey, context?, environment? }` |
| POST | `/v1/evaluate-batch` | Evaluate many: `{ keys, context?, environment? }` |
| GET | `/v1/flags` | List all flags |
| POST | `/v1/flags` | Create a flag |
| GET | `/v1/flags/:key` | Get one flag |
| PUT | `/v1/flags/:key` | Update a flag (partial) |
| DELETE | `/v1/flags/:key` | Delete a flag |
| POST | `/v1/flags/:key/toggle` | Flip `enabled` |
| GET | `/v1/audit?limit=&key=` | Audit trail, newest first |

```bash
curl -X POST localhost:3000/v1/evaluate \
  -H 'Content-Type: application/json' \
  -d '{"flagKey":"new-checkout","context":{"userId":"alice","plan":"pro"}}'
# {"key":"new-checkout","variant":"treatment","enabled":true,"reason":"rule-percentage"}
```

Evaluation reasons: `disabled` (kill switch off), `rule` (full rule
match), `rule-percentage` (matched and inside the rollout),
`default` (no rule matched).

## CLI

```
flagforge serve [--port 3000] [--data ./data]
flagforge create --file flag.json
flagforge list
flagforge get <key>
flagforge update <key> --file patch.json
flagforge delete <key>
flagforge toggle <key>
flagforge evaluate <key> --context '{...}' [--environment staging]
flagforge audit [--key <key>] [--limit 20]
flagforge snapshot
```

The CLI works directly on the data directory (`--data`, or
`FLAGFORGE_DATA`), so local administration needs no running server.

## Running tests

```bash
npm test   # node:test, no dependencies — 41 tests
```

## Project layout

```
src/
  hash.js         FNV-1a hashing and rollout bucketing
  conditions.js   Targeting-condition operators
  evaluator.js    Pure flag evaluation (+ environment overrides)
  store.js        Validated in-memory flag store
  persistence.js  Journal + snapshot durable storage
  audit.js        Append-only audit trail
  server.js       Zero-dependency HTTP API
  index.js        FlagService — store + persistence + audit
bin/flagforge.js  CLI
test/             node:test suites
examples/         Example flag definition
```

## License

MIT

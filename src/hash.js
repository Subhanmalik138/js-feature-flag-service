'use strict';

/**
 * Deterministic 32-bit FNV-1a hash.
 *
 * Used to bucket subjects into percentage rollouts. The same
 * (flagKey, subjectId) pair must always land in the same bucket, so a user
 * who sees a variant keeps seeing it across evaluations and restarts.
 * FNV-1a is fast, dependency-free, and uniform enough for bucketing.
 */
function fnv1a32(str) {
  let hash = 0x811c9dc5; // FNV offset basis
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    // Math.imul keeps the multiplication in 32-bit integer arithmetic.
    hash = Math.imul(hash, 0x01000193); // FNV prime
  }
  return hash >>> 0;
}

/**
 * Map a (flagKey, subjectId) pair to a bucket in [0, 100).
 * The flag key is part of the input so the same user lands in a different
 * bucket for every flag — otherwise every 50% rollout would select the
 * same half of users.
 */
function bucketFor(flagKey, subjectId) {
  return fnv1a32(`${flagKey}:${subjectId}`) % 100;
}

module.exports = { fnv1a32, bucketFor };

/*
 * Per-attempt order of questions and choices (assessment integrity, item 1). The order comes from a
 * seed derived from the attempt ID, so it is the same on every reload of one attempt but differs
 * between attempts. IDs never change: answers, stored drafts and scoring are keyed by question and
 * choice ID, so only what is displayed moves. This is not a secret: it only stops answer keys
 * written as positions ("1-B, 2-A") from working for everyone.
 */

/** FNV-1a: a 32-bit hash of the seed text. Not cryptographic, and it does not need to be. */
function hashSeed(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** mulberry32: a small deterministic generator of numbers in [0, 1). */
function generator(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A copy of `items` in an order fixed by `seed` (Fisher-Yates). The input is left as it is. */
export function seededShuffle<T>(items: readonly T[], seed: string): T[] {
  const random = generator(hashSeed(seed));
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j]!, result[i]!];
  }
  return result;
}

/**
 * The attempt's questions in its own order, each question's choices shuffled too (with a seed per
 * question, so one question's order says nothing about another's). True/false keeps its fixed order.
 */
export function orderForAttempt<Q extends { id: string; choices?: readonly unknown[] }>(attemptId: string, questions: readonly Q[]): Q[] {
  return seededShuffle(questions, `questions:${attemptId}`).map((q) =>
    q.choices ? { ...q, choices: seededShuffle(q.choices, `choices:${attemptId}:${q.id}`) } : q,
  );
}

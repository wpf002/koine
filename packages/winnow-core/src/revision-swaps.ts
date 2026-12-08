/**
 * Word swaps a revision team applies across the whole text.
 *
 * Measured on the Aruamu revision (scripts/measure-revisions.ts), most of
 * what revisers changed were decisions made once and applied everywhere: one
 * word for "men" became a word for "men and women" in about 550 verses,
 * `ikara` became `ghaze` in 153 of the 169 verses that had it. No verse-level
 * check predicts those. They can be learned, though, from the books a team
 * has already revised, and the verses still carrying the old word in the
 * books it has not reached yet are where the same decision is pending.
 */

import { foldCase, tokenize } from '@koine/usfm';

/** Two tokens this similar are one word respelled, not a revision. */
const RESPELLING_SIMILARITY = 0.75;

/**
 * The thresholds below were fixed before the first measured run and not
 * moved after it. A swap needs this many revised verses behind it, so one
 * reworded verse is not taken for a policy.
 */
const MIN_SWAP_VERSES = 5;
/**
 * Share of a word's verses in which the revisers dropped it. Below this the
 * change depends on context (a conjunction swapped in some clauses), and the
 * learned rule would mostly be wrong.
 */
const MIN_SWAP_RATE = 0.2;
/** Share of a word's drops that put the same replacement in its place. */
const MIN_PARTNER_SHARE = 0.5;

function editDistance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      const substitution = (previous[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1);
      current.push(Math.min((previous[j] ?? 0) + 1, (current[j - 1] ?? 0) + 1, substitution));
    }
    previous = current;
  }
  return previous[b.length] ?? 0;
}

function similarity(a: string, b: string): number {
  return 1 - editDistance(a, b) / Math.max(a.length, b.length, 1);
}

/** Tokens on each side that the longest common subsequence leaves unmatched. */
function unmatchedTokens(a: string[], b: string[]): { left: string[]; right: string[] } {
  const table = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      const row = table[i]!;
      row[j] =
        a[i] === b[j]
          ? (table[i + 1]![j + 1] ?? 0) + 1
          : Math.max(table[i + 1]![j] ?? 0, row[j + 1] ?? 0);
    }
  }
  const left: string[] = [];
  const right: string[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
    } else if ((table[i + 1]![j] ?? 0) >= (table[i]![j + 1] ?? 0)) {
      left.push(a[i++]!);
    } else {
      right.push(b[j++]!);
    }
  }
  left.push(...a.slice(i));
  right.push(...b.slice(j));
  return { left, right };
}

/** Case-folded tokens, the unit swaps are learned and matched in. */
export function revisionTokens(text: string): string[] {
  return tokenize(text).map(foldCase);
}

/**
 * Removes a token on one side that is two tokens of the other side written
 * together, in either direction. The Aruamu revision writes a number and its
 * counting word as one token (`14 plan` became `14plan`), which is spelling.
 */
function removeJoins(longer: string[], shorter: string[]): void {
  for (let index = longer.length - 1; index >= 0; index--) {
    const joined = longer[index]!;
    const first = shorter.findIndex(
      (head, position) =>
        joined.startsWith(head) &&
        head.length < joined.length &&
        shorter.some((tail, other) => other !== position && head + tail === joined),
    );
    if (first < 0) continue;
    const head = shorter[first]!;
    shorter.splice(first, 1);
    shorter.splice(shorter.indexOf(joined.slice(head.length)), 1);
    longer.splice(index, 1);
  }
}

/**
 * Tokens dropped and added between two editions of a verse. A dropped token
 * with a close match among the added ones is a respelling, and so is a word
 * joined or split, and both sides are removed, because an orthography change
 * is not a revision decision.
 */
export function revisionEdits(
  earlier: string,
  later: string,
): { dropped: string[]; added: string[] } {
  const { left, right } = unmatchedTokens(revisionTokens(earlier), revisionTokens(later));
  removeJoins(right, left);
  removeJoins(left, right);
  const added = [...right];
  const dropped: string[] = [];
  for (const token of left) {
    const index = added.findIndex((other) => similarity(token, other) >= RESPELLING_SIMILARITY);
    if (index < 0) dropped.push(token);
    else added.splice(index, 1);
  }
  return { dropped, added };
}

/** A word a revision team replaced across the text. */
export interface RevisionSwap {
  /** Case-folded token the earlier text used. */
  from: string;
  /** The replacement most often put in its place. */
  to: string;
  /** Revised verses that dropped `from`. */
  revisedVerses: number;
  /** Revised verses whose earlier text had `from`. */
  occurrences: number;
  /** revisedVerses / occurrences. */
  rate: number;
}

export interface RevisedVersePair {
  earlier: string;
  later: string;
}

function increment(counts: Map<string, number>, key: string): void {
  counts.set(key, (counts.get(key) ?? 0) + 1);
}

/**
 * Learns whole-text swaps from verses a team has revised. A swap is a word
 * dropped in at least MIN_SWAP_RATE of the verses that had it, with one
 * replacement in at least MIN_PARTNER_SHARE of those drops. Sorted by rate.
 */
export function deriveRevisionSwaps(pairs: readonly RevisedVersePair[]): RevisionSwap[] {
  const occurrences = new Map<string, number>();
  const drops = new Map<string, number>();
  const partners = new Map<string, Map<string, number>>();

  for (const pair of pairs) {
    for (const token of new Set(revisionTokens(pair.earlier))) increment(occurrences, token);
    const { dropped, added } = revisionEdits(pair.earlier, pair.later);
    const addedHere = new Set(added);
    for (const token of new Set(dropped)) {
      increment(drops, token);
      const counts = partners.get(token) ?? new Map<string, number>();
      for (const replacement of addedHere) increment(counts, replacement);
      partners.set(token, counts);
    }
  }

  const swaps: RevisionSwap[] = [];
  for (const [from, revisedVerses] of drops) {
    const seen = occurrences.get(from) ?? 0;
    const rate = revisedVerses / Math.max(seen, 1);
    if (revisedVerses < MIN_SWAP_VERSES || rate < MIN_SWAP_RATE) continue;
    const [to, together] = [...(partners.get(from) ?? [])].sort(
      (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
    )[0] ?? ['', 0];
    if (!to || together / revisedVerses < MIN_PARTNER_SHARE) continue;
    swaps.push({ from, to, revisedVerses, occurrences: seen, rate: Number(rate.toFixed(3)) });
  }
  return swaps.sort((a, b) => b.rate - a.rate || b.revisedVerses - a.revisedVerses);
}

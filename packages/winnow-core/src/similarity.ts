/**
 * String and token similarity primitives.
 *
 * Kept separate from the checks so they can be unit-tested against known
 * values and swapped for better implementations without touching check logic.
 */

import { foldCase, tokenize } from '@koine/usfm';

/** Levenshtein distance with an early-exit band. */
export function editDistance(a: string, b: string, maxDistance = Infinity): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  if (Math.abs(a.length - b.length) > maxDistance) return maxDistance + 1;

  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    let rowMin = curr[0]!;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const value = Math.min(curr[j - 1]! + 1, prev[j]! + 1, prev[j - 1]! + cost);
      curr[j] = value;
      if (value < rowMin) rowMin = value;
    }
    if (rowMin > maxDistance) return maxDistance + 1;
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j]!;
  }
  return prev[b.length]!;
}

/** 1 for identical strings, 0 for entirely different. Length-normalized. */
export function stringSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  const longest = Math.max(a.length, b.length);
  if (longest === 0) return 1;
  return 1 - editDistance(a, b) / longest;
}

/** Jaccard overlap of token sets, case- and diacritic-folded. */
export function tokenOverlap(a: string, b: string): number {
  const setA = new Set(tokenize(foldCase(a)));
  const setB = new Set(tokenize(foldCase(b)));
  if (setA.size === 0 && setB.size === 0) return 1;
  if (setA.size === 0 || setB.size === 0) return 0;

  let intersection = 0;
  for (const token of setA) if (setB.has(token)) intersection++;
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 1 : intersection / union;
}

/** Jaccard overlap of adjacent token pairs. Sensitive to order. */
export function bigramOverlap(a: string, b: string): number {
  const bigrams = (text: string): Set<string> => {
    const tokens = tokenize(foldCase(text));
    const out = new Set<string>();
    for (let i = 1; i < tokens.length; i++) out.add(`${tokens[i - 1]} ${tokens[i]}`);
    return out;
  };
  const setA = bigrams(a);
  const setB = bigrams(b);
  // One-token strings have no bigrams. Fall back rather than claiming a match.
  if (setA.size === 0 || setB.size === 0) return tokenOverlap(a, b);

  let intersection = 0;
  for (const g of setA) if (setB.has(g)) intersection++;
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 1 : intersection / union;
}

/**
 * Similarity that notices both vocabulary and word order.
 *
 * Set overlap alone is order-blind: reverse a sentence and its token set is
 * unchanged, so two passages worded in opposite orders score as identical.
 * Measured against injected defects, a pure set-overlap parallel-passage
 * check recovered 2 of 20 reordered passages. Mixing in bigram overlap, which
 * a reordering destroys, is what makes the comparison sensitive to syntax.
 */
export function sequenceAwareOverlap(a: string, b: string): number {
  return 0.5 * tokenOverlap(a, b) + 0.5 * bigramOverlap(a, b);
}

/** Median of a numeric array. Returns 0 for an empty array. */
export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((x, y) => x - y);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1]! + sorted[mid]!) / 2 : sorted[mid]!;
}

/**
 * Median absolute deviation. Preferred over standard deviation here because
 * translation corpora contain genuine outliers (genealogies, Psalm 119) that
 * would inflate a mean-based threshold and hide real problems.
 */
export function medianAbsoluteDeviation(values: number[], center?: number): number {
  if (values.length === 0) return 0;
  const mid = center ?? median(values);
  return median(values.map((v) => Math.abs(v - mid)));
}

/** Robust z-score using median and MAD. Falls back to 0 when MAD is 0. */
export function robustZScore(value: number, center: number, mad: number): number {
  if (mad === 0) return 0;
  // 1.4826 makes MAD a consistent estimator of sigma for normal data.
  return (value - center) / (1.4826 * mad);
}

/** Squash an unbounded score into 0..1 with a soft knee at `knee`. */
export function squash(value: number, knee = 3): number {
  const v = Math.abs(value);
  return v / (v + knee);
}

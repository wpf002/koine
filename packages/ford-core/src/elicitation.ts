/**
 * Elicitation planning.
 *
 * A field team gets a bounded number of hours with speakers before the money
 * or the goodwill runs out. The question is not whether to collect parallel
 * data, it is which data to collect first.
 *
 * The evidence says vocabulary coverage from parallel data is what predicts
 * translation quality, not grammatical description. So the objective here is
 * coverage of the source corpus, and specifically the number of verses that
 * become mostly-known, which is submodular. Greedy selection is within
 * (1 - 1/e) of optimal for that objective, which is good enough and runs in
 * milliseconds.
 */

import type { ElicitationItem } from '@koine/types';

export interface ConceptInfo {
  key: string;
  gloss: string;
  domain: string | null;
  /** Theologically load-bearing terms are elicited early regardless of frequency. */
  keyTerm: boolean;
}

/** One concept appearing in one verse, with how many tokens it accounts for. */
export interface ConceptOccurrence {
  conceptKey: string;
  verseRef: string;
  count: number;
}

export interface PlanInput {
  concepts: ConceptInfo[];
  occurrences: ConceptOccurrence[];
  /** Total content tokens per verse, for computing readability. */
  verseTokenCounts: Map<string, number>;
  /** How many concepts the team can realistically elicit. */
  budget: number;
  /** Concepts already collected. Excluded from the plan but counted as covered. */
  known?: string[];
  /** Share of a verse's tokens that must be known before it counts as readable. */
  readabilityThreshold?: number;
}

export interface ElicitationPlan {
  items: ElicitationItem[];
  /** Verses readable once the whole plan is collected. */
  readableVerses: number;
  totalVerses: number;
  /** Share of all corpus tokens the plan covers. */
  tokenCoverage: number;
}

/**
 * Greedy selection maximizing newly readable verses, then raw token coverage.
 *
 * Key terms are forced to the front of the plan. They are usually rare, so a
 * pure coverage objective would bury them, and a translation that renders
 * common words well and "covenant" badly is not a usable translation.
 */
export function planElicitation(input: PlanInput): ElicitationPlan {
  const threshold = input.readabilityThreshold ?? 0.8;
  const known = new Set(input.known ?? []);

  // concept -> verse -> token count
  const byConcept = new Map<string, Map<string, number>>();
  // verse -> tokens currently covered
  const coveredTokens = new Map<string, number>();
  let totalTokens = 0;

  for (const [, count] of input.verseTokenCounts) totalTokens += count;
  for (const ref of input.verseTokenCounts.keys()) coveredTokens.set(ref, 0);

  for (const occurrence of input.occurrences) {
    let verses = byConcept.get(occurrence.conceptKey);
    if (!verses) {
      verses = new Map();
      byConcept.set(occurrence.conceptKey, verses);
    }
    verses.set(occurrence.verseRef, (verses.get(occurrence.verseRef) ?? 0) + occurrence.count);
  }

  // Seed with what the team already has.
  for (const conceptKey of known) {
    const verses = byConcept.get(conceptKey);
    if (!verses) continue;
    for (const [ref, count] of verses) {
      coveredTokens.set(ref, (coveredTokens.get(ref) ?? 0) + count);
    }
  }

  const isReadable = (ref: string): boolean => {
    const total = input.verseTokenCounts.get(ref) ?? 0;
    if (total === 0) return false;
    return (coveredTokens.get(ref) ?? 0) / total >= threshold;
  };

  const readable = new Set<string>();
  for (const ref of input.verseTokenCounts.keys()) if (isReadable(ref)) readable.add(ref);

  const remaining = new Map(
    input.concepts.filter((c) => !known.has(c.key)).map((c) => [c.key, c] as const),
  );

  const items: ElicitationItem[] = [];
  let cumulativeTokens = 0;
  for (const value of coveredTokens.values()) cumulativeTokens += value;

  const budget = Math.min(input.budget, remaining.size);

  for (let rank = 1; rank <= budget; rank++) {
    let best: { concept: ConceptInfo; newVerses: number; newTokens: number } | null = null;

    for (const concept of remaining.values()) {
      const verses = byConcept.get(concept.key);
      if (!verses) continue;

      let newTokens = 0;
      let newVerses = 0;
      for (const [ref, count] of verses) {
        newTokens += count;
        if (readable.has(ref)) continue;
        const total = input.verseTokenCounts.get(ref) ?? 0;
        if (total === 0) continue;
        const after = (coveredTokens.get(ref) ?? 0) + count;
        if (after / total >= threshold) newVerses++;
      }

      // Key terms are boosted so they are collected in the first pass.
      const verseGain = newVerses + (concept.keyTerm ? 1_000_000 : 0);
      if (
        best === null ||
        verseGain > best.newVerses ||
        (verseGain === best.newVerses && newTokens > best.newTokens)
      ) {
        best = { concept, newVerses: verseGain, newTokens };
      }
    }

    if (!best || best.newTokens === 0) break;

    // Commit the pick.
    const verses = byConcept.get(best.concept.key);
    let committedNewVerses = 0;
    if (verses) {
      for (const [ref, count] of verses) {
        coveredTokens.set(ref, (coveredTokens.get(ref) ?? 0) + count);
        if (!readable.has(ref) && isReadable(ref)) {
          readable.add(ref);
          committedNewVerses++;
        }
      }
    }
    cumulativeTokens += best.newTokens;
    remaining.delete(best.concept.key);

    items.push({
      rank,
      conceptKey: best.concept.key,
      gloss: best.concept.gloss,
      domain: best.concept.domain,
      marginalCoverage: best.newTokens,
      cumulativeCoverage: totalTokens === 0 ? 0 : Number((cumulativeTokens / totalTokens).toFixed(4)),
      keyTerm: best.concept.keyTerm,
      newlyReadableVerses: committedNewVerses,
    });
  }

  return {
    items,
    readableVerses: readable.size,
    totalVerses: input.verseTokenCounts.size,
    tokenCoverage: totalTokens === 0 ? 0 : Number((cumulativeTokens / totalTokens).toFixed(4)),
  };
}

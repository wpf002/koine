/**
 * Concept frequency over a source corpus.
 *
 * Ford's elicitation planner picks which words a field team collects first. It
 * needs two things from the corpus, and only these two:
 *
 *   1. which concepts occur in which verses, and how many tokens each accounts
 *      for (`ConceptOccurrence[]`), and
 *   2. how many content tokens each verse has in total, so a verse can be
 *      called "readable" once enough of it is known (`Map<verseRef, number>`).
 *
 * This module computes both from a source-language corpus plus a concept
 * lexicon: a map from a stable concept key to the surface forms that realize
 * that concept in the source language. The lexicon is the human input — it is
 * where "to_forgive" becomes ["forgive", "forgave", "forgiveness", "pardon"].
 *
 * Independence note: `ConceptOccurrence` below is structurally identical to
 * the interface of the same name in `@koine/ford-core`. It is redeclared here
 * on purpose so the corpus loader does not depend on either engine, and so
 * neither engine can be made to depend on network I/O by accident. The shape
 * is small and stable; if it ever changes, this comment is the pointer.
 */

import { foldCase, tokenize } from '@koine/usfm';

// ---------------------------------------------------------------------------
// Shapes
// ---------------------------------------------------------------------------

/**
 * One concept appearing in one verse, with how many source tokens it accounts
 * for. Matches `ConceptOccurrence` in @koine/ford-core exactly.
 */
export interface ConceptOccurrence {
  conceptKey: string;
  verseRef: string;
  count: number;
}

/** The minimum a verse needs to be counted. `AlignedVerse` satisfies this. */
export interface FrequencyVerse {
  ref: string;
  text: string;
}

/**
 * Concept key -> the surface forms that realize it in the source language.
 * Forms may be multi-word ("pass away"); they are matched as token sequences.
 */
export type ConceptLexicon =
  | ReadonlyMap<string, readonly string[]>
  | Readonly<Record<string, readonly string[]>>;

export interface FrequencyOptions {
  /**
   * Tokens that carry no lexical content and should not count toward a verse's
   * total. Compared case- and diacritic-folded. Defaults to empty: an empty
   * stopword list simply means "every token is content", which is the right
   * default for a language whose function words we do not know.
   */
  stopwords?: Iterable<string>;
  /**
   * Treat runs of digits as content. Default false — verse numbers and
   * numerals inflate the denominator without being elicitable vocabulary.
   */
  countNumerals?: boolean;
}

export interface ConceptFrequencyResult {
  /** Feed straight into `planElicitation({ occurrences })`. */
  occurrences: ConceptOccurrence[];
  /** Feed straight into `planElicitation({ verseTokenCounts })`. */
  verseTokenCounts: Map<string, number>;
  /** Verses that produced no content tokens at all. Usually an import problem. */
  emptyVerses: string[];
  /** Lexicon entries that matched nothing. Usually a lexicon problem. */
  unusedConcepts: string[];
}

// ---------------------------------------------------------------------------
// Lexicon compilation
// ---------------------------------------------------------------------------

interface CompiledForm {
  /** Folded tokens of the surface form, in order. */
  tokens: string[];
  conceptKey: string;
}

function lexiconEntries(lexicon: ConceptLexicon): Array<[string, readonly string[]]> {
  if (lexicon instanceof Map) return [...lexicon.entries()];
  return Object.entries(lexicon as Record<string, readonly string[]>);
}

/**
 * Compile a lexicon into a phrase table keyed by folded form.
 *
 * Where two concepts claim the same surface form, the lexicographically first
 * concept key wins. That is arbitrary but deterministic, which is what matters:
 * an elicitation plan that reshuffles between runs cannot be reviewed.
 */
function compileLexicon(lexicon: ConceptLexicon): {
  byPhrase: Map<string, string>;
  maxPhraseTokens: number;
  keys: string[];
} {
  const byPhrase = new Map<string, string>();
  let maxPhraseTokens = 1;
  const keys: string[] = [];

  const compiled: CompiledForm[] = [];
  for (const [conceptKey, forms] of lexiconEntries(lexicon)) {
    keys.push(conceptKey);
    for (const form of forms ?? []) {
      const tokens = tokenize(foldCase(form));
      if (tokens.length === 0) continue;
      compiled.push({ tokens, conceptKey });
      if (tokens.length > maxPhraseTokens) maxPhraseTokens = tokens.length;
    }
  }

  compiled.sort((a, b) => a.conceptKey.localeCompare(b.conceptKey));
  for (const form of compiled) {
    const phrase = form.tokens.join(' ');
    if (!byPhrase.has(phrase)) byPhrase.set(phrase, form.conceptKey);
  }

  return { byPhrase, maxPhraseTokens, keys: keys.sort() };
}

// ---------------------------------------------------------------------------
// Counting
// ---------------------------------------------------------------------------

const NUMERIC = /^\p{N}+$/u;

/**
 * Count concept occurrences and content tokens across a corpus.
 *
 * Matching is greedy longest-first and non-overlapping: each token is claimed
 * by at most one concept. That matters because the planner sums these counts
 * against the verse total to decide readability, and double-counting a token
 * under two concepts would make verses look more covered than they are.
 *
 * A concept's `count` for a verse is the number of *content* tokens it claims
 * there. A phrase whose tokens are all stopwords therefore contributes zero,
 * which keeps `sum(counts) <= verseTokenCounts.get(ref)` an invariant the
 * planner can rely on.
 */
export function buildConceptOccurrences(
  verses: Iterable<FrequencyVerse>,
  conceptLexicon: ConceptLexicon,
  options: FrequencyOptions = {},
): ConceptFrequencyResult {
  const { byPhrase, maxPhraseTokens, keys } = compileLexicon(conceptLexicon);
  const stopwords = new Set<string>();
  for (const word of options.stopwords ?? []) stopwords.add(foldCase(word));
  const countNumerals = options.countNumerals ?? false;

  const isContent = (token: string): boolean => {
    if (stopwords.has(token)) return false;
    if (!countNumerals && NUMERIC.test(token)) return false;
    return true;
  };

  const verseTokenCounts = new Map<string, number>();
  const emptyVerses: string[] = [];
  const used = new Set<string>();

  // verseRef -> conceptKey -> claimed content tokens
  const perVerse = new Map<string, Map<string, number>>();

  for (const verse of verses) {
    const tokens = tokenize(foldCase(verse.text));

    let contentTokens = 0;
    for (const token of tokens) if (isContent(token)) contentTokens++;

    // A reference seen twice (some corpora repeat merged verses) accumulates
    // rather than overwriting, so nothing is silently lost.
    verseTokenCounts.set(verse.ref, (verseTokenCounts.get(verse.ref) ?? 0) + contentTokens);
    if (contentTokens === 0) emptyVerses.push(verse.ref);

    let counts = perVerse.get(verse.ref);
    if (!counts) {
      counts = new Map<string, number>();
      perVerse.set(verse.ref, counts);
    }

    for (let i = 0; i < tokens.length; ) {
      let matchedLength = 0;
      let matchedKey: string | undefined;

      const window = Math.min(maxPhraseTokens, tokens.length - i);
      for (let length = window; length >= 1; length--) {
        const phrase = tokens.slice(i, i + length).join(' ');
        const conceptKey = byPhrase.get(phrase);
        if (conceptKey !== undefined) {
          matchedLength = length;
          matchedKey = conceptKey;
          break;
        }
      }

      if (matchedKey === undefined) {
        i += 1;
        continue;
      }

      let claimed = 0;
      for (let k = i; k < i + matchedLength; k++) {
        if (isContent(tokens[k]!)) claimed++;
      }
      if (claimed > 0) {
        counts.set(matchedKey, (counts.get(matchedKey) ?? 0) + claimed);
        used.add(matchedKey);
      }
      i += matchedLength;
    }
  }

  const occurrences: ConceptOccurrence[] = [];
  for (const [verseRef, counts] of perVerse) {
    for (const [conceptKey, count] of counts) {
      occurrences.push({ conceptKey, verseRef, count });
    }
  }

  // Stable order: by concept, then by verse. Makes diffs and tests readable.
  occurrences.sort(
    (a, b) => a.conceptKey.localeCompare(b.conceptKey) || a.verseRef.localeCompare(b.verseRef),
  );

  return {
    occurrences,
    verseTokenCounts,
    emptyVerses,
    unusedConcepts: keys.filter((key) => !used.has(key)),
  };
}

/**
 * Total corpus tokens per concept.
 *
 * This is exactly what `Concept.corpusFrequency` stores, and what the
 * elicitation planner falls back on to break ties between concepts that unlock
 * the same number of verses.
 */
export function summarizeConceptFrequency(
  occurrences: readonly ConceptOccurrence[],
): Map<string, number> {
  const totals = new Map<string, number>();
  for (const occurrence of occurrences) {
    totals.set(occurrence.conceptKey, (totals.get(occurrence.conceptKey) ?? 0) + occurrence.count);
  }
  return totals;
}

/**
 * How many distinct verses each concept appears in.
 *
 * Document frequency, not token frequency: a concept that appears twenty times
 * in one verse is far less useful to a field team than one that appears once
 * in twenty verses, and only this number tells them apart.
 */
export function conceptVerseCounts(
  occurrences: readonly ConceptOccurrence[],
): Map<string, number> {
  const seen = new Map<string, Set<string>>();
  for (const occurrence of occurrences) {
    let refs = seen.get(occurrence.conceptKey);
    if (!refs) {
      refs = new Set<string>();
      seen.set(occurrence.conceptKey, refs);
    }
    refs.add(occurrence.verseRef);
  }
  const counts = new Map<string, number>();
  for (const [key, refs] of seen) counts.set(key, refs.size);
  return counts;
}

/**
 * A small English function-word list, offered as a convenience for corpora
 * whose source is English. Pass it as `options.stopwords`; it is deliberately
 * not the default, because the source language is not always English.
 */
export const ENGLISH_FUNCTION_WORDS: readonly string[] = [
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'been', 'but', 'by', 'did', 'do',
  'for', 'from', 'had', 'has', 'have', 'he', 'her', 'him', 'his', 'i', 'in',
  'is', 'it', 'its', 'me', 'my', 'not', 'of', 'on', 'or', 'our', 'shall',
  'she', 'so', 'that', 'the', 'their', 'them', 'then', 'there', 'they', 'this',
  'to', 'unto', 'up', 'us', 'was', 'we', 'were', 'what', 'when', 'which',
  'who', 'will', 'with', 'you', 'your',
];

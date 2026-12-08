/**
 * The checks.
 *
 * Every check is a pure function from a CheckContext to findings. No I/O, no
 * database, no network. That makes them testable against fixtures and keeps
 * the API layer thin.
 *
 * Each check produces a score in 0..1. The score is a claim about how likely
 * this is to be a real problem, and it is what the review queue sorts on.
 * Getting these calibrated matters more than adding more checks: a reviewer
 * with limited hours reads from the top and stops.
 */

import {
  containsWord,
  findEncodingIssues,
  normalizeForCompare,
  tokenize,
} from '@koine/usfm';
import type { Check, CheckContext, CheckFinding, Severity, VerseRecord } from '@koine/types';
import { buildParallelIndex } from './parallel-passages.js';
import { deriveRevisionSwaps, revisionTokens } from './revision-swaps.js';
import {
  median,
  medianAbsoluteDeviation,
  robustZScore,
  sequenceAwareOverlap,
  squash,
  tokenOverlap,
} from './similarity.js';

const clamp01 = (n: number): number => Math.min(1, Math.max(0, n));

function severityFromScore(score: number): Severity {
  if (score >= 0.75) return 'HIGH';
  if (score >= 0.45) return 'MEDIUM';
  return 'LOW';
}

// ---------------------------------------------------------------------------
// Key term consistency
// ---------------------------------------------------------------------------

/**
 * Most verses one grouped finding lists. A term the draft never renders could
 * miss in thousands of verses, and the reviewer needs the pattern, not every
 * row; the full count is kept in `missCount`.
 */
const MAX_GROUPED_VERSES = 500;

/**
 * Term score = floor + span x consistency. A term never rendered elsewhere
 * scores 0.35 (likely a term-list problem); one rendered everywhere else
 * scores 0.9. These set the 81.0% precision at depth 200 in CLAUDE.md.
 */
const TERM_SCORE_FLOOR = 0.35;
const TERM_SCORE_SPAN = 0.55;

/**
 * Flags key terms the draft fails to render with an approved rendering: one
 * finding per term, listing every verse that misses, anchored on the first.
 *
 * One finding per term rather than per verse is the Phase 2 fix. Measured on
 * Spanish with a 40-term derived list, per-verse findings put 531 term misses
 * into the queue and cut precision at depth 200 from 81.0% to 45.5%. The cause
 * was not bad terms: `israel` was rendered consistently in 98.1% of 2,297
 * occurrences and still produced 44 findings, each scoring near 0.9. A checker
 * resolves that with one decision about the rendering, so it is one entry.
 *
 * The score is driven by how consistently the term is rendered elsewhere in
 * the same project. A term rendered correctly in 95% of its occurrences and
 * missing in a few is a strong signal. A term that is all over the place is a
 * weak signal, and probably means the term list is wrong rather than the
 * draft, so it should not dominate the queue.
 */
export const termConsistencyCheck: Check = {
  type: 'TERM_INCONSISTENCY',
  label: 'Key term consistency',
  requiresMl: false,

  run(ctx: CheckContext): CheckFinding[] {
    const findings: CheckFinding[] = [];
    const drafted = ctx.verses
      .filter((v) => v.draft && v.draft.trim().length > 0)
      .sort((a, b) => a.ordinal - b.ordinal);

    for (const term of ctx.terms) {
      if (term.approved.length === 0) continue;

      const occurrences = drafted.filter((v) => containsWord(v.source, term.sourceLemma));
      const misses = occurrences.filter(
        (verse) => !term.approved.some((rendering) => containsWord(verse.draft!, rendering)),
      );
      const anchor = misses[0];
      if (!anchor) continue;

      const rendered = occurrences.length - misses.length;
      const consistency = rendered / occurrences.length;
      const score = clamp01(TERM_SCORE_FLOOR + TERM_SCORE_SPAN * consistency);
      findings.push({
        verseId: anchor.id,
        ref: anchor.ref,
        checkType: 'TERM_INCONSISTENCY',
        severity: severityFromScore(score),
        score,
        message:
          misses.length === 1
            ? `Source uses "${term.sourceLemma}" but the draft contains none of the approved renderings.`
            : `"${term.sourceLemma}" has none of its approved renderings in ${misses.length} of ${occurrences.length} verses.`,
        evidence: {
          sourceLemma: term.sourceLemma,
          gloss: term.gloss,
          approved: term.approved,
          occurrencesInProject: occurrences.length,
          renderedConsistently: rendered,
          consistency: Number(consistency.toFixed(3)),
          missCount: misses.length,
          verses: misses.slice(0, MAX_GROUPED_VERSES).map((verse) => ({
            verseId: verse.id,
            ref: verse.ref,
          })),
        },
      });
    }

    return findings;
  },
};

/** Flags renderings the team explicitly rejected. Always high severity. */
export const rejectedTermCheck: Check = {
  type: 'TERM_REJECTED',
  label: 'Rejected renderings',
  requiresMl: false,

  run(ctx: CheckContext): CheckFinding[] {
    const findings: CheckFinding[] = [];

    for (const verse of ctx.verses) {
      if (!verse.draft) continue;
      for (const term of ctx.terms) {
        for (const bad of term.rejected) {
          if (!containsWord(verse.draft, bad)) continue;
          findings.push({
            verseId: verse.id,
            ref: verse.ref,
            checkType: 'TERM_REJECTED',
            severity: 'HIGH',
            score: 0.95,
            message: `Draft uses "${bad}", a rendering this project rejected for "${term.sourceLemma}".`,
            evidence: {
              sourceLemma: term.sourceLemma,
              rejectedRendering: bad,
              approved: term.approved,
            },
          });
        }
      }
    }

    return findings;
  },
};

// ---------------------------------------------------------------------------
// Structural omission and addition
// ---------------------------------------------------------------------------

/**
 * Minimum verses in a book before that book gets its own baseline.
 * Below this the median is too noisy to beat the whole-project one.
 */
const MIN_BOOK_SAMPLE = 30;

/** Fewer drafted verses than this and there is no baseline to compare against. */
const MIN_STRUCTURAL_VERSES = 12;

/**
 * Structural score = floor + span x squash(excess over threshold). A verse just
 * over the threshold scores 0.3; one far over approaches 1.0. Part of the
 * measured baseline: 0.90% to 1.39% false positives, 100% omission recall.
 */
const STRUCTURAL_SCORE_FLOOR = 0.3;
const STRUCTURAL_SCORE_SPAN = 0.7;
/** Excess z, in robust SDs, at which the squashed score is halfway to its ceiling. */
const Z_SQUASH_SCALE = 2;
/**
 * With zero dispersion, a verse 40% off the single observed ratio is an
 * outlier; 0.6 is the excess at which the squashed score is halfway up.
 */
const UNIFORM_RELATIVE_THRESHOLD = 0.4;
const UNIFORM_SQUASH_SCALE = 0.6;

export interface StructuralThresholds {
  /** Relative-outlier threshold, in robust standard deviations of log ratio. */
  zThreshold: number;
  /**
   * A relative outlier must also be an absolute one. Without this, a verse whose
   * source is four tokens long trips the check on a single extra function word,
   * because one token moves its ratio by 0.25.
   */
  minTokenDelta: number;
}

/**
 * Measured against English: 0.90% to 1.39% false positives on four published
 * translations, 100% of injected omissions found.
 *
 * A related-source mode with lower thresholds was tested (scripts/
 * measure-related.ts) and dropped. On Malay against Indonesian, any z below 3
 * pushed false positives past 2.5% while the source alone already gave the
 * recall gain, so there was nothing for the mode to add.
 */
export const STRUCTURAL_THRESHOLDS: StructuralThresholds = { zThreshold: 3, minTokenDelta: 5 };

interface MeasuredVerse {
  verse: VerseRecord;
  sourceTokens: number;
  draftTokens: number;
  logRatio: number;
}

interface Baseline {
  center: number;
  mad: number;
  /** True when dispersion is zero and relative deviation is used instead. */
  uniform: boolean;
  /** What this verse was compared against, for the reviewer's benefit. */
  scope: string;
}

function measureVerses(verses: readonly VerseRecord[]): MeasuredVerse[] {
  const measured: MeasuredVerse[] = [];
  for (const verse of verses) {
    if (!verse.draft || verse.draft.trim().length === 0) continue;
    const sourceTokens = tokenize(verse.source).length;
    const draftTokens = tokenize(verse.draft).length;
    if (sourceTokens === 0 || draftTokens === 0) continue;
    measured.push({
      verse,
      sourceTokens,
      draftTokens,
      logRatio: Math.log(draftTokens / sourceTokens),
    });
  }
  return measured;
}

function baselineFor(values: number[], scope: string): Baseline {
  const center = median(values);
  const mad = medianAbsoluteDeviation(values, center);
  return { center, mad, uniform: mad === 0, scope };
}

function bookBaselines(
  measured: readonly MeasuredVerse[],
  projectBaseline: Baseline,
): Map<string, Baseline> {
  const byBook = new Map<string, number[]>();
  for (const m of measured) {
    const list = byBook.get(m.verse.book);
    if (list) list.push(m.logRatio);
    else byBook.set(m.verse.book, [m.logRatio]);
  }

  const baselines = new Map<string, Baseline>();
  for (const [book, values] of byBook) {
    if (values.length < MIN_BOOK_SAMPLE) continue;
    const baseline = baselineFor(values, book);
    // A book with no internal dispersion tells us less than the project does.
    if (baseline.uniform && !projectBaseline.uniform) continue;
    baselines.set(book, baseline);
  }
  return baselines;
}

/** How far a verse sits from its baseline and what that scores, or null when it is within range. */
function structuralDeviation(
  m: MeasuredVerse,
  baseline: Baseline,
  zThreshold: number,
): { deviation: number; score: number } | null {
  if (baseline.uniform) {
    // Zero dispersion. Any departure from the one observed ratio is the
    // clearest possible outlier, so fall back to relative deviation rather
    // than dividing by zero and reporting nothing.
    const relative = Math.abs(Math.expm1(m.logRatio - baseline.center));
    if (relative < UNIFORM_RELATIVE_THRESHOLD) return null;
    const excess = squash(relative - UNIFORM_RELATIVE_THRESHOLD, UNIFORM_SQUASH_SCALE);
    return {
      deviation: relative,
      score: clamp01(STRUCTURAL_SCORE_FLOOR + STRUCTURAL_SCORE_SPAN * excess),
    };
  }
  const z = robustZScore(m.logRatio, baseline.center, baseline.mad);
  if (Math.abs(z) < zThreshold) return null;
  const excess = squash(Math.abs(z) - zThreshold, Z_SQUASH_SCALE);
  return { deviation: z, score: clamp01(STRUCTURAL_SCORE_FLOOR + STRUCTURAL_SCORE_SPAN * excess) };
}

function structuralFinding(
  m: MeasuredVerse,
  baseline: Baseline,
  outlier: { deviation: number; score: number },
  expectedTokens: number,
  tokenDelta: number,
): CheckFinding {
  const isOmission = m.draftTokens < expectedTokens;
  return {
    verseId: m.verse.id,
    ref: m.verse.ref,
    checkType: isOmission ? 'STRUCTURAL_OMISSION' : 'STRUCTURAL_ADDITION',
    severity: severityFromScore(outlier.score),
    score: outlier.score,
    message: isOmission
      ? `Draft is much shorter than the rest of ${baseline.scope}. Possible omission.`
      : `Draft is much longer than the rest of ${baseline.scope}. Possible addition or explanation.`,
    evidence: {
      sourceTokens: m.sourceTokens,
      draftTokens: m.draftTokens,
      expectedTokens: Math.round(expectedTokens),
      tokenDelta: Math.round(tokenDelta),
      ratio: Number(Math.exp(m.logRatio).toFixed(3)),
      baselineRatio: Number(Math.exp(baseline.center).toFixed(3)),
      baselineScope: baseline.scope,
      // Which basis was used matters when reading the number: a robust
      // z-score and a relative deviation are not the same scale.
      basis: baseline.uniform ? 'relative-deviation' : 'robust-z-log',
      deviation: Number(outlier.deviation.toFixed(3)),
    },
  };
}

/**
 * Compares each verse's draft-to-source token ratio against the baseline for
 * its own book.
 *
 * Three things this gets wrong if done naively, each measured against a
 * published Indonesian translation of 16,536 verses that human consultants
 * had already checked and released:
 *
 * 1. A ratio is bounded below by zero and unbounded above, so its distribution
 *    is right-skewed and a symmetric band cannot fit both tails. In that
 *    corpus the median sat 0.97 above the 1st percentile and 1.90 below the
 *    99th. Working in log space makes the two sides comparable.
 *
 * 2. The expected ratio is a property of genre, not of translation quality.
 *    Per-book medians ran from 0.80 in Joshua to 1.48 in Titus, a spread of
 *    0.68 against a whole-Bible dispersion of 0.22. With one global baseline
 *    entire epistles fell outside the band, and Galatians alone flagged 34%
 *    of its verses. Each book is therefore compared against itself.
 *
 * 3. Short verses carry almost no information about ratio. Sources of 6 to 10
 *    tokens flagged at 21.6%, against 4.6% for sources of 41 or more.
 *    Requiring an absolute token gap as well as a relative one removes that
 *    bias.
 *
 * Median and MAD are used rather than mean and standard deviation because
 * genealogies and repeated formulae are genuine outliers that would otherwise
 * widen the threshold enough to hide real omissions.
 */
export function createStructuralCheck(fixed?: StructuralThresholds): Check {
  return {
    type: 'STRUCTURAL_OMISSION',
    label: 'Omitted or added content',
    requiresMl: false,

    run(ctx: CheckContext): CheckFinding[] {
      const { zThreshold, minTokenDelta } = fixed ?? STRUCTURAL_THRESHOLDS;
      const drafted = ctx.verses.filter((v) => v.draft && v.draft.trim().length > 0);
      if (drafted.length < MIN_STRUCTURAL_VERSES) return [];
      const measured = measureVerses(drafted);
      if (measured.length < MIN_STRUCTURAL_VERSES) return [];

      const projectBaseline = baselineFor(
        measured.map((m) => m.logRatio),
        'this project',
      );
      const byBook = bookBaselines(measured, projectBaseline);

      const findings: CheckFinding[] = [];
      for (const m of measured) {
        const baseline = byBook.get(m.verse.book) ?? projectBaseline;
        const expectedTokens = m.sourceTokens * Math.exp(baseline.center);
        const tokenDelta = Math.abs(m.draftTokens - expectedTokens);
        const outlier = structuralDeviation(m, baseline, zThreshold);
        if (!outlier) continue;
        // A relative outlier, but is it a real gap? One function word is not.
        if (tokenDelta < minTokenDelta) continue;
        findings.push(structuralFinding(m, baseline, outlier, expectedTokens, tokenDelta));
      }
      return findings;
    },
  };
}

export const structuralCheck: Check = createStructuralCheck();

// ---------------------------------------------------------------------------
// Untranslated text
// ---------------------------------------------------------------------------

/**
 * Share of a source verse's tokens that look like proper nouns before the
 * verse is considered a bare name list.
 */
const NAME_LIST_THRESHOLD = 0.8;

/**
 * Does this source verse consist almost entirely of names?
 *
 * Genealogies and town lists are the one place where an identical draft is
 * correct rather than lazy: "Serug, Nahor, Terah," is the same string in
 * English, Tagalog and Spanish because every token is a transliterated proper
 * noun. Measured against a published Tagalog Bible, these made up the entire
 * top of the review queue at priority 0.98 before this guard existed, which is
 * the worst possible place for a false positive.
 *
 * A token counts as name-like when it starts with an uppercase letter and is
 * not the first token of the verse, since a sentence-initial capital says
 * nothing.
 */
function looksLikeNameList(source: string): boolean {
  const tokens = tokenize(source);
  if (tokens.length === 0) return false;
  // A long verse of capitalized words is not a name list, it is a sentence.
  if (tokens.length > 12) return false;

  const candidates = tokens.slice(1);
  if (candidates.length === 0) return false;

  let nameLike = 0;
  for (const token of candidates) {
    const first = token[0];
    if (first && first === first.toUpperCase() && first !== first.toLowerCase()) nameLike++;
  }
  return nameLike / candidates.length >= NAME_LIST_THRESHOLD;
}

/**
 * Catches drafts that are still the source text. This happens more than
 * anyone likes to admit: copy-paste during setup, a placeholder that survived
 * review, an import that filled the draft column from the wrong file.
 *
 * Skips verses that are nothing but proper nouns, where an identical draft is
 * the right answer. See {@link looksLikeNameList}.
 */
export const untranslatedCheck: Check = {
  type: 'UNTRANSLATED',
  label: 'Untranslated draft',
  requiresMl: false,

  run(ctx: CheckContext): CheckFinding[] {
    const findings: CheckFinding[] = [];

    for (const verse of ctx.verses) {
      if (!verse.draft || verse.draft.trim().length === 0) continue;
      if (looksLikeNameList(verse.source)) continue;

      const sameText = normalizeForCompare(verse.draft) === normalizeForCompare(verse.source);
      const overlap = tokenOverlap(verse.source, verse.draft);

      if (!sameText && overlap < 0.9) continue;

      const score = sameText ? 0.98 : 0.8;
      findings.push({
        verseId: verse.id,
        ref: verse.ref,
        checkType: 'UNTRANSLATED',
        severity: 'HIGH',
        score,
        message: sameText
          ? 'Draft is identical to the source text.'
          : 'Draft shares almost all tokens with the source text.',
        evidence: {
          tokenOverlap: Number(overlap.toFixed(3)),
          identical: sameText,
          sample: verse.draft.slice(0, 120),
        },
      });
    }

    return findings;
  },
};

// ---------------------------------------------------------------------------
// Encoding
// ---------------------------------------------------------------------------

const ENCODING_SCORES: Record<string, number> = {
  'replacement-character': 0.85,
  'control-character': 0.7,
  'byte-order-mark': 0.5,
  'mixed-script': 0.35,
};

/** Character-level corruption. Cheap, deterministic, and a real problem. */
export const encodingCheck: Check = {
  type: 'ENCODING',
  label: 'Character encoding',
  requiresMl: false,

  run(ctx: CheckContext): CheckFinding[] {
    const findings: CheckFinding[] = [];

    for (const verse of ctx.verses) {
      if (!verse.draft) continue;
      const issues = findEncodingIssues(verse.draft);
      if (issues.length === 0) continue;

      const score = Math.max(...issues.map((i) => ENCODING_SCORES[i.kind] ?? 0.3));
      findings.push({
        verseId: verse.id,
        ref: verse.ref,
        checkType: 'ENCODING',
        severity: severityFromScore(score),
        score,
        message: `Character-level problem in the draft: ${issues.map((i) => i.kind).join(', ')}.`,
        evidence: { issues },
      });
    }

    return findings;
  },
};

// ---------------------------------------------------------------------------
// Parallel passages
// ---------------------------------------------------------------------------

/**
 * Where the source text says the same thing in two places, the draft should
 * too. Divergence is not automatically wrong, but it is always worth a look,
 * and spotting it requires no knowledge of the target language. That makes
 * this check usable by a community reviewer rather than a consultant, which is
 * the whole point of the product.
 */
export const parallelPassageCheck: Check = {
  type: 'PARALLEL_PASSAGE_MISMATCH',
  label: 'Parallel passage divergence',
  requiresMl: false,

  run(ctx: CheckContext): CheckFinding[] {
    const byRef = new Map(ctx.verses.map((v) => [v.ref, v]));
    const index = buildParallelIndex();
    const seen = new Set<string>();
    const findings: CheckFinding[] = [];

    for (const [ref, pairs] of index) {
      const verseA = byRef.get(ref);
      if (!verseA?.draft) continue;

      for (const pair of pairs) {
        const otherRef = pair.a === ref ? pair.b : pair.a;
        const key = [ref, otherRef].sort().join('|');
        if (seen.has(key)) continue;

        const verseB = byRef.get(otherRef);
        if (!verseB?.draft) continue;
        seen.add(key);

        // Sequence-aware on purpose. Set overlap alone cannot see a
        // reordering, and a passage reworded in a different order is exactly
        // the kind of divergence this check exists to surface.
        const sourceOverlap = sequenceAwareOverlap(verseA.source, verseB.source);
        // Only meaningful when the source really does repeat itself.
        if (sourceOverlap < 0.35) continue;

        const draftOverlap = sequenceAwareOverlap(verseA.draft, verseB.draft!);
        const delta = sourceOverlap - draftOverlap;
        if (delta < 0.25) continue;

        const kindWeight = pair.kind === 'quotation' ? 1 : pair.kind === 'synoptic' ? 0.9 : 0.8;
        const score = clamp01(delta * 1.4 * kindWeight);

        findings.push({
          verseId: verseA.id,
          ref: verseA.ref,
          checkType: 'PARALLEL_PASSAGE_MISMATCH',
          severity: severityFromScore(score),
          score,
          message: `Source repeats itself at ${otherRef} (${pair.label}) but the drafts diverge.`,
          evidence: {
            pairedRef: otherRef,
            pairKind: pair.kind,
            label: pair.label,
            sourceOverlap: Number(sourceOverlap.toFixed(3)),
            draftOverlap: Number(draftOverlap.toFixed(3)),
            pairedDraft: verseB.draft,
          },
        });
      }
    }

    return findings;
  },
};

// ---------------------------------------------------------------------------
// Semantic drift
// ---------------------------------------------------------------------------

/**
 * Uses quality-estimation scores from the ML service, comparing the source
 * against a back-translation of the draft.
 *
 * This is the only check that needs the ML service. When scores are absent the
 * check returns nothing rather than guessing, so the product stays useful
 * offline and in the field, where it will often run without a GPU or a
 * network.
 */
export const semanticDriftCheck: Check = {
  type: 'SEMANTIC_DRIFT',
  label: 'Semantic drift',
  requiresMl: true,

  run(ctx: CheckContext): CheckFinding[] {
    const scores = ctx.semanticScores;
    if (!scores || scores.size === 0) return [];

    const findings: CheckFinding[] = [];
    for (const verse of ctx.verses) {
      if (!verse.draft || !verse.backTrans) continue;
      const similarity = scores.get(verse.id);
      if (similarity === undefined) continue;
      if (similarity >= 0.6) continue;

      const score = clamp01(1 - similarity);
      findings.push({
        verseId: verse.id,
        ref: verse.ref,
        checkType: 'SEMANTIC_DRIFT',
        severity: severityFromScore(score),
        score,
        message: 'Back-translation diverges in meaning from the source.',
        evidence: {
          similarity: Number(similarity.toFixed(3)),
          backTranslation: verse.backTrans,
        },
      });
    }

    return findings;
  },
};

// ---------------------------------------------------------------------------
// Revision swaps
// ---------------------------------------------------------------------------

/**
 * Score = floor + span x rate: the share of revised verses that took the swap
 * is the claim about the verses that have not been revised. A swap applied
 * everywhere scores 0.9; one applied in a fifth of verses scores 0.42.
 */
const SWAP_SCORE_FLOOR = 0.3;
const SWAP_SCORE_SPAN = 0.6;

/**
 * Learns swaps from the verses that have a revision (draft against revision)
 * and flags the unrevised verses whose draft still has the old word. One
 * finding per swap, listing those verses and anchored on the first, for the
 * same reason term findings are grouped: the reviewer applies one decision,
 * so it is one queue entry, not hundreds.
 *
 * Measured on Aruamu with the Gospels and Acts revised: across the 44 swaps
 * that fire on Romans to Revelation, 34.7% of flagged verses had the old word
 * dropped by the revisers, and the flagged verses were revised 1.17x as often
 * as length-matched ones (the existing checks reach 1.05x). The learned rate
 * overstates the held-out rate for the strongest swaps (93% learned, 57% held
 * out, on 28 verses), so a HIGH swap finding is less certain than it reads.
 */
export const revisionSwapCheck: Check = {
  type: 'REVISION_SWAP',
  label: 'Revision swaps',
  requiresMl: false,

  run(ctx: CheckContext): CheckFinding[] {
    const drafted = ctx.verses.filter((verse) => verse.draft && verse.draft.trim().length > 0);
    const swaps = deriveRevisionSwaps(
      drafted
        .filter((verse) => verse.revision && verse.revision.trim().length > 0)
        .map((verse) => ({ earlier: verse.draft!, later: verse.revision! })),
    );
    if (swaps.length === 0) return [];

    const unrevised = drafted
      .filter((verse) => !verse.revision || verse.revision.trim().length === 0)
      .sort((a, b) => a.ordinal - b.ordinal)
      .map((verse) => ({ verse, tokens: new Set(revisionTokens(verse.draft!)) }));

    const findings: CheckFinding[] = [];
    for (const swap of swaps) {
      const pending = unrevised.filter(({ tokens }) => tokens.has(swap.from)).map(({ verse }) => verse);
      const anchor = pending[0];
      if (!anchor) continue;
      const score = Math.min(1, SWAP_SCORE_FLOOR + SWAP_SCORE_SPAN * swap.rate);
      findings.push({
        verseId: anchor.id,
        ref: anchor.ref,
        checkType: 'REVISION_SWAP',
        severity: severityFromScore(score),
        score,
        message: `Revised verses changed "${swap.from}" to "${swap.to}" in ${Math.round(swap.rate * 100)}% of cases; ${pending.length} unrevised ${pending.length === 1 ? 'verse still has' : 'verses still have'} it.`,
        evidence: {
          from: swap.from,
          to: swap.to,
          rate: swap.rate,
          revisedVerses: swap.revisedVerses,
          occurrences: swap.occurrences,
          pendingCount: pending.length,
          verses: pending.slice(0, MAX_GROUPED_VERSES).map((verse) => ({
            verseId: verse.id,
            ref: verse.ref,
          })),
        },
      });
    }
    return findings;
  },
};

export const ALL_CHECKS: readonly Check[] = [
  termConsistencyCheck,
  rejectedTermCheck,
  structuralCheck,
  untranslatedCheck,
  encodingCheck,
  parallelPassageCheck,
  semanticDriftCheck,
  revisionSwapCheck,
];

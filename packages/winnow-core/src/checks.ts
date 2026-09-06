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
import type { Check, CheckContext, CheckFinding, Severity } from '@koine/types';
import { buildParallelIndex } from './parallel-passages.js';
import {
  median,
  medianAbsoluteDeviation,
  robustZScore,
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
 * Flags verses where the source uses a key term but the draft uses none of the
 * renderings the team approved.
 *
 * The score is driven by how consistently the term is rendered elsewhere in
 * the same project. A term rendered correctly in 95% of its occurrences and
 * missing in one is a strong signal. A term that is all over the place is a
 * weak signal, and probably means the term list is wrong rather than the
 * draft, so it should not dominate the queue.
 */
export const termConsistencyCheck: Check = {
  type: 'TERM_INCONSISTENCY',
  label: 'Key term consistency',
  requiresMl: false,

  run(ctx: CheckContext): CheckFinding[] {
    const findings: CheckFinding[] = [];
    const drafted = ctx.verses.filter((v) => v.draft && v.draft.trim().length > 0);

    for (const term of ctx.terms) {
      if (term.approved.length === 0) continue;

      const occurrences = drafted.filter((v) => containsWord(v.source, term.sourceLemma));
      if (occurrences.length === 0) continue;

      const hits: typeof occurrences = [];
      const misses: typeof occurrences = [];
      for (const verse of occurrences) {
        const draft = verse.draft!;
        const matched = term.approved.some((rendering) => containsWord(draft, rendering));
        if (matched) hits.push(verse);
        else misses.push(verse);
      }

      // Consistency of the term across the project, in 0..1.
      const consistency = occurrences.length === 0 ? 0 : hits.length / occurrences.length;

      for (const verse of misses) {
        // A term that is otherwise rendered consistently makes a miss suspicious.
        // A term rendered inconsistently everywhere is more likely a bad term list.
        const score = clamp01(0.35 + 0.55 * consistency);
        findings.push({
          verseId: verse.id,
          ref: verse.ref,
          checkType: 'TERM_INCONSISTENCY',
          severity: severityFromScore(score),
          score,
          message: `Source uses "${term.sourceLemma}" but the draft contains none of the approved renderings.`,
          evidence: {
            sourceLemma: term.sourceLemma,
            gloss: term.gloss,
            approved: term.approved,
            occurrencesInProject: occurrences.length,
            renderedConsistently: hits.length,
            consistency: Number(consistency.toFixed(3)),
          },
        });
      }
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
 * Compares the draft-to-source token ratio of each verse against the project's
 * own median ratio.
 *
 * Absolute length means nothing across languages; a verse that is 40% shorter
 * than every other verse in the same translation means something. Uses median
 * and MAD rather than mean and standard deviation, because genealogies and
 * repeated formulae are genuine outliers that would otherwise widen the
 * threshold enough to hide real omissions.
 */
export const structuralCheck: Check = {
  type: 'STRUCTURAL_OMISSION',
  label: 'Omitted or added content',
  requiresMl: false,

  run(ctx: CheckContext): CheckFinding[] {
    const drafted = ctx.verses.filter((v) => v.draft && v.draft.trim().length > 0);
    if (drafted.length < 12) return []; // Too few verses to establish a baseline.

    const ratios = new Map<string, number>();
    for (const verse of drafted) {
      const sourceTokens = tokenize(verse.source).length;
      const draftTokens = tokenize(verse.draft!).length;
      if (sourceTokens === 0) continue;
      ratios.set(verse.id, draftTokens / sourceTokens);
    }

    const values = [...ratios.values()];
    if (values.length < 12) return [];

    const center = median(values);
    const mad = medianAbsoluteDeviation(values, center);
    if (center === 0) return [];

    // A corpus with zero dispersion is not a reason to stay silent. It is the
    // opposite: if every other verse has an identical ratio, the one verse that
    // does not is the most obvious outlier there is. Fall back to relative
    // deviation from the median so a uniform corpus with one bad verse still
    // reports it, rather than dividing by zero and returning nothing.
    const uniform = mad === 0;

    const findings: CheckFinding[] = [];
    for (const verse of drafted) {
      const ratio = ratios.get(verse.id);
      if (ratio === undefined) continue;

      let deviation: number;
      let score: number;

      if (uniform) {
        const relative = Math.abs(ratio - center) / center;
        if (relative < 0.4) continue;
        deviation = relative;
        score = clamp01(0.3 + 0.7 * squash(relative - 0.4, 0.6));
      } else {
        const z = robustZScore(ratio, center, mad);
        if (Math.abs(z) < 2.5) continue;
        deviation = z;
        score = clamp01(0.3 + 0.7 * squash(Math.abs(z) - 2.5, 2));
      }

      const isOmission = ratio < center;

      findings.push({
        verseId: verse.id,
        ref: verse.ref,
        checkType: isOmission ? 'STRUCTURAL_OMISSION' : 'STRUCTURAL_ADDITION',
        severity: severityFromScore(score),
        score,
        message: isOmission
          ? 'Draft is much shorter than this project’s typical ratio. Possible omission.'
          : 'Draft is much longer than this project’s typical ratio. Possible addition or explanation.',
        evidence: {
          sourceTokens: tokenize(verse.source).length,
          draftTokens: tokenize(verse.draft!).length,
          ratio: Number(ratio.toFixed(3)),
          projectMedianRatio: Number(center.toFixed(3)),
          // Which basis was used matters when reading the number: a robust
          // z-score and a relative deviation are not the same scale.
          basis: uniform ? 'relative-deviation' : 'robust-z',
          deviation: Number(deviation.toFixed(3)),
        },
      });
    }

    return findings;
  },
};

// ---------------------------------------------------------------------------
// Untranslated text
// ---------------------------------------------------------------------------

/**
 * Catches drafts that are still the source text. This happens more than
 * anyone likes to admit: copy-paste during setup, a placeholder that survived
 * review, an import that filled the draft column from the wrong file.
 */
export const untranslatedCheck: Check = {
  type: 'UNTRANSLATED',
  label: 'Untranslated draft',
  requiresMl: false,

  run(ctx: CheckContext): CheckFinding[] {
    const findings: CheckFinding[] = [];

    for (const verse of ctx.verses) {
      if (!verse.draft || verse.draft.trim().length === 0) continue;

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

        const sourceOverlap = tokenOverlap(verseA.source, verseB.source);
        // Only meaningful when the source really does repeat itself.
        if (sourceOverlap < 0.45) continue;

        const draftOverlap = tokenOverlap(verseA.draft, verseB.draft!);
        const delta = sourceOverlap - draftOverlap;
        if (delta < 0.3) continue;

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

export const ALL_CHECKS: readonly Check[] = [
  termConsistencyCheck,
  rejectedTermCheck,
  structuralCheck,
  untranslatedCheck,
  encodingCheck,
  parallelPassageCheck,
  semanticDriftCheck,
];

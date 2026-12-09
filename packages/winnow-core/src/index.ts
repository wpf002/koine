/**
 * Winnow: translation QA triage.
 *
 * The bottleneck in Bible translation is not drafting, it is checking. Drafts
 * sit in queues for months or years waiting on a scarce consultant. Winnow
 * does not try to replace that judgement. It decides what the consultant
 * should look at first.
 *
 * So the product is the ordering. Everything here exists to produce a ranked
 * queue that a reviewer can work top-down and stop when their time runs out,
 * having seen the worst of it.
 */

export * from './checks.js';
export * from './similarity.js';
export * from './parallel-passages.js';
export * from './revision-swaps.js';

import type { Check, CheckContext, CheckFinding, CheckType } from '@koine/types';
import { ALL_CHECKS } from './checks.js';

export interface RankedFinding extends CheckFinding {
  /**
   * Queue position score in 0..1. Blends the check's own confidence with
   * corroboration from other checks firing on the same verse.
   */
  priority: number;
}

export interface CheckRunResult {
  findings: RankedFinding[];
  /** Which checks actually ran, and what each produced. */
  summary: Array<{ type: CheckType; label: string; findings: number; skipped: boolean; error?: string }>;
  versesExamined: number;
}

/**
 * Combine independent per-check probabilities into a single confidence that
 * something is wrong with this verse.
 *
 * Treats checks as independent evidence, which is not strictly true (a verse
 * that is untranslated will also trip the term check) but is close enough to
 * be useful and errs toward surfacing the verse. Distinct check types only, so
 * one noisy check cannot stack a verse to the top on its own.
 */
export function combineEvidence(scores: number[]): number {
  if (scores.length === 0) return 0;
  let complement = 1;
  for (const score of scores) complement *= 1 - Math.min(1, Math.max(0, score));
  return 1 - complement;
}

/**
 * Rank findings for review.
 *
 * A finding's priority is mostly its own score, nudged by whether other
 * checks agree that this verse is a problem. Two mediocre signals pointing at
 * the same verse should outrank one mediocre signal on its own.
 */
export function prioritize(findings: CheckFinding[]): RankedFinding[] {
  const byVerse = new Map<string, Map<CheckType, number>>();
  for (const finding of findings) {
    let perType = byVerse.get(finding.verseId);
    if (!perType) {
      perType = new Map();
      byVerse.set(finding.verseId, perType);
    }
    // Keep the strongest score per check type on this verse.
    const existing = perType.get(finding.checkType) ?? 0;
    if (finding.score > existing) perType.set(finding.checkType, finding.score);
  }

  const verseConfidence = new Map<string, number>();
  for (const [verseId, perType] of byVerse) {
    verseConfidence.set(verseId, combineEvidence([...perType.values()]));
  }

  return findings
    .map((finding) => ({
      ...finding,
      priority: Number(
        (0.7 * finding.score + 0.3 * (verseConfidence.get(finding.verseId) ?? 0)).toFixed(4),
      ),
    }))
    .sort((a, b) => b.priority - a.priority || a.ref.localeCompare(b.ref));
}

/**
 * Run the enabled checks over a context.
 *
 * A check that throws is recorded and skipped rather than failing the run. A
 * partial queue is useful; a crashed run is not.
 */
export function runChecks(
  ctx: CheckContext,
  options: { enabled?: CheckType[]; checks?: readonly Check[] } = {},
): CheckRunResult {
  const registry = options.checks ?? ALL_CHECKS;
  const enabled = options.enabled;

  const findings: CheckFinding[] = [];
  const summary: CheckRunResult['summary'] = [];

  for (const check of registry) {
    const shouldRun = !enabled || enabled.includes(check.type);
    if (!shouldRun) {
      summary.push({ type: check.type, label: check.label, findings: 0, skipped: true });
      continue;
    }

    try {
      const produced = check.run(ctx);
      findings.push(...produced);
      summary.push({
        type: check.type,
        label: check.label,
        findings: produced.length,
        skipped: false,
      });
    } catch (error) {
      summary.push({
        type: check.type,
        label: check.label,
        findings: 0,
        skipped: true,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  return {
    findings: prioritize(findings),
    summary,
    versesExamined: ctx.verses.length,
  };
}

export interface VerseRollup {
  verseId: string;
  ref: string;
  confidence: number;
  checkTypes: CheckType[];
  topMessage: string;
}

/** Collapse findings to one row per verse, for a reviewer working verse by verse. */
export function rollupByVerse(findings: RankedFinding[]): VerseRollup[] {
  const groups = new Map<string, RankedFinding[]>();
  for (const finding of findings) {
    const list = groups.get(finding.verseId);
    if (list) list.push(finding);
    else groups.set(finding.verseId, [finding]);
  }

  const rollups: VerseRollup[] = [];
  for (const [verseId, group] of groups) {
    const sorted = [...group].sort((a, b) => b.priority - a.priority);
    const top = sorted[0]!;
    const types = [...new Set(sorted.map((f) => f.checkType))];
    const perType = new Map<CheckType, number>();
    for (const f of sorted) {
      if ((perType.get(f.checkType) ?? 0) < f.score) perType.set(f.checkType, f.score);
    }
    rollups.push({
      verseId,
      ref: top.ref,
      confidence: Number(combineEvidence([...perType.values()]).toFixed(4)),
      checkTypes: types,
      topMessage: top.message,
    });
  }

  return rollups.sort((a, b) => b.confidence - a.confidence || a.ref.localeCompare(b.ref));
}
export * from './verdicts.js';
export * from './export.js';

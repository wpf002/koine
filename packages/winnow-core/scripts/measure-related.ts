/**
 * Does a related source catch more than a gateway source? (Roadmap Phase 3.)
 *
 * For each draft language the same published draft is checked twice: against
 * English, and against a closely related language's Bible. The verses are
 * restricted to those all three texts carry, and the same subtle defects are
 * injected into the draft side of both, so the only thing that differs is the
 * source.
 *
 * Two configurations per draft, both with the shipped thresholds:
 *   A  English source   (what every other measurement uses)
 *   B  related source
 * `--sweep` adds a threshold grid for the related source on the diagnostic
 * pair, which is how a related-source mode with lower thresholds was tested
 * and dropped: no setting found more without raising false positives past 2.5%.
 *
 * The injected defects are deliberately smaller than measure.ts's: a lost
 * clause (the last 30% of the verse) and a repeated clause (30% of the verse
 * again). Gross defects are already found against English; the claim being
 * tested is that a related source finds the subtle ones.
 *
 * HOLD-OUT DISCIPLINE
 *
 * Malay against Indonesian is the diagnostic pair. Portuguese against Spanish
 * and Cebuano against Tagalog are held out. Run `--sweep` to see the
 * threshold grid on the diagnostic pair only, choose there, then run the
 * full set.
 *
 * Usage:
 *   pnpm --filter @koine/winnow-core measure:related
 *   pnpm --filter @koine/winnow-core measure:related --sweep
 */

import { tokenize } from '@koine/usfm';
import { alignTranslations, parseVref, type VrefEntry } from '@koine/corpus';
import type { CheckContext, VerseRecord } from '@koine/types';
import {
  ALL_CHECKS,
  STRUCTURAL_THRESHOLDS,
  createStructuralCheck,
  runChecks,
  type StructuralThresholds,
} from '../src/index.js';
import { fetchCached, makeRandom, toVerses } from './harness.js';

const GATEWAY_SOURCE = 'eng-engwebp';

const PAIRS = [
  { label: 'Malay', draft: 'zlm-zlmKSZI', related: 'ind-indayt', heldOut: false },
  { label: 'Portuguese', draft: 'por-porbr2018', related: 'spa-spabes', heldOut: true },
  { label: 'Cebuano', draft: 'ceb-cebulb', related: 'tgl-tglulb', heldOut: true },
] as const;

const PER_TYPE = 50;
const MIN_INJECT_TOKENS = 14;
const SUBTLE_FRACTION = 0.3;
const SEED = 20261208;

const SWEEP_Z = [3, 2.5, 2, 1.75, 1.5];
const SWEEP_DELTA = [5, 4, 3, 2];

async function text(id: string): Promise<string> {
  return fetchCached(`corpus/${id}.txt`, `${id}.txt`);
}

/** Verses both sources and the draft carry, keyed by ref, in canonical order. */
function sharedVerses(
  vrefs: VrefEntry[],
  gateway: string,
  related: string,
  draft: string,
): { gateway: VerseRecord[]; related: VerseRecord[] } {
  const viaGateway = toVerses(alignTranslations(vrefs, gateway, draft));
  const viaRelated = toVerses(alignTranslations(vrefs, related, draft));
  const relatedRefs = new Set(viaRelated.map((verse) => verse.ref));
  const gatewayRefs = new Set(viaGateway.map((verse) => verse.ref));
  return {
    gateway: viaGateway.filter((verse) => relatedRefs.has(verse.ref)),
    related: viaRelated.filter((verse) => gatewayRefs.has(verse.ref)),
  };
}

/** Draft edits keyed by ref, so both source pairings get identical defects. */
function planDefects(verses: VerseRecord[]): Map<string, { kind: string; draft: string }> {
  const rand = makeRandom(SEED);
  const eligible = verses.filter(
    (verse) =>
      verse.draft &&
      tokenize(verse.draft).length >= MIN_INJECT_TOKENS &&
      tokenize(verse.source).length >= MIN_INJECT_TOKENS,
  );
  const plan = new Map<string, { kind: string; draft: string }>();
  const pick = (): VerseRecord | null => {
    for (let attempt = 0; attempt < 1000; attempt++) {
      const verse = eligible[Math.floor(rand() * eligible.length)];
      if (verse && !plan.has(verse.ref)) return verse;
    }
    return null;
  };

  for (let i = 0; i < PER_TYPE; i++) {
    const verse = pick();
    if (!verse) break;
    const tokens = tokenize(verse.draft!);
    const keep = Math.round(tokens.length * (1 - SUBTLE_FRACTION));
    plan.set(verse.ref, { kind: 'OMISSION', draft: tokens.slice(0, keep).join(' ') });
  }
  for (let i = 0; i < PER_TYPE; i++) {
    const verse = pick();
    if (!verse) break;
    const tokens = tokenize(verse.draft!);
    const repeat = tokens.slice(0, Math.round(tokens.length * SUBTLE_FRACTION));
    plan.set(verse.ref, { kind: 'ADDITION', draft: [...tokens, ...repeat].join(' ') });
  }
  return plan;
}

function applyDefects(
  verses: VerseRecord[],
  plan: Map<string, { kind: string; draft: string }>,
): VerseRecord[] {
  return verses.map((verse) => {
    const defect = plan.get(verse.ref);
    return defect ? { ...verse, draft: defect.draft } : verse;
  });
}

interface Outcome {
  falsePositivePct: number;
  omissionRecall: number;
  additionRecall: number;
}

function evaluate(
  clean: VerseRecord[],
  plan: Map<string, { kind: string; draft: string }>,
  thresholds: StructuralThresholds,
): Outcome {
  const checks = ALL_CHECKS.map((check) =>
    check.type === 'STRUCTURAL_OMISSION' ? createStructuralCheck(thresholds) : check,
  );
  const run = (verses: VerseRecord[]) => {
    const ctx: CheckContext = { verses, terms: [] };
    return runChecks(ctx, { checks }).findings;
  };

  const falsePositives = new Set(run(clean).map((finding) => finding.ref)).size;
  const flagged = new Set(run(applyDefects(clean, plan)).map((finding) => finding.ref));
  const recallOf = (kind: string): number => {
    const refs = [...plan].filter(([, defect]) => defect.kind === kind).map(([ref]) => ref);
    return refs.filter((ref) => flagged.has(ref)).length / Math.max(refs.length, 1);
  };

  return {
    falsePositivePct: (falsePositives / clean.length) * 100,
    omissionRecall: recallOf('OMISSION'),
    additionRecall: recallOf('ADDITION'),
  };
}

function row(label: string, outcome: Outcome): string {
  const pct = (value: number) => `${(value * 100).toFixed(0)}%`.padStart(9);
  return (
    `  ${label.padEnd(34)} ${outcome.falsePositivePct.toFixed(2).padStart(6)}% ` +
    `${pct(outcome.omissionRecall)} ${pct(outcome.additionRecall)}`
  );
}

async function main(): Promise<void> {
  const sweep = process.argv.includes('--sweep');
  const vrefs = parseVref(await fetchCached('metadata/vref.txt', 'vref.txt'));
  const gatewayText = await text(GATEWAY_SOURCE);
  const pairs = sweep ? PAIRS.filter((pair) => !pair.heldOut) : PAIRS;

  for (const pair of pairs) {
    const [relatedText, draftText] = await Promise.all([text(pair.related), text(pair.draft)]);
    const verses = sharedVerses(vrefs, gatewayText, relatedText, draftText);
    const plan = planDefects(verses.related);

    console.log(
      `\n=== ${pair.label} draft (${pair.draft}), related source ${pair.related}` +
        `${pair.heldOut ? ', held out' : ', diagnostic'} ===`,
    );
    console.log(`  ${verses.related.length} shared verses, ${plan.size} subtle defects`);
    console.log(
      `  ${'configuration'.padEnd(34)} ${'FP'.padStart(7)} ${'omission'.padStart(9)} ${'addition'.padStart(9)}`,
    );

    console.log(row('A English source', evaluate(verses.gateway, plan, STRUCTURAL_THRESHOLDS)));
    console.log(row('B related source', evaluate(verses.related, plan, STRUCTURAL_THRESHOLDS)));

    if (!sweep) continue;
    console.log('\n  sweep, related source:');
    for (const zThreshold of SWEEP_Z) {
      for (const minTokenDelta of SWEEP_DELTA) {
        const outcome = evaluate(verses.related, plan, { zThreshold, minTokenDelta });
        console.log(row(`z ${zThreshold}, d ${minTokenDelta}`, outcome));
      }
    }
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
